using Action_Delay_API_Core.Services.Locations;
using Action_Delay_API_Core.Broker.Google;
using Action_Delay_API_Core.Models.Database.Postgres;
using Action_Delay_API_Core.Models.Errors;
using Action_Delay_API_Core.Models.GoogleCloudAPI;
using Action_Delay_API_Core.Models.Jobs;
using Action_Delay_API_Core.Models.Local;
using Action_Delay_API_Core.Models.NATS.Requests;
using Action_Delay_API_Core.Models.NATS.Responses;
using Action_Delay_API_Core.Models.Services;
using FluentResults;
using Microsoft.Extensions.Options;
using System.Net;

namespace Action_Delay_API_Core.Jobs.PropagationJobs.Google
{
    public class GoogleCloudCDNPurgeDelayJob : BasePropagationJob
    {
        private readonly IGoogleComputeAPIBroker _apiBroker;
        internal GoogleCloudCDNPurgeDelayJobConfig _jobConfig;
        internal string _valueToLookFor;

        public GoogleCloudCDNPurgeDelayJob(IGoogleComputeAPIBroker apiBroker, IOptions<LocalConfig> config, ILogger<GoogleCloudCDNPurgeDelayJob> logger, IQueue queue, IClickHouseService clickHouse, ActionDelayDatabaseContext dbContext, ILocationProvider locationProvider) : base(config, logger, clickHouse, dbContext, queue, locationProvider)
        {
            _jobConfig = _config.GoogleCloudCDNPurgeJob;
            _apiBroker = apiBroker;
        }

        public override int TargetExecutionSecond => 26;
        public override int RunEveryMinutes => _jobConfig?.RunEveryMinutes ?? 20;
        public override bool Enabled => _jobConfig != null && (_jobConfig.Enabled.HasValue == false || _jobConfig is { Enabled: true });

        public override string Name => "Google Cloud CDN Purge Delay Job";
        public override string InternalName => "googlepurge";
        public override string JobType => "GoogleDelay";
        public override string JobDescription => "Warm up a file until all locations see it cached, replace its text, invalidate its URL in Cloud CDN and check until the new text is being served on edge";

        public override async Task HandleCompletion()
        {
            _logger.LogInformation($"Completed {Name}..");
        }

        public override async Task PreWarmRunLocation(Location location)
        {
            await SendRequest(location, CancellationToken.None);
        }

        private const int WarmRetries = 5;

        /// <summary>How long the edge must have held its copy before a location counts as warmed.</summary>
        private static readonly TimeSpan WarmMinCacheAge = TimeSpan.FromSeconds(10);

        public TimeSpan WarmRetryDelay { get; set; } = TimeSpan.FromSeconds(3);
        private static readonly TimeSpan WarmTimeout = TimeSpan.FromSeconds(45);

        /// <summary>Waits until <paramref name="location"/> gets a settled cached copy, so there is something to purge. Never throws.</summary>
        private async Task WarmLocation(Location location, CancellationToken token)
        {
            try
            {
                for (int i = 0; i < WarmRetries; i++)
                {
                    var response = await SendRequest(location, token);
                    if (response.IsSuccess && CacheAgeSeconds(response.Value) >= WarmMinCacheAge.TotalSeconds)
                        return;
                    await Task.Delay(WarmRetryDelay, token);
                }
                _logger.LogInformation($"{Name}: {location.Name} has no settled cached copy after {WarmRetries} tries, purging anyway");
            }
            catch (OperationCanceledException)
            {
                _logger.LogInformation($"{Name}: gave up warming {location.Name} after {WarmTimeout.TotalSeconds} seconds, purging anyway");
            }
            catch (Exception ex)
            {
                _logger.LogCritical(ex, $"{Name}: failure warming {location.Name}");
            }
        }

        /// <summary>Cloud CDN sends Age only on a cache hit.</summary>
        private static int? CacheAgeSeconds(SerializableHttpResponse response)
        {
            var age = response.Headers?.FirstOrDefault(header => header.Key.Equals("Age", StringComparison.OrdinalIgnoreCase)).Value;
            return int.TryParse(age, out var seconds) ? seconds : null;
        }

        public override async Task RunAction()
        {
            using (var warmCancellation = new CancellationTokenSource(WarmTimeout))
            {
                await Task.WhenAll(RunLocations.Select(location => WarmLocation(location, warmCancellation.Token)));
            }

            // Cloud Storage reads are consistent as soon as a write returns, so anything the edge fetches after the
            // purge is this run's text.
            _valueToLookFor = $"Date: {DateTime.UtcNow:R} GUID: {Guid.NewGuid():D} By Action-Delay-API {Program.VERSION} {_config.Location}";
            ThrowIfFailed(await _apiBroker.UploadTextObject(_jobConfig.BucketName, _jobConfig.ObjectName,
                _valueToLookFor, _jobConfig.ServiceAccountJson, CancellationToken.None), "updating the file to purge");

            await RunRepeatableAction();
        }

        public override async Task RunRepeatableAction()
        {
            var tryPurge = await _apiBroker.InvalidateCache(_jobConfig.ProjectId, _jobConfig.UrlMapName,
                _jobConfig.Hostname, $"/{_jobConfig.ObjectName}", _jobConfig.ServiceAccountJson, CancellationToken.None);
            ThrowIfFailed(tryPurge, "purging Cloud CDN");
            this.JobData.APIResponseTimeUtc = tryPurge.Value.ResponseTimeMs;
        }

        private void ThrowIfFailed(Result<GoogleCloudAPIResponse> result, string action)
        {
            if (result.IsSuccess) return;
            var error = result.Errors.FirstOrDefault();
            _logger.LogCritical($"{Name}: failure {action}: {error?.Message}");
            throw error as CustomAPIError ?? new CustomAPIError($"Failure {action}: {error?.Message}");
        }

        private async Task<Result<SerializableHttpResponse>> SendRequest(Location location, CancellationToken token)
        {
            var newRequest = new NATSHttpRequest()
            {
                Headers = new Dictionary<string, string>()
                {
                    { "User-Agent", $"Action-Delay-API {Name} {Program.VERSION}" },
                },
                URL = $"https://{_jobConfig.Hostname}/{_jobConfig.ObjectName}",
                TimeoutMs = 10_000,
                EnableConnectionReuse = true,
                ResponseHeaders = new List<string>() { "Age" },
            };
            newRequest.SetDefaultsFromLocation(location);
            return await _queue.HTTP(newRequest, location, token);
        }

        public override async Task<RunLocationResult> RunLocation(Location location, CancellationToken token)
        {
            var tryGetResult = await SendRequest(location, token);
            if (tryGetResult.IsFailed)
            {
                _logger.LogInformation($"{location.Name}: Error getting response {tryGetResult.Errors.FirstOrDefault()?.Message}, aborting location..");
                return RunLocationResult.TransportFailure(tryGetResult.Errors, null, -1);
            }

            var getResponse = tryGetResult.Value;
            var sawChange = getResponse.StatusCode == HttpStatusCode.OK &&
                            string.Equals(getResponse.Body, _valueToLookFor, StringComparison.Ordinal);

            if (RateLimitedEventLogger.ShouldLog())
                _logger.LogInformation($"{Name}: {location.Name} {(sawChange ? "sees the change" : $"sees {getResponse.Body} ({getResponse.StatusCode}, age {CacheAgeSeconds(getResponse)}) instead of {_valueToLookFor}")}");

            if (sawChange == false && getResponse is { WasSuccess: false } && getResponse.IsProbeAbort())
            {
                _logger.LogInformation($"{location.Name} probe abort on {getResponse.StatusCode}, aborting loc");
                return RunLocationResult.FromProbe(getResponse, null, getResponse.GetColoId());
            }

            return new RunLocationResult(sawChange, sawChange ? "Deployed" : "Undeployed", getResponse.ResponseUTC,
                getResponse.ResponseTimeMs, getResponse.GetColoId());
        }
    }
}
