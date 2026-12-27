using Action_Delay_API_Core.Extensions;
using Action_Delay_API_Core.Models.GoogleCloudAPI;
using FluentResults;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;

namespace Action_Delay_API_Core.Broker.Google
{
    public partial class GoogleComputeAPIBroker
    {
        private const string GoogleStorageScope = "https://www.googleapis.com/auth/devstorage.read_write";

        public async Task<Result<GoogleCloudAPIResponse>> UploadTextObject(
            string bucketName,
            string objectName,
            string text,
            string serviceAccountJson,
            CancellationToken token,
            string cacheControl = "no-store")
        {
            var tryGetToken = await TryGetAccessToken(serviceAccountJson, token, GoogleStorageScope);
            if (tryGetToken.IsFailed) return Result.Fail(tryGetToken.Errors);

            // Cloud Storage caches public objects itself for an hour unless told not to, which would hand Cloud
            // CDN the old text right after a purge. The CDN still caches it: its mode is FORCE_CACHE_ALL.
            var metadata = JsonSerializer.Serialize(new { name = objectName, cacheControl });
            var httpRequest = new HttpRequestMessage(HttpMethod.Post,
                $"https://storage.googleapis.com/upload/storage/v1/b/{bucketName}/o?uploadType=multipart");
            httpRequest.Headers.Authorization = new AuthenticationHeaderValue("Bearer", tryGetToken.Value);
            httpRequest.Content = new MultipartContent("related")
            {
                new StringContent(metadata, Encoding.UTF8, "application/json"),
                new StringContent(text, Encoding.UTF8, "text/plain"),
            };

            var tryUpload = await _httpClient.ProcessHttpRequestAsyncGoogleCloud(
                httpRequest, "Uploading Google Cloud Storage object", _logger);
            if (tryUpload.IsFailed) return Result.Fail(tryUpload.Errors);
            return tryUpload.Value!;
        }

        public async Task<Result<GoogleCloudAPIResponse>> InvalidateCache(
            string projectId,
            string urlMapName,
            string host,
            string path,
            string serviceAccountJson,
            CancellationToken token)
        {
            var tryGetToken = await TryGetAccessToken(serviceAccountJson, token);
            if (tryGetToken.IsFailed) return Result.Fail(tryGetToken.Errors);

            var httpRequest = new HttpRequestMessage(HttpMethod.Post,
                $"compute/v1/projects/{projectId}/global/urlMaps/{urlMapName}/invalidateCache");
            httpRequest.Headers.Authorization = new AuthenticationHeaderValue("Bearer", tryGetToken.Value);
            httpRequest.Content = new StringContent(JsonSerializer.Serialize(new { host, path }), Encoding.UTF8,
                "application/json");

            // Returns a PENDING global Operation; not waited for, same as PatchUrlMap.
            var tryInvalidate = await _httpClient.ProcessHttpRequestAsyncGoogleCloud(
                httpRequest, "Invalidating Google Cloud CDN cache", _logger);
            if (tryInvalidate.IsFailed) return Result.Fail(tryInvalidate.Errors);
            return tryInvalidate.Value!;
        }
    }
}
