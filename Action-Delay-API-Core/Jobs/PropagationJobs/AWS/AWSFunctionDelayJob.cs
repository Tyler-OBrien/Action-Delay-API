using Action_Delay_API_Core.Broker.AWS;
using Action_Delay_API_Core.Models.Database.Postgres;
using Action_Delay_API_Core.Models.Jobs;
using Action_Delay_API_Core.Models.Local;
using Action_Delay_API_Core.Models.Services;
using Action_Delay_API_Core.Services.Locations;
using Microsoft.Extensions.Options;
using System.Net;

namespace Action_Delay_API_Core.Jobs.PropagationJobs.AWS
{
    public class AWSFunctionDelayJob : BaseAWSDelayJob
    {
        private AWSFunctionDelayJobConfig? JobConfig => _config.AWSDelay?.Function;
        private string _valueToLookFor = "";

        public AWSFunctionDelayJob(IAWSAPIBroker apiBroker, IOptions<LocalConfig> config, ILogger<AWSFunctionDelayJob> logger, IQueue queue, IClickHouseService clickHouse, ActionDelayDatabaseContext dbContext, ILocationProvider locationProvider) : base(apiBroker, config, logger, queue, clickHouse, dbContext, locationProvider)
        {
        }

        protected override BaseConfig? Section => JobConfig;
        public override int TargetExecutionSecond => 34;
        public override int RunEveryMinutes => JobConfig?.RunEveryMinutes ?? 5;

        public override string Name => "AWS CloudFront Function Delay Job";
        public override string InternalName => "awsfunction";
        public override string JobDescription => "Publish a CloudFront function that answers with a new value, and request it on edge until we see that value";

        public override async Task PreWarmRunLocation(Location location) => await Get(location, JobConfig!.Url, CancellationToken.None);

        public override async Task RunAction()
        {
            _valueToLookFor = Guid.NewGuid().ToString("N");
            await RunRepeatableAction();
        }

        public override async Task RunRepeatableAction()
        {
            var code = $$"""
                function handler(event) {
                    return { statusCode: 200, statusDescription: 'OK', headers: { 'content-type': { value: 'text/plain' }, 'cache-control': { value: 'no-store' } }, body: '{{_valueToLookFor}}' };
                }
                """;
            JobData.APIResponseTimeUtc = ThrowIfFailed(await _apiBroker.PublishFunction(AWSConfig, JobConfig!.FunctionName, code, CancellationToken.None), "publishing the CloudFront function").ResponseTimeMs;
        }

        public override Task<RunLocationResult> RunLocation(Location location, CancellationToken token) =>
            Probe(location, JobConfig!.Url, response => response.StatusCode == HttpStatusCode.OK && response.Body == _valueToLookFor, token);
    }
}
