using Action_Delay_API_Core.Broker.Fastly;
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

namespace Action_Delay_API_Core.Jobs.PropagationJobs.Fastly
{
    /// <summary>What the two jobs that change a Fastly service share. The services are in scripts/fastly-delay and answer by themselves.</summary>
    public abstract class BaseFastlyDelayJob : BasePropagationJob
    {
        protected readonly IFastlyBroker _fastlyBroker;
        protected FastlyDelayConfig FastlyConfig => _config.FastlyDelay!;

        protected BaseFastlyDelayJob(IFastlyBroker fastlyBroker, IOptions<LocalConfig> config, ILogger<BaseFastlyDelayJob> logger, IQueue queue, IClickHouseService clickHouse, ActionDelayDatabaseContext dbContext, ILocationProvider locationProvider) : base(config, logger, clickHouse, dbContext, queue, locationProvider)
        {
            _fastlyBroker = fastlyBroker;
        }

        /// <summary>This job's own section, null when it isn't set up.</summary>
        protected abstract FastlyServiceDelayJobConfig? Section { get; }

        protected abstract string Path { get; }

        protected abstract bool SeesChange(SerializableHttpResponse response);

        /// <summary>Makes the change and returns how long the call that puts it live took.</summary>
        protected abstract Task<Result<double>> Change();

        public override string JobType => "FastlyDelay";
        public override bool Enabled => Section is { Enabled: null or true };
        public override bool OverlapProbes => Section?.OverlapProbes ?? false;

        // A change takes 20 to 70 seconds, and every question is billed.
        public override TimeSpan CalculateBackoff(double totalWaitTimeInSeconds) => TimeSpan.FromSeconds(totalWaitTimeInSeconds switch
        {
            > 600 => 30,
            > 180 => 15,
            > 90 => 5,
            > 15 => 2,
            _ => 3,
        });

        public override Task HandleCompletion()
        {
            _logger.LogInformation($"Completed {Name}..");
            return Task.CompletedTask;
        }

        // The first question after the change always comes too early to see it, so that one opens the connections.
        public override Task PreWarmRunLocation(Location location) => Task.CompletedTask;

        public override async Task RunRepeatableAction()
        {
            var result = await Change();
            if (result.IsFailed) throw result.Errors.FirstOrDefault() as CustomAPIError ?? new CustomAPIError($"{Name}: {result.Errors.FirstOrDefault()?.Message}");
            JobData.APIResponseTimeUtc = result.Value;
        }

        public override async Task<RunLocationResult> RunLocation(Location location, CancellationToken token)
        {
            var request = new NATSHttpRequest()
            {
                Headers = new Dictionary<string, string>() { { "User-Agent", $"Action-Delay-API {Name} {Program.VERSION}" } },
                URL = $"https://{Section!.Hostname}{Path}",
                TimeoutMs = 10_000,
                EnableConnectionReuse = true,
                ResponseHeaders = new List<string>() { "Location" },
            };
            request.SetDefaultsFromLocation(location);
            var tryGet = await _queue.HTTP(request, location, token);
            if (tryGet.IsFailed)
            {
                _logger.LogInformation($"{location.Name}: Error getting response {tryGet.Errors.FirstOrDefault()?.Message}, aborting location..");
                return RunLocationResult.TransportFailure(tryGet.Errors, null, -1);
            }

            var response = tryGet.Value;
            var done = SeesChange(response);
            if (RateLimitedEventLogger.ShouldLog())
                _logger.LogInformation($"{Name}: {location.Name} {(done ? "sees the change" : $"does not see the change yet ({response.StatusCode})")}");

            if (done == false && response is { WasSuccess: false } && response.IsProbeAbort())
                return RunLocationResult.FromProbe(response, null, response.GetColoId());

            return new RunLocationResult(done, done ? "Deployed" : "Undeployed", response.ResponseUTC, response.ResponseTimeMs, response.GetColoId());
        }
    }
}
