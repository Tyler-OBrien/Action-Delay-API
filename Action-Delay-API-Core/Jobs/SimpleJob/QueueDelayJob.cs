using Action_Delay_API_Core.Broker.QueueTest;
using Action_Delay_API_Core.Models.Database.Postgres;
using Action_Delay_API_Core.Models.Errors;
using Action_Delay_API_Core.Models.Local;
using Action_Delay_API_Core.Models.Services;
using Action_Delay_API_Core.Services.Locations;
using FluentResults;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Action_Delay_API_Core.Jobs.SimpleJob
{
    /// <summary>
    /// Sends one message to a Cloudflare queue and waits until its consumer has seen it. The consumer, the Worker in
    /// <c>scripts/queue-delay</c>, reports to our REST API (<c>/v2/externaljob/Arrivals</c>), which notes the time in this
    /// job's row of the JobData table. The Worker takes both times, so neither the report nor our looking adds to the delay.
    /// What hasn't arrived after ten minutes is sent once more, in case it or its report got lost. The run goes on until
    /// something arrives, and only the first message counts as a measurement.
    /// </summary>
    public class QueueDelayJob : BaseJob
    {
        protected readonly IQueueTestBroker _broker;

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

        /// <summary>How long to wait before sending it once more. Without this, a lost message or report would keep the job waiting for good.</summary>
        protected virtual TimeSpan ResendAfter => TimeSpan.FromMinutes(10);

        protected virtual Task<Result<SentQueueMessage>> Send(string id, int attempt) =>
            _broker.SendMessage(Settings!.Endpoint, Settings.API_Key, id, attempt, CancellationToken.None);

        public override async Task RunAction()
        {
            // A quiet queue seems to look for new messages about every 5 seconds, and Fastly sends its log every 5. Always
            // sending at the same second would measure one point of that cycle, and draw a slow wave as the two drift apart.
            await Wait(TimeSpan.FromMilliseconds(Random.Shared.Next(5000)));

            var id = Guid.NewGuid().ToString();
            await ExpectArrival(id);

            var send = await Send(id, attempt: 1);
            if (send.IsFailed)
                throw send.Errors.FirstOrDefault() as CustomAPIError ?? new CustomAPIError("Failure sending a queue message");

            JobData.APIResponseTimeUtc = send.Value.SendMs;
            JobData.CurrentRunStatus = Status.STATUS_UNDEPLOYED;
            await TrySave(true);

            var (receivedAt, attempt) = await WaitForArrival(id);
            if (attempt > 1)
                throw new InvalidOperationException($"Message {id} took {attempt} attempts to arrive, so when it first arrived is unknown");

            JobData.CurrentRunLengthMs = (ulong)Math.Max(receivedAt - send.Value.SentAt, 0);
            JobData.CurrentRunStatus = Status.STATUS_DEPLOYED;
            await InsertRunResult();
        }

        /// <summary>The API only takes an arrival with this id, while the metadata is empty.</summary>
        private async Task ExpectArrival(string id)
        {
            var row = await _dbContext.GenericJobData.FirstOrDefaultAsync(data => data.JobName == InternalName);
            if (row == null)
                _dbContext.GenericJobData.Add(row = new GenericJobData { JobName = InternalName });
            row.Value = id;
            row.Metadata = "";
            row.LastUpdated = DateTime.UtcNow;
            await _dbContext.SaveChangesAsync();
        }

        private async Task<(long ReceivedAt, int Attempt)> WaitForArrival(string id)
        {
            var started = DateTime.UtcNow;
            var resendAt = ResendAfter;
            while (true)
            {
                var waited = DateTime.UtcNow - started;
                await Wait(waited < TimeSpan.FromSeconds(15) ? TimeSpan.FromMilliseconds(500) : TimeSpan.FromSeconds(5));

                // "<unix milliseconds> <attempt>", written by saveArrivals in the REST API
                var arrival = await _dbContext.GenericJobData.AsNoTracking().Where(data => data.JobName == InternalName).Select(data => data.Metadata).SingleAsync();
                if (arrival.Split(' ') is [var receivedAt, var attempt])
                    return (long.Parse(receivedAt), int.Parse(attempt));

                if (waited >= resendAt)
                {
                    await Send(id, attempt: 2);
                    resendAt = waited + ResendAfter;
                }

                if (waited < TimeSpan.FromSeconds(15)) continue;
                JobData.CurrentRunLengthMs = (ulong)waited.TotalMilliseconds;
                await TrySave(true);
            }
        }

        protected virtual Task Wait(TimeSpan time) => Task.Delay(time);
    }
}
