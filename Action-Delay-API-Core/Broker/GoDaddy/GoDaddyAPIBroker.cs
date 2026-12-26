using System.Diagnostics;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Action_Delay_API_Core.Models.Errors;
using Action_Delay_API_Core.Models.Local;
using FluentResults;

namespace Action_Delay_API_Core.Broker.GoDaddy
{
    /// <summary>One call per change: an account gets 20,000 a month.</summary>
    public class GoDaddyAPIBroker : IGoDaddyAPIBroker
    {
        private readonly HttpClient _httpClient;
        private readonly ILogger _logger;

        public GoDaddyAPIBroker(HttpClient httpClient, ILogger<GoDaddyAPIBroker> logger)
        {
            _httpClient = httpClient;
            _httpClient.Timeout = TimeSpan.FromSeconds(30);
            _logger = logger;
        }

        public async Task<Result<double>> SetTxtRecord(GoDaddyDelayConfig config, string value, CancellationToken token)
        {
            const string what = "Updating the GoDaddy DNS record";
            var dns = config.DNS!;
            var span = SentrySdk.GetSpan()?.StartChild("http", what);
            var timer = Stopwatch.StartNew();
            try
            {
                // GoDaddy replaces the whole record, and takes no TTL below 600
                var record = new JsonObject { ["name"] = dns.RecordName, ["type"] = "TXT", ["data"] = value, ["ttl"] = 600 };
                using var request = new HttpRequestMessage(HttpMethod.Put, $"https://api.godaddy.com/v3/domains/zones/{dns.ZoneName}/dns-records/{dns.RecordId}")
                {
                    Headers = { Authorization = new AuthenticationHeaderValue("Bearer", config.ApiToken) },
                    Content = new StringContent(record.ToJsonString(), Encoding.UTF8, "application/json"),
                };
                using var response = await _httpClient.SendAsync(request, token);
                var elapsed = timer.Elapsed.TotalMilliseconds;
                if (response.IsSuccessStatusCode)
                {
                    span?.Finish();
                    return elapsed;
                }

                span?.Finish(SpanStatus.InternalError);
                var reason = ErrorReason(await response.Content.ReadAsStringAsync(token));
                _logger.LogCritical("{what}: GoDaddy answered {status}: {reason}", what, (int)response.StatusCode, reason);
                return Result.Fail(new CustomAPIError($"{what}: {reason}, status code: {response.StatusCode}", (int)response.StatusCode, $"Error: {reason}", "", elapsed));
            }
            catch (Exception ex) when (ex is HttpRequestException or OperationCanceledException)
            {
                span?.Finish(SpanStatus.InternalError);
                _logger.LogCritical(ex, "{what}: no answer from GoDaddy", what);
                return Result.Fail(new CustomAPIError($"{what}: no answer from GoDaddy: {ex.Message}", 0, $"API Error, reason: {ex.Message}", "", timer.Elapsed.TotalMilliseconds));
            }
        }

        /// <summary>The error's code, a fixed word. Its message can name the account, and errors are stored and shown.</summary>
        private static string ErrorReason(string body)
        {
            string? code = null;
            try { code = (string?)JsonNode.Parse(body)?["code"]; }
            catch (Exception ex) when (ex is JsonException or InvalidOperationException or FormatException) { }

            return code != null && Regex.IsMatch(code, @"^[A-Za-z_]{1,100}$") ? code : "unreadable answer";
        }
    }
}
