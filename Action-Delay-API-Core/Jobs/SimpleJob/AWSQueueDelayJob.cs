using Action_Delay_API_Core.Broker.QueueTest;
using Action_Delay_API_Core.Models.Database.Postgres;
using Action_Delay_API_Core.Models.Local;
using Action_Delay_API_Core.Models.Services;
using Action_Delay_API_Core.Services.Locations;
using Microsoft.Extensions.Options;

namespace Action_Delay_API_Core.Jobs.SimpleJob
{
    /// <summary>
    /// The queue test at AWS: one message to an SQS queue that calls a Lambda function. The function in
    /// <c>scripts/queue-delay-aws</c> answers like the Cloudflare Worker, so only the names differ.
    /// </summary>
    public class AWSQueueDelayJob : QueueDelayJob
    {
        public AWSQueueDelayJob(IQueueTestBroker broker, IOptions<LocalConfig> config, ILogger<QueueDelayJob> logger, IQueue queue, IClickHouseService clickHouse, ActionDelayDatabaseContext dbContext, ILocationProvider locationProvider) : base(broker, config, logger, queue, clickHouse, dbContext, locationProvider)
        {
        }

        public override string Name => "AWS SQS Delay Job";
        public override string InternalName => "awsqueue";
        public override string JobType => "AWSDelay";
        public override string JobDescription => "Time for a message sent to AWS SQS to reach its Lambda function";

        // Away from the performance tests that use the account's few Lambda copies: 0-8, 20-25, 30-38 and 40-45
        public override int TargetExecutionSecond => 50;

        protected override Models.Local.QueueDelayJob? Settings => _config.AWSQueueDelayJob;
    }
}
