using NATS.Client.Core;
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using Action_Delay_API_Core.Models.NATS.Event;
using Microsoft.Extensions.Primitives;
using NATS.Net;
using ZstdSharp;
using NATS.Client.JetStream.Models;
using NATS.Client.JetStream;
using System.Reflection.PortableExecutable;
using static Action_Delay_API_Core.Jobs.AI.AIJobConfigs;
using System.Buffers;
using System.Text.Json;
using System.Reactive.Subjects;
using Action_Delay_API_Core.Models.CloudflareAPI.WAF;
using FluentResults;
using Action_Delay_API_Core.Models.NATS;
using System.Text.Json.Serialization;

namespace Action_Delay_API_Core.Services
{
    public partial class ClickHouseService
    {
        private NatsConnection? _natsConnection;


        private static readonly ConcurrentBag<Compressor> _poolComp = new ConcurrentBag<Compressor>();


        public Compressor GetCompressor()
        {
            if (_poolComp.TryTake(out var dctx))
            {
                return dctx;
            }
            else
            {
                var newComp = new Compressor();
                //newComp.LoadDictionary(EmbeddedZstdDict);
                return newComp;
            }
        }

        public void ReturnCompressor(Compressor dctx)
        {
            _poolComp.Add(dctx);
        }

        public static JsonSerializerOptions DefaultJsonSerializerOptions = new JsonSerializerOptions()
        {
            DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingDefault,
            AllowTrailingCommas = true,
            PropertyNameCaseInsensitive = true,
        };

        private sealed record OutgoingRow(string TableName, string Id, byte[] Data);

        /// <summary>
        /// Publishes rows to JetStream and returns once all of them are stored there. Rows that weren't are sent again
        /// with the same id, and JetStream drops an id it already has.
        /// </summary>
        private async Task PublishRows(List<ClickhouseRow> rows)
        {
            var span = SentrySdk.GetSpan()?.StartChild("nats", "Submit Clickhouse Results");
            try
            {
                await PublishRetry.UntilStored(rows.Select(Encode).ToList(), PublishOnce, _logger);
                span?.Finish();
            }
            catch (Exception ex)
            {
                span?.Finish(ex);
                throw;
            }
        }

        private OutgoingRow Encode(ClickhouseRow row)
        {
            var compressor = GetCompressor();
            try
            {
                var data = compressor.Wrap(JsonSerializer.SerializeToUtf8Bytes(row, DefaultJsonSerializerOptions)).ToArray();
                return new OutgoingRow(row.TableName, Guid.NewGuid().ToString("N"), data);
            }
            finally
            {
                ReturnCompressor(compressor);
            }
        }

        /// <summary>Sends rows once. Returns those JetStream didn't confirm, and why.</summary>
        private async Task<(List<OutgoingRow> Left, Exception? Error)> PublishOnce(List<OutgoingRow> rows)
        {
            var js = _natsConnection.CreateJetStreamContext();
            using var timeout = new CancellationTokenSource(PublishRetry.AnswerWithin);
            var sent = new List<(OutgoingRow Row, NatsJSPublishConcurrentFuture Answer)>(rows.Count);
            var left = new List<OutgoingRow>();
            Exception? error = null;

            foreach (var row in rows)
            {
                if (error != null)
                {
                    left.Add(row);
                    continue;
                }
                try
                {
                    var headers = new NatsHeaders() { { "Comp", "1" } };
                    // Tells clickhouse-sync on the server Core used to write to that this row isn't there yet.
                    if (_config.ClickhouseOnlyThroughNATS) headers.Add("Stream-Only", "1");
                    sent.Add((row, await js.PublishConcurrentAsync<Memory<byte>>($"clickhouse.{row.TableName}", row.Data,
                        opts: new NatsJSPubOpts() { MsgId = row.Id }, headers: headers, cancellationToken: timeout.Token)));
                }
                catch (Exception ex)
                {
                    error = ex;
                    left.Add(row);
                }
            }

            foreach (var (row, answer) in sent)
            {
                await using var _ = answer;
                try
                {
                    var ack = await answer.GetResponseAsync(timeout.Token);
                    if (ack.Error == null) continue; // stored now, or by an earlier try (ack.Duplicate)
                    error = new NatsJSApiException(ack.Error);
                }
                catch (Exception ex)
                {
                    error = ex;
                }
                left.Add(row);
            }
            return (left, error);
        }

        private void PublishFailed(Exception ex)
        {
            if (!_config.ClickhouseOnlyThroughNATS)
            {
                _logger.LogError(ex, "Error inserting into nats clickhouse queue");
                return;
            }
            _logger.LogCritical(ex, "Rows for Clickhouse could not be published to NATS and are lost");
            SentrySdk.CaptureException(ex);
        }
    }
}
