using Action_Delay_API_Core.Broker.QueueTest;
using Action_Delay_API_Core.Models.Database.Postgres;
using Action_Delay_API_Core.Models.Errors;
using Action_Delay_API_Core.Models.Local;
using Action_Delay_API_Core.Models.Services;
using Action_Delay_API_Core.Services.Locations;
using Microsoft.Extensions.Options;

namespace Action_Delay_API_Core.Jobs.SimpleJob
{
    /// <summary>
    /// Sends one message to a Cloudflare queue and waits until its consumer has seen it. The Worker in
    /// <c>scripts/queue-delay</c> takes both times, so asking for the result doesn't add to the delay.
    /// A message that never arrives stays a run in progress.
    /// </summary>
    public class QueueDelayJob : BaseJob
    {
        /// <summary>Failed look-ups in a row before the run counts as our failure: they say nothing about the queue.</summary>
        public const int MaxFailedLookups = 10;

        private readonly IQueueTestBroker _broker;

        public QueueDelayJob(IQueueTestBroker broker, IOptions<LocalConfig> config, ILogger<QueueDelayJob> logger, IQueue queue, IClickHouseService clickHouse, ActionDelayDatabaseContext dbContext, ILocationProvider locationProvider) : base(config, logger, clickHouse, dbContext, queue, locationProvider)
        {
            _broker = broker;
        }

        public override string Name => "Queue Delay Job";
        public override string InternalName => "queue";
        public override string JobType => "CloudflareDelay";
        public override string JobDescription => "Time for a message sent to Cloudflare Queues to reach its consumer Worker";

        public override int TargetExecutionSecond => 38;
        public override bool Enabled => Settings is { Enabled: not false };

        protected virtual Models.Local.QueueDelayJob? Settings => _config.QueueDelayJob;

        public override async Task RunAction()
        {
            var config = Settings!;

            // A quiet queue seems to look for new messages about every 5 seconds. Always sending at the same second would
            // measure one point of that cycle, and draw a slow wave as the two drift apart.
            await Wait(TimeSpan.FromMilliseconds(Random.Shared.Next(5000)));

            var send = await _broker.Send(config.Endpoint, config.API_Key, CancellationToken.None);
            if (send.IsFailed)
                throw send.Errors.FirstOrDefault() as CustomAPIError ?? new CustomAPIError("Failure sending a queue message");

            JobData.APIResponseTimeUtc = send.Value.SendMs;
            JobData.CurrentRunStatus = Status.STATUS_UNDEPLOYED;
            await TrySave(true);

            var received = await WaitUntilReceived(config, send.Value);
            if (received.Attempts > 1)
                throw new InvalidOperationException($"Message {send.Value.Id} took {received.Attempts} attempts to save, so when it first arrived is unknown");

            JobData.CurrentRunLengthMs = (ulong)Math.Max(received.ReceivedAt - received.SentAt, 0);
            JobData.CurrentRunStatus = Status.STATUS_DEPLOYED;
            await InsertRunResult();
        }

        private async Task<ReceivedQueueMessage> WaitUntilReceived(Models.Local.QueueDelayJob config, SentQueueMessage message)
        {
            var started = DateTime.UtcNow;
            for (var failed = 0; ;)
            {
                var waited = DateTime.UtcNow - started;
                await Wait(waited < TimeSpan.FromSeconds(15) ? TimeSpan.FromMilliseconds(500) : TimeSpan.FromSeconds(5));

                var result = await _broker.GetReceived(config.Endpoint, config.API_Key, message.Id, CancellationToken.None);
                if (result.IsSuccess && result.Value.Received)
                    return result.Value;

                failed = result.IsSuccess ? 0 : failed + 1;
                if (failed == MaxFailedLookups)
                    throw new InvalidOperationException($"Could not look up message {message.Id}: {result.Errors.FirstOrDefault()?.Message}");

                if (waited < TimeSpan.FromSeconds(15)) continue;
                JobData.CurrentRunLengthMs = (ulong)waited.TotalMilliseconds;
                await TrySave(true);
            }
        }

        protected virtual Task Wait(TimeSpan time) => Task.Delay(time);
    }
}
