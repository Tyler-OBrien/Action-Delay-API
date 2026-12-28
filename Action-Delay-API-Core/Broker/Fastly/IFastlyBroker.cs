using FluentResults;

namespace Action_Delay_API_Core.Broker.Fastly
{
    public interface IFastlyBroker
    {
        /// <summary>Purges one address. Fastly takes these from anybody unless the service asks for a token. Returns how long it took to answer, in milliseconds.</summary>
        Task<Result<double>> PurgeUrl(string url, CancellationToken token);

        /// <summary>
        /// Puts a change to a service live the way Fastly does it: copies the active version, replaces one VCL snippet in the copy and
        /// activates it. Returns how long the activation took to answer, in milliseconds.
        /// </summary>
        Task<Result<double>> DeploySnippet(string apiToken, string serviceId, string snippet, string content, CancellationToken token);

        /// <summary>Changes a dictionary value, which needs no new version. Returns how long it took to answer, in milliseconds.</summary>
        Task<Result<double>> SetDictionaryItem(string apiToken, string serviceId, string dictionaryId, string key, string value, CancellationToken token);
    }
}
