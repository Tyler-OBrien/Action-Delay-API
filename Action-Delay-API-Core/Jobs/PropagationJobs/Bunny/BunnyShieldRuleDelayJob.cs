using System.Net;
using Action_Delay_API_Core.Broker;
using Action_Delay_API_Core.Broker.Bunny;
using Action_Delay_API_Core.Models.BunnyAPI.Shield;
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

namespace Action_Delay_API_Core.Jobs.PropagationJobs.Bunny
{
    /// <summary>
    /// Rewrites a Bunny Shield custom WAF rule so it blocks requests whose query string contains
    /// this run's token, then requests with that token from every location until Shield blocks it.
    /// The Shield zone has to be in Block mode: in Log mode the rule never blocks.
    /// </summary>
    public class BunnyShieldRuleDelayJob : BasePropagationJob
    {
        private readonly IBunnyAPIBroker _apiBroker;

        // Set before the first run too: locations are pre-warmed before RunAction, and must not ask with an empty value.
        private string _token = NewToken();

        private static string NewToken() => $"adp{Guid.NewGuid():N}";

        public BunnyShieldRuleDelayJob(IBunnyAPIBroker apiBroker, IOptions<LocalConfig> config, ILogger<BunnyShieldRuleDelayJob> logger, IQueue queue, IClickHouseService clickHouse, ActionDelayDatabaseContext dbContext, ILocationProvider locationProvider) : base(config, logger, clickHouse, dbContext, queue, locationProvider)
        {
            _apiBroker = apiBroker;
        }

        public override int TargetExecutionSecond => 15;

        public override bool OverlapProbes => _config.BunnyShieldRuleJob?.OverlapProbes ?? false;

        public override bool Enabled => _config.BunnyShieldRuleJob != null &&
                                        (_config.BunnyShieldRuleJob.Enabled.HasValue == false || _config.BunnyShieldRuleJob is
                                            { Enabled: true });

        public override string Name => "Bunny Shield Custom WAF Rule Delay Job";
        public override string InternalName => "bunnyshieldrule";

        public override string JobType => "BunnyDelay";

        public override string JobDescription => "Update a Shield custom WAF rule to block a new value, then run requests with that value until they are blocked";

        public override async Task HandleCompletion()
        {
            _logger.LogInformation($"Completed {Name}..");
        }

        public override async Task PreWarmRunLocation(Location location)
        {
            await SendRequest(location, CancellationToken.None);
        }

        public override async Task RunAction()
        {
            _token = NewToken();
            await RunRepeatableAction();
        }

        public override async Task RunRepeatableAction()
        {
            var rule = new BunnyShieldCustomWafRuleRequest
            {
                RuleName = "ActionDelayAPIProbe",
                RuleDescription = "ManagedByActionDelayAPI",
                RuleConfiguration = new BunnyShieldCustomWafRuleConfiguration
                {
                    VariableTypes = new Dictionary<string, string> { { "QUERY_STRING", "" } },
                    Value = _token,
                }
            };
            var tryUpdate = await _apiBroker.UpdateShieldCustomWafRule(_config.BunnyShieldRuleJob.RuleId, rule, _config.BunnyShieldRuleJob.API_Key, CancellationToken.None);
            if (tryUpdate.IsFailed)
            {
                _logger.LogCritical($"Failure updating Shield rule, logs: {tryUpdate.Errors?.FirstOrDefault()?.Message}");
                if (tryUpdate.Errors?.FirstOrDefault() is CustomAPIError apiError) throw apiError;
                throw new CustomAPIError(
                    $"Failure updating Shield rule, logs: {tryUpdate.Errors?.FirstOrDefault()?.Message}");
            }

            JobData.APIResponseTimeUtc = tryUpdate.Value.ResponseTimeMs;
        }

        private async Task<Result<SerializableHttpResponse>> SendRequest(Location location, CancellationToken token)
        {
            var newRequest = new NATSHttpRequest
            {
                Headers = new Dictionary<string, string>
                {
                    { "User-Agent", $"Action-Delay-API {Name} {Program.VERSION}" },
                },
                URL = $"https://{_config.BunnyShieldRuleJob.TargetHostname}/?adp={_token}",
                TimeoutMs = 10_000,
                EnableConnectionReuse = false,
                ReturnBody = false,
                ReturnBodyOnError = false,
                ResponseHeaders = new List<string> { "cdn-status" },
            };
            newRequest.SetDefaultsFromLocation(location);

            return await _queue.HTTP(newRequest, location, token);
        }

        /// <summary>
        /// Shield answers a blocked request with 403. An edge rule that forces the zone's status to
        /// 200 (ours does, so the blackhole origin reads as healthy) rewrites that too, but Bunny
        /// still reports the real one in CDN-Status.
        /// </summary>
        public static bool IsBlocked(SerializableHttpResponse response)
        {
            if (response.StatusCode == HttpStatusCode.Forbidden) return true;
            var cdnStatus = response.Headers?.FirstOrDefault(header =>
                header.Key.Equals("cdn-status", StringComparison.OrdinalIgnoreCase)).Value;
            return cdnStatus?.Trim() == "403";
        }

        public override async Task<RunLocationResult> RunLocation(Location location, CancellationToken token)
        {
            var tryGetResult = await SendRequest(location, token);

            if (tryGetResult.IsFailed)
            {
                _logger.LogInformation(
                    $"Error getting response {tryGetResult.Errors.FirstOrDefault()?.Message}, aborting location..");
                return RunLocationResult.TransportFailure(tryGetResult.Errors, null, -1);
            }

            var getResponse = tryGetResult.Value;

            if (IsBlocked(getResponse))
            {
                if (RateLimitedEventLogger.ShouldLog())
                    _logger.LogInformation($"{location.Name} is blocked by the new rule! Let's remove this and move on..");
                return new RunLocationResult(true, "Deployed", getResponse.ResponseUTC, getResponse.ResponseTimeMs,
                    getResponse.GetColoId());
            }

            if (getResponse is { WasSuccess: false } && getResponse.IsProbeAbort())
            {
                _logger.LogInformation($"{location.Name} could not complete the request ({getResponse.StatusCode}), aborting location");
                return RunLocationResult.FromProbe(getResponse, null, getResponse.GetColoId());
            }

            if (RateLimitedEventLogger.ShouldLog())
                _logger.LogInformation($"{location.Name} got {getResponse.StatusCode}, not blocked yet. Let's try again...");
            return new RunLocationResult(false, "Undeployed", getResponse.ResponseUTC, getResponse.ResponseTimeMs,
                getResponse.GetColoId());
        }
    }
}
