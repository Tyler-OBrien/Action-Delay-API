using System.Diagnostics;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Action_Delay_API_Core.Models.Errors;
using Action_Delay_API_Core.Models.Local;
using FluentResults;

namespace Action_Delay_API_Core.Broker.Vercel
{
    public class VercelAPIBroker : IVercelAPIBroker
    {
        private readonly HttpClient _httpClient;
        private readonly ILogger _logger;

        public VercelAPIBroker(HttpClient httpClient, ILogger<VercelAPIBroker> logger)
        {
            _httpClient = httpClient;
            _httpClient.Timeout = TimeSpan.FromSeconds(30);
            _logger = logger;
        }

        public async Task<Result<double>> PurgeTag(VercelDelayConfig config, string tag, CancellationToken token) =>
            Time(await Send(config, config.Token, HttpMethod.Post, $"/v1/edge-cache/dangerously-delete-by-tags?projectIdOrName={config.ProjectId}",
                new JsonObject { ["tags"] = new JsonArray(tag), ["target"] = "production" }, "Purging the Vercel cache", token));

        public async Task<Result<double>> UpdateFirewallRule(VercelDelayConfig config, string ruleId, JsonObject rule, CancellationToken token) =>
            Time(await Send(config, config.Token, HttpMethod.Patch, $"/v1/security/firewall/config?projectId={config.ProjectId}",
                new JsonObject { ["action"] = "rules.update", ["id"] = ruleId, ["value"] = rule }, "Updating the Vercel firewall rule", token));

        public async Task<Result<double>> SetTxtRecord(VercelDelayConfig config, string value, CancellationToken token)
        {
            var dns = config.DNS!;
            // A record gets a new ID with every update, so there is none to keep in the settings.
            var list = await Send(config, dns.Token, HttpMethod.Get, $"/v4/domains/{dns.ZoneName}/records?limit=100", null, "Reading the Vercel DNS records", token);
            if (list.IsFailed) return Result.Fail(list.Errors);
            var record = (JsonNode.Parse(list.Value.Body)?["records"] as JsonArray)?.FirstOrDefault(r => (string?)r?["type"] == "TXT" && (string?)r["name"] == dns.RecordName);
            if (record == null) return Result.Fail(new CustomAPIError("The Vercel DNS record to update is missing"));

            return Time(await Send(config, dns.Token, HttpMethod.Patch, $"/v1/domains/records/{record["id"]}?", new JsonObject { ["value"] = value }, "Updating the Vercel DNS record", token));
        }

        private static Result<double> Time(Result<(string Body, double Ms)> result) => result.IsFailed ? Result.Fail(result.Errors) : result.Value.Ms;

        private async Task<Result<(string Body, double Ms)>> Send(VercelDelayConfig config, string bearer, HttpMethod method, string path, JsonObject? body, string what, CancellationToken token)
        {
            var span = SentrySdk.GetSpan()?.StartChild("http", what);
            var timer = Stopwatch.StartNew();
            try
            {
                using var request = new HttpRequestMessage(method, $"https://api.vercel.com{path}&teamId={config.TeamId}")
                {
                    Headers = { Authorization = new AuthenticationHeaderValue("Bearer", bearer) },
                    Content = body == null ? null : new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json"),
                };
                using var response = await _httpClient.SendAsync(request, token);
                var elapsed = timer.Elapsed.TotalMilliseconds;
                var answer = await response.Content.ReadAsStringAsync(token);
                if (response.IsSuccessStatusCode)
                {
                    span?.Finish();
                    return (answer, elapsed);
                }

                span?.Finish(SpanStatus.InternalError);
                var reason = ErrorReason(answer);
                _logger.LogCritical("{what}: Vercel answered {status}: {reason}", what, (int)response.StatusCode, reason);
                return Result.Fail(new CustomAPIError($"{what}: {reason}, status code: {response.StatusCode}", (int)response.StatusCode, $"Error: {reason}", "", elapsed));
            }
            catch (Exception ex) when (ex is HttpRequestException or OperationCanceledException)
            {
                span?.Finish(SpanStatus.InternalError);
                _logger.LogCritical(ex, "{what}: no answer from Vercel", what);
                return Result.Fail(new CustomAPIError($"{what}: no answer from Vercel: {ex.Message}", 0, $"API Error, reason: {ex.Message}", "", timer.Elapsed.TotalMilliseconds));
            }
        }

        /// <summary>The error's code and message. IDs are left out: errors are stored and shown.</summary>
        private static string ErrorReason(string body)
        {
            JsonObject? error = null;
            try { error = JsonNode.Parse(body)?["error"] as JsonObject; }
            catch (Exception ex) when (ex is JsonException or InvalidOperationException) { }

            var reason = error == null ? "unreadable answer" : $"{error["code"]}: {error["message"]}";
            reason = Regex.Replace(reason, @"\b(team|prj|user|rule|rec)_\w+", "<id>");
            return reason.Length > 200 ? reason[..200] : reason;
        }
    }
}
