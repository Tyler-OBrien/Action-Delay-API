using Action_Delay_API_Core.Models.Local;
using FluentResults;
using System.Text.Json.Nodes;

namespace Action_Delay_API_Core.Broker.Azure
{
    public interface IAzureAPIBroker
    {
        /// <summary>Creates or replaces the TXT record in the config's DNS section. Returns how long Azure took to accept it, in milliseconds.</summary>
        Task<Result<double>> SetTxtRecord(AzureDelayConfig config, string value, CancellationToken token);

        /// <summary>Purges one path of the config's Front Door. Returns how long Azure took to accept it, in milliseconds.</summary>
        Task<Result<double>> PurgeFrontDoor(AzureDelayConfig config, string path, CancellationToken token);

        /// <summary>Makes <paramref name="rule"/> the only one in the config's firewall policy. Returns how long Azure took to accept it, in milliseconds.</summary>
        Task<Result<double>> SetFirewallRule(AzureDelayConfig config, JsonObject rule, CancellationToken token);
    }
}
