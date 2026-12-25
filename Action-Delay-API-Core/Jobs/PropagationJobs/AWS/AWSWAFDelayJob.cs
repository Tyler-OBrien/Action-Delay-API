using Action_Delay_API_Core.Broker.AWS;
using Action_Delay_API_Core.Models.Database.Postgres;
using Action_Delay_API_Core.Models.Errors;
using Action_Delay_API_Core.Models.Jobs;
using Action_Delay_API_Core.Models.Local;
using Action_Delay_API_Core.Models.Services;
using Action_Delay_API_Core.Services.Locations;
using Microsoft.Extensions.Options;
using System.Collections.Concurrent;
using System.Net;
using System.Text.Json.Nodes;

namespace Action_Delay_API_Core.Jobs.PropagationJobs.AWS
{
    /// <summary>
    /// Adds a rule that blocks every country, times it, and takes it away again. The other firewall jobs block a new value
    /// each run, but CloudFront's free plan only takes rules by country or IP address. So a location has to be seen open
    /// before the change: a block left from the run before would look like an instant success.
    /// </summary>
    public class AWSWAFDelayJob : BaseAWSDelayJob
    {
        public const string RuleName = "delay-probe";

        private AWSWAFDelayJobConfig? JobConfig => _config.AWSDelay?.WAF;
        private readonly ConcurrentDictionary<string, bool> _blockedBefore = new();

        public AWSWAFDelayJob(IAWSAPIBroker apiBroker, IOptions<LocalConfig> config, ILogger<AWSWAFDelayJob> logger, IQueue queue, IClickHouseService clickHouse, ActionDelayDatabaseContext dbContext, ILocationProvider locationProvider) : base(apiBroker, config, logger, queue, clickHouse, dbContext, locationProvider)
        {
        }

        protected override BaseConfig? Section => JobConfig;
        public override int TargetExecutionSecond => 38;
        public override int RunEveryMinutes => JobConfig?.RunEveryMinutes ?? 30;

        public override string Name => "AWS WAF Rule Delay Job";
        public override string InternalName => "awswaf";
        public override string JobDescription => "Add an AWS WAF rule that blocks all requests to a CloudFront distribution, then run requests until they are blocked";

        // The free plan has 1 million requests a month. Blocked ones don't count.
        public override TimeSpan CalculateBackoff(double totalWaitTimeInSeconds) =>
            totalWaitTimeInSeconds <= 15 ? TimeSpan.FromSeconds(2) : base.CalculateBackoff(totalWaitTimeInSeconds);

        private const int OpenTries = 12;
        public TimeSpan OpenRetryDelay { get; set; } = TimeSpan.FromSeconds(5);

        // Normally already gone. It is still there if Core stopped in the middle of a run.
        public override async Task JobInit()
        {
            try
            {
                await SetRule(null, "removing the last run's rule");
            }
            catch (CustomAPIError)
            {
                // Logged already. RunAction meets the same API and records the failure.
            }
        }

        public override async Task PreWarmRunLocation(Location location)
        {
            _blockedBefore[location.Name] = true;
            for (int i = 0; i < OpenTries; i++)
            {
                var response = await Get(location, JobConfig!.Url, CancellationToken.None);
                if (response.IsFailed || response.Value.StatusCode != HttpStatusCode.Forbidden)
                {
                    _blockedBefore[location.Name] = false;
                    return;
                }
                await Task.Delay(OpenRetryDelay);
            }
            _logger.LogWarning($"{Name}: {location.Name} is still blocked by the last run's rule");
        }

        public override Task RunAction() => RunRepeatableAction();

        public override async Task RunRepeatableAction()
        {
            // Antarctica, where nothing of ours is: "not from there" is everybody.
            var rule = JsonNode.Parse($$"""
                {
                  "Name": "{{RuleName}}", "Priority": 0,
                  "Statement": { "NotStatement": { "Statement": { "GeoMatchStatement": { "CountryCodes": ["AQ"] } } } },
                  "Action": { "Block": {} },
                  "VisibilityConfig": { "SampledRequestsEnabled": true, "CloudWatchMetricsEnabled": true, "MetricName": "{{RuleName}}" }
                }
                """)!.AsObject();
            await SetRule(rule, "adding the blocking rule");
        }

        // Runs once every location has finished, so nobody sees the site open again and takes it for "not blocked yet".
        public override async Task HandleCompletion()
        {
            var apiResponseTime = JobData.APIResponseTimeUtc;
            await SetRule(null, "removing the blocking rule");
            JobData.APIResponseTimeUtc = apiResponseTime;
            await base.HandleCompletion();
        }

        private async Task SetRule(JsonObject? rule, string action)
        {
            JobData.APIResponseTimeUtc = ThrowIfFailed(await _apiBroker.SetWebAclRule(AWSConfig, JobConfig!.WebAclName, JobConfig.WebAclId, RuleName, rule, CancellationToken.None), action).ResponseTimeMs;
        }

        public override async Task<RunLocationResult> RunLocation(Location location, CancellationToken token)
        {
            if (_blockedBefore.GetValueOrDefault(location.Name))
                return new RunLocationResult("Still blocked by the last run's rule", null, -1);
            return await Probe(location, JobConfig!.Url, response => response.StatusCode == HttpStatusCode.Forbidden, token);
        }
    }
}
