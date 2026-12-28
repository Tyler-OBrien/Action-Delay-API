using Action_Delay_API_Core.Broker.QueueTest;
using Action_Delay_API_Core.Models.Database.Postgres;
using Action_Delay_API_Core.Models.Local;
using Action_Delay_API_Core.Models.Services;
using Action_Delay_API_Core.Services.Locations;
using FluentResults;
using Microsoft.Extensions.Options;

namespace Action_Delay_API_Core.Jobs.SimpleJob
{
    /// <summary>
    /// One request to the small Fastly service in <c>scripts/fastly-log-delay</c>, timed until its log line reaches our REST
    /// API. Both times are from this server's clock.
    /// </summary>
    public class FastlyLogDelayJob : QueueDelayJob
    {
        public FastlyLogDelayJob(IQueueTestBroker broker, IOptions<LocalConfig> config, ILogger<QueueDelayJob> logger, IQueue queue, IClickHouseService clickHouse, ActionDelayDatabaseContext dbContext, ILocationProvider locations)
            : base(broker, config, logger, queue, clickHouse, dbContext, locations)
        {
        }

        public override string Name => "Fastly Log Delay Job";
        public override string InternalName => "fastlylogs";
        public override string JobType => "FastlyDelay";
        public override string JobDescription => "Time for the log line of a request at Fastly to reach our API";

        public override int TargetExecutionSecond => 27;

        // Fastly doesn't promise to deliver every line. Without this, a lost one would keep the job waiting for good.
        protected override TimeSpan? ResendAfter => TimeSpan.FromMinutes(10);

        protected override Models.Local.QueueDelayJob? Settings => _config.FastlyLogDelayJob;

        protected override Task<Result<SentQueueMessage>> Send(string id, int attempt) =>
            _broker.RequestPage(Settings!.Endpoint, Settings.API_Key, id, attempt, CancellationToken.None);
    }
}
