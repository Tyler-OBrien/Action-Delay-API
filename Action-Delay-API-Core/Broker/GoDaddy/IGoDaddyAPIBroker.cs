using Action_Delay_API_Core.Models.Local;
using FluentResults;

namespace Action_Delay_API_Core.Broker.GoDaddy
{
    public interface IGoDaddyAPIBroker
    {
        /// <summary>Returns how long the API took, in milliseconds.</summary>
        Task<Result<double>> SetTxtRecord(GoDaddyDelayConfig config, string value, CancellationToken token);
    }
}
