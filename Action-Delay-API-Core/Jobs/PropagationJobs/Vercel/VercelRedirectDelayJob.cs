using Action_Delay_API_Core.Broker.Vercel;
using Action_Delay_API_Core.Models.Database.Postgres;
using Action_Delay_API_Core.Models.Local;
using Action_Delay_API_Core.Models.NATS.Responses;
using Action_Delay_API_Core.Models.Services;
using Action_Delay_API_Core.Services.Locations;
using Microsoft.Extensions.Options;
using System.Text.Json.Nodes;

namespace Action_Delay_API_Core.Jobs.PropagationJobs.Vercel
{
    /// <summary>Vercel's redirects that don't need a deployment are firewall rules too.</summary>
    public class VercelRedirectDelayJob : BaseVercelDelayJob
    {
        private string _target = "";

        public VercelRedirectDelayJob(IVercelAPIBroker apiBroker, IOptions<LocalConfig> config, ILogger<VercelRedirectDelayJob> logger, IQueue queue, IClickHouseService clickHouse, ActionDelayDatabaseContext dbContext, ILocationProvider locationProvider) : base(apiBroker, config, logger, queue, clickHouse, dbContext, locationProvider) { }

        protected override BaseConfig? Section => _config.VercelDelay?.Redirect;
        protected override string Path => "/redirect";

        // The Vercel jobs run 10 minutes apart: together they look like an attack to Vercel.
        public override int TargetExecutionSecond => 10 * 60 + 32;

        public override string Name => "Vercel Redirect Delay Job";
        public override string InternalName => "vercelredirect";
        public override string JobDescription => "Update a firewall rule which performs a redirect, changing the redirect to a different target, and then running requests until the location header is updated";

        public override async Task RunAction()
        {
            _target = $"https://{VercelConfig.Hostname}/?run={Guid.NewGuid():N}";
            await RunRepeatableAction();
        }

        public override async Task RunRepeatableAction()
        {
            var rule = new JsonObject
            {
                ["name"] = "Redirect", ["description"] = "Managed by Action-Delay-API", ["active"] = true,
                ["conditionGroup"] = new JsonArray(new JsonObject
                {
                    ["conditions"] = new JsonArray(new JsonObject { ["type"] = "path", ["op"] = "eq", ["value"] = Path })
                }),
                ["action"] = new JsonObject
                {
                    ["mitigate"] = new JsonObject { ["action"] = "redirect", ["redirect"] = new JsonObject { ["location"] = _target, ["permanent"] = false } }
                },
            };
            JobData.APIResponseTimeUtc = ThrowIfFailed(await _apiBroker.UpdateFirewallRule(VercelConfig, VercelConfig.Redirect!.RuleId, rule, CancellationToken.None), "updating the redirect");
        }

        protected override bool SeesChange(SerializableHttpResponse response) => Header(response, "Location") == _target;
    }
}
