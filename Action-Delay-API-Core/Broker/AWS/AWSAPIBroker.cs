using System.Diagnostics;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using System.Xml.Linq;
using Action_Delay_API_Core.Models.Errors;
using Action_Delay_API_Core.Models.Local;
using FluentResults;

namespace Action_Delay_API_Core.Broker.AWS
{
    /// <summary>The few Route 53, S3, CloudFront and WAF calls the AWS delay jobs make.</summary>
    public class AWSAPIBroker : IAWSAPIBroker
    {
        // CloudFront, its WAF and Route 53 are global services with their API in us-east-1, and the bucket is there too.
        private const string Region = "us-east-1";
        private const string CloudFront = "https://cloudfront.amazonaws.com/2020-05-31";
        private static readonly XNamespace CloudFrontXml = "http://cloudfront.amazonaws.com/doc/2020-05-31/";
        private static readonly XNamespace Route53Xml = "https://route53.amazonaws.com/doc/2013-04-01/";

        private readonly HttpClient _httpClient;
        private readonly ILogger _logger;

        public AWSAPIBroker(HttpClient httpClient, ILogger<AWSAPIBroker> logger)
        {
            _httpClient = httpClient;
            _httpClient.Timeout = TimeSpan.FromSeconds(60);
            _logger = logger;
        }

        public Task<Result<AWSAPIResponse>> UpsertTxtRecord(AWSDelayConfig config, string hostedZoneId, string recordName, string value, CancellationToken token)
        {
            var body = new XElement(Route53Xml + "ChangeResourceRecordSetsRequest",
                new XElement(Route53Xml + "ChangeBatch", new XElement(Route53Xml + "Changes", new XElement(Route53Xml + "Change",
                    new XElement(Route53Xml + "Action", "UPSERT"),
                    new XElement(Route53Xml + "ResourceRecordSet",
                        new XElement(Route53Xml + "Name", recordName),
                        new XElement(Route53Xml + "Type", "TXT"),
                        new XElement(Route53Xml + "TTL", 1),
                        new XElement(Route53Xml + "ResourceRecords", new XElement(Route53Xml + "ResourceRecord",
                            new XElement(Route53Xml + "Value", $"\"{value}\""))))))));
            return Send(config, "route53", HttpMethod.Post, $"https://route53.amazonaws.com/2013-04-01/hostedzone/{hostedZoneId}/rrset",
                Xml(body), "Updating Route 53 record", token);
        }

        public Task<Result<AWSAPIResponse>> PutTextObject(AWSDelayConfig config, string bucketName, string key, string text, CancellationToken token) =>
            Send(config, "s3", HttpMethod.Put, $"https://{bucketName}.s3.{Region}.amazonaws.com/{key}",
                new StringContent(text, Encoding.UTF8, "text/plain"), "Uploading S3 object", token);

        public Task<Result<AWSAPIResponse>> InvalidatePath(AWSDelayConfig config, string distributionId, string path, CancellationToken token)
        {
            var body = new XElement(CloudFrontXml + "InvalidationBatch",
                new XElement(CloudFrontXml + "Paths",
                    new XElement(CloudFrontXml + "Quantity", 1),
                    new XElement(CloudFrontXml + "Items", new XElement(CloudFrontXml + "Path", path))),
                // Repeating a reference returns the earlier invalidation, so a retried request isn't charged twice.
                new XElement(CloudFrontXml + "CallerReference", Guid.NewGuid().ToString("N")));
            return Send(config, "cloudfront", HttpMethod.Post, $"{CloudFront}/distribution/{distributionId}/invalidation",
                Xml(body), "Purging CloudFront", token);
        }

        public async Task<Result<AWSAPIResponse>> PublishFunction(AWSDelayConfig config, string functionName, string code, CancellationToken token)
        {
            var url = $"{CloudFront}/function/{functionName}";
            var current = await Send(config, "cloudfront", HttpMethod.Get, $"{url}/describe?Stage=DEVELOPMENT", null, "Reading CloudFront function", token);
            if (current.IsFailed) return current;

            var body = new XElement(CloudFrontXml + "UpdateFunctionRequest",
                new XElement(CloudFrontXml + "FunctionConfig",
                    new XElement(CloudFrontXml + "Comment", "Action Delay API: edge code test"),
                    new XElement(CloudFrontXml + "Runtime", "cloudfront-js-2.0")),
                new XElement(CloudFrontXml + "FunctionCode", Convert.ToBase64String(Encoding.UTF8.GetBytes(code))));
            var updated = await Send(config, "cloudfront", HttpMethod.Put, url, Xml(body), "Updating CloudFront function", token, current.Value.ETag);
            if (updated.IsFailed) return updated;

            return await Send(config, "cloudfront", HttpMethod.Post, $"{url}/publish", null, "Publishing CloudFront function", token, updated.Value.ETag);
        }

        public async Task<Result<AWSAPIResponse>> SetWebAclRule(AWSDelayConfig config, string aclName, string aclId, string ruleName, JsonObject? rule, CancellationToken token)
        {
            var id = new JsonObject { ["Name"] = aclName, ["Id"] = aclId, ["Scope"] = "CLOUDFRONT" };
            var current = await SendWaf(config, "GetWebACL", id, "Reading firewall", token);
            if (current.IsFailed) return current;

            var answer = JsonNode.Parse(current.Value.Body)!;
            var acl = answer["WebACL"]!;
            var rules = acl["Rules"]?.AsArray() ?? [];
            var others = rules.Where(existing => (string?)existing!["Name"] != ruleName).Select(existing => existing!.DeepClone()).ToList();
            if (rule == null && others.Count == rules.Count) return current;
            if (rule != null) others.Add(rule.DeepClone());

            var update = new JsonObject
            {
                ["Name"] = aclName, ["Id"] = aclId, ["Scope"] = "CLOUDFRONT",
                ["LockToken"] = (string?)answer["LockToken"],
                ["DefaultAction"] = acl["DefaultAction"]!.DeepClone(),
                ["VisibilityConfig"] = acl["VisibilityConfig"]!.DeepClone(),
                ["Rules"] = new JsonArray(others.ToArray()),
            };
            if ((string?)acl["Description"] is { Length: > 0 } description) update["Description"] = description;
            return await SendWaf(config, "UpdateWebACL", update, "Updating firewall", token);
        }

        private Task<Result<AWSAPIResponse>> SendWaf(AWSDelayConfig config, string operation, JsonObject body, string what, CancellationToken token) =>
            Send(config, "wafv2", HttpMethod.Post, $"https://wafv2.{Region}.amazonaws.com/",
                new StringContent(body.ToJsonString(), Encoding.UTF8, "application/x-amz-json-1.1"), what, token, target: $"AWSWAF_20190729.{operation}");

        private static StringContent Xml(XElement body) => new(body.ToString(SaveOptions.DisableFormatting), Encoding.UTF8, "application/xml");

        private async Task<Result<AWSAPIResponse>> Send(AWSDelayConfig config, string service, HttpMethod method, string url, HttpContent? content,
            string what, CancellationToken token, string? ifMatch = null, string? target = null)
        {
            var span = SentrySdk.GetSpan()?.StartChild("http", what);
            var timer = Stopwatch.StartNew();
            try
            {
                using var request = new HttpRequestMessage(method, url) { Content = content };
                if (ifMatch != null) request.Headers.TryAddWithoutValidation("If-Match", ifMatch);
                if (target != null) request.Headers.TryAddWithoutValidation("x-amz-target", target);
                AWSRequestSigner.Sign(request, content == null ? [] : await content.ReadAsByteArrayAsync(token), service, Region,
                    config.AccessKeyId, config.SecretAccessKey, DateTime.UtcNow);

                using var response = await _httpClient.SendAsync(request, token);
                var elapsed = timer.Elapsed.TotalMilliseconds;
                var body = await response.Content.ReadAsStringAsync(token);
                if (response.IsSuccessStatusCode)
                {
                    span?.Finish();
                    // "ETtag" is not a typo here: that is what CloudFront's UpdateFunction calls it.
                    var etag = response.Headers.Where(header => header.Key.ToLowerInvariant() is "etag" or "ettag").Select(header => header.Value.First()).FirstOrDefault();
                    return new AWSAPIResponse(body, etag, elapsed);
                }

                span?.Finish(SpanStatus.InternalError);
                var reason = ErrorReason(body);
                _logger.LogCritical("{what}: AWS answered {status}: {reason}", what, (int)response.StatusCode, reason);
                return Result.Fail(new CustomAPIError($"{what}: {reason}, status code: {response.StatusCode}", (int)response.StatusCode, $"Error: {reason}", "", elapsed));
            }
            catch (Exception ex) when (ex is HttpRequestException or OperationCanceledException)
            {
                span?.Finish(SpanStatus.InternalError);
                _logger.LogCritical(ex, "{what}: no answer from AWS", what);
                return Result.Fail(new CustomAPIError($"{what}: no answer from AWS: {ex.Message}", 0, $"API Error, reason: {ex.Message}", "", timer.Elapsed.TotalMilliseconds));
            }
        }

        /// <summary>The error's code and message, from XML (<c>Code</c>, <c>Message</c>) or JSON (<c>__type</c>, <c>message</c>). Account numbers are left out: errors are stored and shown.</summary>
        private static string ErrorReason(string body)
        {
            string? code = null, message = null;
            try
            {
                if (body.TrimStart().StartsWith('{'))
                {
                    var json = JsonNode.Parse(body)!;
                    code = ((string?)json["__type"])?.Split('#').Last();
                    message = (string?)json["message"] ?? (string?)json["Message"];
                }
                else
                {
                    var xml = XDocument.Parse(body).Descendants().ToList();
                    code = xml.FirstOrDefault(element => element.Name.LocalName == "Code")?.Value;
                    message = xml.FirstOrDefault(element => element.Name.LocalName == "Message")?.Value;
                }
            }
            catch (Exception ex) when (ex is JsonException or System.Xml.XmlException) { }

            var reason = code == null && message == null ? "unreadable answer" : $"{code}: {message}";
            reason = Regex.Replace(reason, @"\d{12}", "<account>");
            return reason.Length > 200 ? reason[..200] : reason;
        }
    }
}
