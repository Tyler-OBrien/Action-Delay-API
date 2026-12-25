using System.Security.Cryptography;
using System.Text;

namespace Action_Delay_API_Core.Broker.AWS
{
    /// <summary>
    /// AWS Signature Version 4 in the Authorization header. Signs the host and every x-amz-* header. Paths have to be
    /// made of characters that need no escaping, and query parameters given in alphabetical order.
    /// </summary>
    public static class AWSRequestSigner
    {
        public static void Sign(HttpRequestMessage request, byte[] body, string service, string region, string accessKeyId, string secretAccessKey, DateTime nowUtc)
        {
            var time = nowUtc.ToString("yyyyMMdd'T'HHmmss'Z'");
            var scope = $"{time[..8]}/{region}/{service}/aws4_request";
            var bodyHash = Hex(SHA256.HashData(body));
            request.Headers.TryAddWithoutValidation("x-amz-content-sha256", bodyHash);
            request.Headers.TryAddWithoutValidation("x-amz-date", time);

            var uri = request.RequestUri!;
            var headers = request.Headers
                .Where(header => header.Key.StartsWith("x-amz-", StringComparison.OrdinalIgnoreCase))
                .Select(header => (Name: header.Key.ToLowerInvariant(), Value: string.Join(",", header.Value).Trim()))
                .Append((Name: "host", Value: uri.Host))
                .OrderBy(header => header.Name, StringComparer.Ordinal).ToList();
            var signedHeaders = string.Join(";", headers.Select(header => header.Name));

            var canonicalRequest = string.Join("\n", request.Method.Method, uri.AbsolutePath, uri.Query.TrimStart('?'),
                string.Concat(headers.Select(header => $"{header.Name}:{header.Value}\n")), signedHeaders, bodyHash);
            var toSign = $"AWS4-HMAC-SHA256\n{time}\n{scope}\n{Hex(SHA256.HashData(Encoding.UTF8.GetBytes(canonicalRequest)))}";

            var key = Encoding.UTF8.GetBytes("AWS4" + secretAccessKey);
            foreach (var part in scope.Split('/'))
                key = Hmac(key, part);
            request.Headers.TryAddWithoutValidation("Authorization",
                $"AWS4-HMAC-SHA256 Credential={accessKeyId}/{scope}, SignedHeaders={signedHeaders}, Signature={Hex(Hmac(key, toSign))}");
        }

        private static byte[] Hmac(byte[] key, string text) => HMACSHA256.HashData(key, Encoding.UTF8.GetBytes(text));
        private static string Hex(byte[] bytes) => Convert.ToHexStringLower(bytes);
    }
}
