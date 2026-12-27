using Action_Delay_API_Core.Broker.Azure;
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

namespace Action_Delay_API_Core.Jobs.PropagationJobs.Azure
{
    /// <summary>What the Front Door jobs share: the Front Door (scripts/azure-delay), the schedule, and the plain HTTPS probe.</summary>
    public abstract class BaseAzureFrontDoorDelayJob : BasePropagationJob
    {
        protected readonly IAzureAPIBroker _apiBroker;
        protected AzureFrontDoorConfig FrontDoor => _config.AzureDelay!.FrontDoor!;

        protected BaseAzureFrontDoorDelayJob(IAzureAPIBroker apiBroker, IOptions<LocalConfig> config, ILogger<BaseAzureFrontDoorDelayJob> logger, IQueue queue, IClickHouseService clickHouse, ActionDelayDatabaseContext dbContext, ILocationProvider locationProvider) : base(config, logger, clickHouse, dbContext, queue, locationProvider)
        {
            _apiBroker = apiBroker;
        }

        /// <summary>This job's own section, null when it isn't set up.</summary>
        protected abstract BaseConfig? Section { get; }

        /// <summary>The address on the Front Door this job asks for.</summary>
        protected abstract string Path { get; }

        protected abstract bool SeesChange(SerializableHttpResponse response);

        /// <summary>Sent as x-adp-probe, for the firewall rule to look at.</summary>
        protected virtual string? ProbeHeader => null;

        public override bool Enabled => Section is { Enabled: null or true };
        public override string JobType => "AzureDelay";
        public override int RunEveryMinutes => _config.AzureDelay?.FrontDoor?.RunEveryMinutes ?? 20;

        // Every probe is billed, and a change takes minutes: a purge about 3, a firewall rule about 11.
        public override TimeSpan CalculateBackoff(double totalWaitTimeInSeconds) => TimeSpan.FromSeconds(totalWaitTimeInSeconds > 300 ? 30 : 10);

        // Azure works through changes one at a time and allows itself 15 minutes for each: asking again sooner only adds to the queue.
        public override TimeSpan RepeatActionAfter => TimeSpan.FromMinutes(30);

        public override Task HandleCompletion()
        {
            _logger.LogInformation($"Completed {Name}..");
            return Task.CompletedTask;
        }

        // The first question after the change always comes too early to see it, so that one opens the connections.
        public override Task PreWarmRunLocation(Location location) => Task.CompletedTask;

        protected T ThrowIfFailed<T>(Result<T> result, string action)
        {
            if (result.IsSuccess) return result.Value;
            var error = result.Errors.FirstOrDefault();
            _logger.LogCritical($"{Name}: failure {action}: {error?.Message}");
            throw error as CustomAPIError ?? new CustomAPIError($"Failure {action}: {error?.Message}");
        }

        protected async Task<Result<SerializableHttpResponse>> Get(Location location, CancellationToken token)
        {
            var request = new NATSHttpRequest()
            {
                Headers = new Dictionary<string, string>() { { "User-Agent", $"Action-Delay-API {Name} {Program.VERSION}" } },
                URL = $"https://{FrontDoor.Hostname}{Path}",
                TimeoutMs = 10_000,
                EnableConnectionReuse = true,
                ResponseHeaders = new List<string>() { "X-Cache" },
            };
            if (ProbeHeader is { } value) request.Headers["x-adp-probe"] = value;
            request.SetDefaultsFromLocation(location);
            return await _queue.HTTP(request, location, token);
        }

        public override async Task<RunLocationResult> RunLocation(Location location, CancellationToken token)
        {
            var tryGet = await Get(location, token);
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
