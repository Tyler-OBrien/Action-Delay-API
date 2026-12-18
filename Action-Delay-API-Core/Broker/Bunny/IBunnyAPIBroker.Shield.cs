using Action_Delay_API_Core.Models.BunnyAPI;
using Action_Delay_API_Core.Models.BunnyAPI.Shield;
using FluentResults;

namespace Action_Delay_API_Core.Broker.Bunny
{
    partial interface IBunnyAPIBroker
    {
        public Task<Result<BunnyAPIResponse>> UpdateShieldCustomWafRule(string ruleId, BunnyShieldCustomWafRuleRequest rule, string apiToken,
            CancellationToken token);
    }
}
