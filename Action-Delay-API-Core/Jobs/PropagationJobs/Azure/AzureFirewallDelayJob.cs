using Action_Delay_API_Core.Broker.Azure;
using Action_Delay_API_Core.Models.Database.Postgres;
using Action_Delay_API_Core.Models.Local;
using Action_Delay_API_Core.Models.NATS.Responses;
using Action_Delay_API_Core.Models.Services;
using Action_Delay_API_Core.Services.Locations;
using Microsoft.Extensions.Options;
using System.Net;
using System.Text.Json.Nodes;

namespace Action_Delay_API_Core.Jobs.PropagationJobs.Azure
{
    /// <summary>The rule blocks every value but one, and a run changes which.</summary>
    public class AzureFirewallDelayJob : BaseAzureFrontDoorDelayJob
    {
        private string _value = "";

        public AzureFirewallDelayJob(IAzureAPIBroker apiBroker, IOptions<LocalConfig> config, ILogger<AzureFirewallDelayJob> logger, IQueue queue, IClickHouseService clickHouse, ActionDelayDatabaseContext dbContext, ILocationProvider locationProvider) : base(apiBroker, config, logger, queue, clickHouse, dbContext, locationProvider) { }

        protected override BaseConfig? Section => _config.AzureDelay?.FrontDoor?.Firewall;
        protected override string Path => "/firewall";
        protected override string? ProbeHeader => _value;

        // Five minutes after the purge job: that one is done by then, and this one before the next purge.
        public override int TargetExecutionSecond => 5 * 60 + 46;
        public override TimeSpan CalculateBackoff(double totalWaitTimeInSeconds) => TimeSpan.FromSeconds(30);

        public override string Name => "Azure Front Door Firewall Rule Delay Job";
        public override string InternalName => "azurefirewall";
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
                ["name"] = "LetOneValueThrough", ["priority"] = 1, ["ruleType"] = "MatchRule", ["enabledState"] = "Enabled", ["action"] = "Block",
                ["matchConditions"] = new JsonArray(
                    new JsonObject { ["matchVariable"] = "RequestUri", ["operator"] = "EndsWith", ["negateCondition"] = false, ["matchValue"] = new JsonArray(Path) },
                    new JsonObject { ["matchVariable"] = "RequestHeader", ["selector"] = "x-adp-probe", ["operator"] = "Equal", ["negateCondition"] = true, ["matchValue"] = new JsonArray(_value) }),
            };
            JobData.APIResponseTimeUtc = ThrowIfFailed(await _apiBroker.SetFirewallRule(_config.AzureDelay!, rule, CancellationToken.None), "updating the firewall rule");
        }

        protected override bool SeesChange(SerializableHttpResponse response) => response.StatusCode == HttpStatusCode.OK;
    }
}
