using Action_Delay_API_Core.Models.Local;
using FluentResults;

namespace Action_Delay_API_Core.Broker.Azure
{
    public interface IAzureAPIBroker
    {
        /// <summary>Creates or replaces the TXT record in the config's DNS section. Returns how long Azure took to accept it, in milliseconds.</summary>
        Task<Result<double>> SetTxtRecord(AzureDelayConfig config, string value, CancellationToken token);
    }
}
