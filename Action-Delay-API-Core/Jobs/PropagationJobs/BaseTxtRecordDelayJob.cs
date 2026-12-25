using Action_Delay_API_Core.Models.Database.Postgres;
using Action_Delay_API_Core.Models.Errors;
using Action_Delay_API_Core.Models.Jobs;
using Action_Delay_API_Core.Models.Local;
using Action_Delay_API_Core.Models.NATS.Requests;
using Action_Delay_API_Core.Models.NATS.Responses;
using Action_Delay_API_Core.Models.Services;
using Action_Delay_API_Core.Services.Locations;
using FluentResults;
using Microsoft.Extensions.Options;

namespace Action_Delay_API_Core.Jobs.PropagationJobs
{
    /// <summary>Changes a TXT record and asks one of the provider's name servers until it has the new text. A provider only adds how to change the record.</summary>
    public abstract class BaseTxtRecordDelayJob : BasePropagationJob
    {
        private string _valueToLookFor = "";

        protected BaseTxtRecordDelayJob(IOptions<LocalConfig> config, ILogger<BaseTxtRecordDelayJob> logger, IQueue queue, IClickHouseService clickHouse, ActionDelayDatabaseContext dbContext, ILocationProvider locationProvider) : base(config, logger, clickHouse, dbContext, queue, locationProvider)
        {
        }

        /// <summary>This job's own section, null when it isn't set up.</summary>
        protected abstract BaseConfig? Section { get; }
        protected abstract string QueryName { get; }
        protected abstract string NameServer { get; }

        /// <summary>Returns how long the provider's API took, in milliseconds.</summary>
        protected abstract Task<Result<double>> UpdateRecord(string value, CancellationToken token);

        public override bool Enabled => Section is { Enabled: null or true };

        // As close together as the other DNS jobs for the first five seconds. These providers bill or limit lookups, so slower after that.
        public override TimeSpan CalculateBackoff(double totalWaitTimeInSeconds) => TimeSpan.FromSeconds(totalWaitTimeInSeconds switch
        {
            > 600 => 30,
            > 120 => 15,
            > 60 => 5,
            > 15 => 2,
            > 5 => 1,
            > 2 => 0.25,
            _ => 0.1,
        });

        public override Task HandleCompletion()
        {
            _logger.LogInformation($"Completed {Name}..");
            return Task.CompletedTask;
        }

        public override async Task PreWarmRunLocation(Location location) => await Query(location, CancellationToken.None);

        public override async Task RunAction()
        {
            _valueToLookFor = $"Automagically Updating DNS Record - Last Updated: {DateTime.UtcNow:R} {Guid.NewGuid().ToString("N")[..8]} - {Name} - Action Delay API {Program.VERSION} {_config.Location}";
            await RunRepeatableAction();
        }

        public override async Task RunRepeatableAction()
        {
            var update = await UpdateRecord(_valueToLookFor, CancellationToken.None);
            if (update.IsFailed)
            {
                var error = update.Errors.FirstOrDefault();
                _logger.LogCritical($"{Name}: failure updating the record: {error?.Message}");
                throw error as CustomAPIError ?? new CustomAPIError($"Failure updating the record: {error?.Message}");
            }
            JobData.APIResponseTimeUtc = update.Value;
        }

        private async Task<Result<SerializableDNSResponse>> Query(Location location, CancellationToken token)
        {
            var request = new NATSDNSRequest()
            {
                QueryName = QueryName,
                QueryType = "TXT",
                DnsServer = NameServer,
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
