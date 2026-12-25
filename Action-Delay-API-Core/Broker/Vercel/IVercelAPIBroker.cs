using System.Text.Json.Nodes;
using Action_Delay_API_Core.Models.Local;
using FluentResults;

namespace Action_Delay_API_Core.Broker.Vercel
{
    /// <summary>Each returns how long the API took, in milliseconds.</summary>
    public interface IVercelAPIBroker
    {
        /// <summary>Deletes what the test project has cached under <paramref name="tag"/>, so the next request fetches it again.</summary>
        Task<Result<double>> PurgeTag(VercelDelayConfig config, string tag, CancellationToken token);

        /// <summary>Replaces one of the test project's firewall rules. It is live right away, there is no separate publish.</summary>
        Task<Result<double>> UpdateFirewallRule(VercelDelayConfig config, string ruleId, JsonObject rule, CancellationToken token);

        Task<Result<double>> SetTxtRecord(VercelDelayConfig config, string value, CancellationToken token);
    }
}
