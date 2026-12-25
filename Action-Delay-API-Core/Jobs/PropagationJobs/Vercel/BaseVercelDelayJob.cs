using Action_Delay_API_Core.Broker.Vercel;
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

namespace Action_Delay_API_Core.Jobs.PropagationJobs.Vercel
{
    /// <summary>What the Vercel jobs share: the test project (scripts/vercel-delay), the schedule, and the plain HTTPS probe.</summary>
    public abstract class BaseVercelDelayJob : BasePropagationJob
    {
        protected readonly IVercelAPIBroker _apiBroker;
        protected VercelDelayConfig VercelConfig => _config.VercelDelay!;

        protected BaseVercelDelayJob(IVercelAPIBroker apiBroker, IOptions<LocalConfig> config, ILogger<BaseVercelDelayJob> logger, IQueue queue, IClickHouseService clickHouse, ActionDelayDatabaseContext dbContext, ILocationProvider locationProvider) : base(config, logger, clickHouse, dbContext, queue, locationProvider)
        {
            _apiBroker = apiBroker;
        }

        /// <summary>This job's own section, null when it isn't set up.</summary>
        protected abstract BaseConfig? Section { get; }

        /// <summary>The address on the test project this job asks for.</summary>
        protected abstract string Path { get; }

        protected abstract bool SeesChange(SerializableHttpResponse response);

        /// <summary>Sent as x-adp-probe, for the firewall rule to look at.</summary>
        protected virtual string? ProbeHeader => null;

        public override bool Enabled => Section is { Enabled: null or true };
        public override string JobType => "VercelDelay";

        // The free plan pauses the whole account when all tests together pass 1 million requests a month.
        public override int RunEveryMinutes => _config.VercelDelay?.RunEveryMinutes ?? 30;

        // Every question counts towards that. Asking four times a second also got the locations of a slow region challenged
        // for 10 minutes.
        public override TimeSpan CalculateBackoff(double totalWaitTimeInSeconds) => TimeSpan.FromSeconds(totalWaitTimeInSeconds switch
        {
            > 600 => 30,
            > 120 => 15,
            > 60 => 5,
            > 15 => 2,
            _ => 1,
        });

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
                URL = $"https://{VercelConfig.Hostname}{Path}",
                TimeoutMs = 10_000,
                EnableConnectionReuse = true,
                ResponseHeaders = new List<string>() { "X-Vercel-Cache", "X-Vercel-Mitigated", "Location" },
            };
            if (ProbeHeader is { } value) request.Headers["x-adp-probe"] = value;
            request.SetDefaultsFromLocation(location);
            return await _queue.HTTP(request, location, token);
        }

        protected static string? Header(SerializableHttpResponse response, string name) =>
            response.Headers?.FirstOrDefault(header => header.Key.Equals(name, StringComparison.OrdinalIgnoreCase)).Value;

        public override async Task<RunLocationResult> RunLocation(Location location, CancellationToken token)
        {
            var tryGet = await Get(location, token);
            if (tryGet.IsFailed)
            {
                _logger.LogInformation($"{location.Name}: Error getting response {tryGet.Errors.FirstOrDefault()?.Message}, aborting location..");
                return RunLocationResult.TransportFailure(tryGet.Errors, null, -1);
            }

            var response = tryGet.Value;
            // Vercel's own protection, not our rule, which denies. It lasts 10 minutes: no use asking on.
            if (Header(response, "X-Vercel-Mitigated") == "challenge")
                return new RunLocationResult("Challenged by Vercel's DDoS protection", response.ResponseTimeMs, response.GetColoId());

            var done = SeesChange(response);
            if (RateLimitedEventLogger.ShouldLog())
                _logger.LogInformation($"{Name}: {location.Name} {(done ? "sees the change" : $"does not see the change yet ({response.StatusCode})")}");

            if (done == false && response is { WasSuccess: false } && response.IsProbeAbort())
                return RunLocationResult.FromProbe(response, null, response.GetColoId());

            return new RunLocationResult(done, done ? "Deployed" : "Undeployed", response.ResponseUTC, response.ResponseTimeMs, response.GetColoId());
        }
    }
}
