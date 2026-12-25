using FluentResults;

namespace Action_Delay_API_Core.Broker.Fastly
{
    public interface IFastlyBroker
    {
        /// <summary>Purges one address. Fastly takes these from anybody unless the service asks for a token. Returns how long it took to answer, in milliseconds.</summary>
        Task<Result<double>> PurgeUrl(string url, CancellationToken token);
    }
}
