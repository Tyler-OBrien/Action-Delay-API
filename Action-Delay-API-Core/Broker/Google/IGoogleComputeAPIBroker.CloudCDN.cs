using Action_Delay_API_Core.Models.GoogleCloudAPI;
using FluentResults;

namespace Action_Delay_API_Core.Broker.Google
{
    public partial interface IGoogleComputeAPIBroker
    {
        /// <summary>Replaces a small text object in a Cloud Storage bucket. The cache control has to keep Cloud Storage from caching it.</summary>
        Task<Result<GoogleCloudAPIResponse>> UploadTextObject(string bucketName, string objectName, string text,
            string serviceAccountJson, CancellationToken token, string cacheControl = "no-store");

        /// <summary>Purges one path of one hostname from Cloud CDN.</summary>
        Task<Result<GoogleCloudAPIResponse>> InvalidateCache(string projectId, string urlMapName, string host,
            string path, string serviceAccountJson, CancellationToken token);
    }
}
