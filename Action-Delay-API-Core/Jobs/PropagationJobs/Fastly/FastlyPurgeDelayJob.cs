using Action_Delay_API_Core.Broker.Fastly;
using Action_Delay_API_Core.Broker.Google;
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
using System.Net;

namespace Action_Delay_API_Core.Jobs.PropagationJobs.Fastly
{
    public class FastlyPurgeDelayJob : BasePropagationJob
    {
        private readonly IFastlyBroker _fastlyBroker;
        private readonly IGoogleComputeAPIBroker _googleBroker;
        private readonly FastlyPurgeDelayJobConfig? _jobConfig;
        private string _valueToLookFor = "";

        public FastlyPurgeDelayJob(IFastlyBroker fastlyBroker, IGoogleComputeAPIBroker googleBroker, IOptions<LocalConfig> config, ILogger<FastlyPurgeDelayJob> logger, IQueue queue, IClickHouseService clickHouse, ActionDelayDatabaseContext dbContext, ILocationProvider locationProvider) : base(config, logger, clickHouse, dbContext, queue, locationProvider)
        {
            _jobConfig = _config.FastlyPurgeJob;
            _fastlyBroker = fastlyBroker;
            _googleBroker = googleBroker;
        }

        private string Url => $"https://{_jobConfig!.Hostname}/{_jobConfig.ObjectName}";

        public override int TargetExecutionSecond => 42;
        public override int RunEveryMinutes => _jobConfig?.RunEveryMinutes ?? 5;
        public override bool Enabled => _jobConfig is { Enabled: null or true };

        public override string Name => "Fastly Purge Delay Job";
        public override string InternalName => "fastlypurge";
        public override string JobType => "FastlyDelay";
        public override string JobDescription => "Warm up a file until all locations see it cached, replace its text, purge its URL from Fastly and check until the new text is being served on edge";

        public override Task HandleCompletion()
        {
            _logger.LogInformation($"Completed {Name}..");
            return Task.CompletedTask;
        }

        private const int WarmTries = 4;
        public TimeSpan WarmRetryDelay { get; set; } = TimeSpan.FromSeconds(1);

        /// <summary>Asks until the edge answers from its cache, so there is something to purge.</summary>
        public override async Task PreWarmRunLocation(Location location)
        {
            for (int i = 0; i < WarmTries; i++)
            {
                var response = await SendRequest(location, CancellationToken.None);
                if (response.IsSuccess && IsCached(response.Value)) return;
                await Task.Delay(WarmRetryDelay);
            }
            _logger.LogInformation($"{Name}: {location.Name} has no cached copy after {WarmTries} tries, purging anyway");
        }

        private static bool IsCached(SerializableHttpResponse response) =>
            response.Headers?.Any(header => header.Key.Equals("X-Cache", StringComparison.OrdinalIgnoreCase) && header.Value.Contains("HIT")) == true;

        public override async Task RunAction()
        {
            // Cloud Storage reads are consistent as soon as a write returns, so anything the edge fetches after the
            // purge is this run's text.
            _valueToLookFor = $"Date: {DateTime.UtcNow:R} GUID: {Guid.NewGuid():D} By Action-Delay-API {Program.VERSION} {_config.Location}";
            ThrowIfFailed(await _googleBroker.UploadTextObject(_jobConfig!.BucketName, _jobConfig.ObjectName, _valueToLookFor, _jobConfig.ServiceAccountJson, CancellationToken.None), "updating the file to purge");
            await RunRepeatableAction();
        }

        public override async Task RunRepeatableAction() =>
            JobData.APIResponseTimeUtc = ThrowIfFailed(await _fastlyBroker.PurgeUrl(Url, CancellationToken.None), "purging Fastly");

        private T ThrowIfFailed<T>(Result<T> result, string action)
        {
            if (result.IsSuccess) return result.Value;
            var error = result.Errors.FirstOrDefault();
            _logger.LogCritical($"{Name}: failure {action}: {error?.Message}");
            throw error as CustomAPIError ?? new CustomAPIError($"Failure {action}: {error?.Message}");
        }

        private async Task<Result<SerializableHttpResponse>> SendRequest(Location location, CancellationToken token)
        {
            var request = new NATSHttpRequest()
            {
                Headers = new Dictionary<string, string>() { { "User-Agent", $"Action-Delay-API {Name} {Program.VERSION}" } },
                URL = Url,
                TimeoutMs = 10_000,
                EnableConnectionReuse = true,
                ResponseHeaders = new List<string>() { "X-Cache" },
            };
            request.SetDefaultsFromLocation(location);
            return await _queue.HTTP(request, location, token);
        }

        public override async Task<RunLocationResult> RunLocation(Location location, CancellationToken token)
        {
            var tryGet = await SendRequest(location, token);
            if (tryGet.IsFailed)
            {
                _logger.LogInformation($"{location.Name}: Error getting response {tryGet.Errors.FirstOrDefault()?.Message}, aborting location..");
                return RunLocationResult.TransportFailure(tryGet.Errors, null, -1);
            }

            var response = tryGet.Value;
            var done = response.StatusCode == HttpStatusCode.OK && response.Body == _valueToLookFor;
            if (RateLimitedEventLogger.ShouldLog())
                _logger.LogInformation($"{Name}: {location.Name} {(done ? "sees the change" : $"does not see the change yet ({response.StatusCode})")}");

            if (done == false && response is { WasSuccess: false } && response.IsProbeAbort())
                return RunLocationResult.FromProbe(response, null, response.GetColoId());

            return new RunLocationResult(done, done ? "Deployed" : "Undeployed", response.ResponseUTC, response.ResponseTimeMs, response.GetColoId());
        }
    }
}
