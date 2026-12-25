using Action_Delay_API_Core.Broker.AWS;
using Action_Delay_API_Core.Models.Database.Postgres;
using Action_Delay_API_Core.Models.Jobs;
using Action_Delay_API_Core.Models.Local;
using Action_Delay_API_Core.Models.NATS.Requests;
using Action_Delay_API_Core.Models.NATS.Responses;
using Action_Delay_API_Core.Models.Services;
using Action_Delay_API_Core.Services.Locations;
using FluentResults;
using Microsoft.Extensions.Options;

namespace Action_Delay_API_Core.Jobs.PropagationJobs.AWS
{
    public class AWSDNSDelayJob : BaseAWSDelayJob
    {
        private AWSDNSDelayJobConfig? JobConfig => _config.AWSDelay?.DNS;
        private string _valueToLookFor = "";

        public AWSDNSDelayJob(IAWSAPIBroker apiBroker, IOptions<LocalConfig> config, ILogger<AWSDNSDelayJob> logger, IQueue queue, IClickHouseService clickHouse, ActionDelayDatabaseContext dbContext, ILocationProvider locationProvider) : base(apiBroker, config, logger, queue, clickHouse, dbContext, locationProvider)
        {
        }

        protected override BaseConfig? Section => JobConfig;
        public override int TargetExecutionSecond => 32;
        public override int RunEveryMinutes => JobConfig?.RunEveryMinutes ?? 2;

        // Closer together than the other AWS jobs, to compare with the other DNS providers. Lookups are billed, so no closer.
        public override TimeSpan CalculateBackoff(double totalWaitTimeInSeconds) =>
            totalWaitTimeInSeconds > 15 ? base.CalculateBackoff(totalWaitTimeInSeconds) : TimeSpan.FromSeconds(0.5);

        public override string Name => "AWS Route 53 DNS Delay Job";
        public override string InternalName => "awsdns";
        public override string JobDescription => "Delay of an updated DNS Record being reflected globally, updating a simple TXT Record via Route 53";

        public override async Task PreWarmRunLocation(Location location) => await Query(location, CancellationToken.None);

        public override async Task RunAction()
        {
            _valueToLookFor = $"Automagically Updating DNS Record - Last Updated: {DateTime.UtcNow:R} {Guid.NewGuid().ToString("N")[..8]} - {Name} - Action Delay API {Program.VERSION} {_config.Location}";
            await RunRepeatableAction();
        }

        public override async Task RunRepeatableAction()
        {
            JobData.APIResponseTimeUtc = ThrowIfFailed(await _apiBroker.UpsertTxtRecord(AWSConfig, JobConfig!.HostedZoneId, JobConfig.RecordName, _valueToLookFor, CancellationToken.None), "updating the Route 53 record").ResponseTimeMs;
        }

        private async Task<Result<SerializableDNSResponse>> Query(Location location, CancellationToken token)
        {
            var request = new NATSDNSRequest()
            {
                QueryName = JobConfig!.RecordName,
                QueryType = "TXT",
                DnsServer = JobConfig.NameServer,
                TimeoutMs = 5000
            };
            request.SetDefaultsFromLocation(location);
            return await _queue.DNS(request, location, token);
        }

        public override async Task<RunLocationResult> RunLocation(Location location, CancellationToken token)
        {
            var tryQuery = await Query(location, token);
            if (tryQuery.IsFailed)
            {
                _logger.LogInformation($"{location.Name}: Error getting response {tryQuery.Errors.FirstOrDefault()?.Message}");
                return RunLocationResult.TransportFailure(tryQuery.Errors, null, -1);
            }

            var response = tryQuery.Value;
            var answer = response.Answers?.FirstOrDefault()?.Value;
            if (response.IsProbeAbort() || (response.ResponseCode != "NoError" && answer == null))
            {
                _logger.LogInformation($"{location.Name}: Proxy Failure {response.Info} based on response {response.ResponseCode}, aborting loc");
                return RunLocationResult.FromProbe(response, null, -1);
            }

            var done = answer?.Trim('"') == _valueToLookFor;
            if (RateLimitedEventLogger.ShouldLog())
                _logger.LogInformation($"{Name}: {location.Name} sees {answer}, {(done ? "the change" : $"not {_valueToLookFor}")}");
            return new RunLocationResult(done, done ? "Deployed" : "Undeployed", response.ResponseUTC, response.ResponseTimeMs, -1);
        }
    }
}
