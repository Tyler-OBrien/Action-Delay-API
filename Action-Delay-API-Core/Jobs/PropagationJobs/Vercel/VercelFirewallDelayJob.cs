using Action_Delay_API_Core.Broker.Vercel;
using Action_Delay_API_Core.Models.Database.Postgres;
using Action_Delay_API_Core.Models.Local;
using Action_Delay_API_Core.Models.NATS.Responses;
using Action_Delay_API_Core.Models.Services;
using Action_Delay_API_Core.Services.Locations;
using Microsoft.Extensions.Options;
using System.Net;
using System.Text.Json.Nodes;

namespace Action_Delay_API_Core.Jobs.PropagationJobs.Vercel
{
    /// <summary>
    /// The rule blocks every value but one, and a run changes which. Vercel also blocks addresses by itself, with the
    /// same 403 as our rule: getting through can't be mistaken for that, being blocked could.
    /// </summary>
    public class VercelFirewallDelayJob : BaseVercelDelayJob
    {
        private string _value = "";

        public VercelFirewallDelayJob(IVercelAPIBroker apiBroker, IOptions<LocalConfig> config, ILogger<VercelFirewallDelayJob> logger, IQueue queue, IClickHouseService clickHouse, ActionDelayDatabaseContext dbContext, ILocationProvider locationProvider) : base(apiBroker, config, logger, queue, clickHouse, dbContext, locationProvider) { }

        protected override BaseConfig? Section => _config.VercelDelay?.Firewall;
        protected override string Path => "/firewall";
        protected override string? ProbeHeader => _value;

        public override int TargetExecutionSecond => 12;

        public override string Name => "Vercel Firewall Rule Delay Job";
        public override string InternalName => "vercelfirewall";
        public override string JobDescription => "Update a custom firewall rule which blocks every request without a certain value to expect a new one, then run requests with the new value until they get through";

        public override async Task RunAction()
        {
            _value = $"adp{Guid.NewGuid():N}";
            await RunRepeatableAction();
        }

        public override async Task RunRepeatableAction()
        {
            var rule = new JsonObject
            {
                ["name"] = "Let one header value through", ["description"] = "Managed by Action-Delay-API", ["active"] = true,
                ["conditionGroup"] = new JsonArray(new JsonObject
                {
                    ["conditions"] = new JsonArray(
                        new JsonObject { ["type"] = "path", ["op"] = "eq", ["value"] = Path },
                        new JsonObject { ["type"] = "header", ["key"] = "x-adp-probe", ["op"] = "neq", ["value"] = _value })
                }),
                ["action"] = new JsonObject { ["mitigate"] = new JsonObject { ["action"] = "deny" } },
            };
            JobData.APIResponseTimeUtc = ThrowIfFailed(await _apiBroker.UpdateFirewallRule(VercelConfig, VercelConfig.Firewall!.RuleId, rule, CancellationToken.None), "updating the firewall rule");
        }

        protected override bool SeesChange(SerializableHttpResponse response) => response.StatusCode == HttpStatusCode.OK;
    }
}
