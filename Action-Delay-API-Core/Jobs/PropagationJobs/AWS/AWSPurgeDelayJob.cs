using Action_Delay_API_Core.Broker.AWS;
using Action_Delay_API_Core.Models.Database.Postgres;
using Action_Delay_API_Core.Models.Jobs;
using Action_Delay_API_Core.Models.Local;
using Action_Delay_API_Core.Models.NATS.Responses;
using Action_Delay_API_Core.Models.Services;
using Action_Delay_API_Core.Services.Locations;
using Microsoft.Extensions.Options;
using System.Net;

namespace Action_Delay_API_Core.Jobs.PropagationJobs.AWS
{
    public class AWSPurgeDelayJob : BaseAWSDelayJob
    {
        private AWSPurgeDelayJobConfig? JobConfig => _config.AWSDelay?.Purge;
        private string Url => $"https://{JobConfig!.Hostname}/{JobConfig.ObjectName}";
        private string _valueToLookFor = "";

        public AWSPurgeDelayJob(IAWSAPIBroker apiBroker, IOptions<LocalConfig> config, ILogger<AWSPurgeDelayJob> logger, IQueue queue, IClickHouseService clickHouse, ActionDelayDatabaseContext dbContext, ILocationProvider locationProvider) : base(apiBroker, config, logger, queue, clickHouse, dbContext, locationProvider)
        {
        }

        protected override BaseConfig? Section => JobConfig;
        public override int TargetExecutionSecond => 36;
        public override int RunEveryMinutes => JobConfig?.RunEveryMinutes ?? 20;

        public override string Name => "AWS CloudFront Purge Delay Job";
        public override string InternalName => "awspurge";
        public override string JobDescription => "Warm up a file until all locations see it cached, replace its text, invalidate its path in CloudFront and check until the new text is being served on edge";

        // Purges take about 2 seconds and run rarely, so look more often at the start.
        public override TimeSpan CalculateBackoff(double totalWaitTimeInSeconds) =>
            totalWaitTimeInSeconds <= 10 ? TimeSpan.FromSeconds(0.5) : base.CalculateBackoff(totalWaitTimeInSeconds);

        private const int WarmTries = 4;
        public TimeSpan WarmRetryDelay { get; set; } = TimeSpan.FromSeconds(1);

        /// <summary>Asks until the edge answers from its cache, so there is something to purge.</summary>
        public override async Task PreWarmRunLocation(Location location)
        {
            for (int i = 0; i < WarmTries; i++)
            {
                var response = await Get(location, Url, CancellationToken.None);
                if (response.IsSuccess && IsCached(response.Value)) return;
                await Task.Delay(WarmRetryDelay);
            }
            _logger.LogInformation($"{Name}: {location.Name} has no cached copy after {WarmTries} tries, purging anyway");
        }

        /// <summary>CloudFront sends Age only when it answers from its cache.</summary>
        private static bool IsCached(SerializableHttpResponse response) =>
            response.Headers?.Any(header => header.Key.Equals("Age", StringComparison.OrdinalIgnoreCase)) == true;

        public override async Task RunAction()
        {
            // S3 reads are consistent as soon as a write returns, so anything the edge fetches after the purge is this run's text.
            _valueToLookFor = $"Date: {DateTime.UtcNow:R} GUID: {Guid.NewGuid():D} By Action-Delay-API {Program.VERSION} {_config.Location}";
            ThrowIfFailed(await _apiBroker.PutTextObject(AWSConfig, JobConfig!.BucketName, JobConfig.ObjectName, _valueToLookFor, CancellationToken.None), "updating the file to purge");
            await RunRepeatableAction();
        }

        public override async Task RunRepeatableAction()
        {
            JobData.APIResponseTimeUtc = ThrowIfFailed(await _apiBroker.InvalidatePath(AWSConfig, JobConfig!.DistributionId, $"/{JobConfig.ObjectName}", CancellationToken.None), "purging CloudFront").ResponseTimeMs;
        }

        public override Task<RunLocationResult> RunLocation(Location location, CancellationToken token) =>
            Probe(location, Url, response => response.StatusCode == HttpStatusCode.OK && response.Body == _valueToLookFor, token);
    }
}
