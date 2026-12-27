using Action_Delay_API_Core.Models.NATS;
using Action_Delay_API_Core.Models.NATS.Requests;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;

namespace Action_Delay_API_Core.Broker.Azure
{
    /// <summary>
    /// Signs a request to Azure Blob Storage in its headers (Shared Key). Azure's other way, a signature in the address,
    /// would end up in error messages, which are public.
    /// </summary>
    public static class AzureBlobRequestSigner
    {
        public static void Sign(NATSHttpRequest request, string accountKey, DateTime nowUtc)
        {
            var url = new Uri(request.URL);
            var account = url.Host.Split('.')[0];
            request.Headers["x-ms-date"] = nowUtc.ToString("R", CultureInfo.InvariantCulture);
            request.Headers["x-ms-version"] = "2021-12-02";

            var signedHeaders = string.Concat(request.Headers
                .Where(header => header.Key.StartsWith("x-ms-", StringComparison.OrdinalIgnoreCase))
                .Select(header => (Name: header.Key.ToLowerInvariant(), header.Value))
                .OrderBy(header => header.Name, StringComparer.Ordinal)
                .Select(header => $"{header.Name}:{header.Value}\n"));
            // The empty lines are headers we don't send, such as Content-Type and If-Match.
            var toSign = $"{request.Method ?? MethodType.GET}\n\n\n{request.RandomBytesBody}\n\n\n\n\n\n\n\n\n{signedHeaders}/{account}{url.AbsolutePath}";

            var signature = Convert.ToBase64String(HMACSHA256.HashData(Convert.FromBase64String(accountKey), Encoding.UTF8.GetBytes(toSign)));
            request.Headers["Authorization"] = $"SharedKey {account}:{signature}";
        }
    }
}
