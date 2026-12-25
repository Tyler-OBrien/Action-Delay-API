using Action_Delay_API_Core.Models.Local;
using FluentResults;

namespace Action_Delay_API_Core.Broker.Vultr
{
    public interface IVultrAPIBroker
    {
        /// <summary>Returns how long the API took, in milliseconds.</summary>
        Task<Result<double>> SetTxtRecord(VultrDelayConfig config, string value, CancellationToken token);
    }
}
