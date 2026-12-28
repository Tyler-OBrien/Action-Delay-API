using System.Diagnostics;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Action_Delay_API_Core.Models.Errors;
using FluentResults;

namespace Action_Delay_API_Core.Broker.Fastly
{
    public class FastlyBroker : IFastlyBroker
    {
        private readonly HttpClient _httpClient;
        private readonly ILogger _logger;

        public FastlyBroker(HttpClient httpClient, ILogger<FastlyBroker> logger)
        {
            _httpClient = httpClient;
            _httpClient.Timeout = TimeSpan.FromSeconds(30);
            _logger = logger;
        }

        public async Task<Result<double>> PurgeUrl(string url, CancellationToken token)
        {
            var span = SentrySdk.GetSpan()?.StartChild("http", "Purging Fastly");
            var timer = Stopwatch.StartNew();
            try
            {
                using var request = new HttpRequestMessage(new HttpMethod("PURGE"), url);
                using var response = await _httpClient.SendAsync(request, token);
                var elapsed = timer.Elapsed.TotalMilliseconds;
                if (response.IsSuccessStatusCode)
                {
                    span?.Finish();
                    return elapsed;
                }

                span?.Finish(SpanStatus.InternalError);
                _logger.LogCritical("Purging Fastly: answered {status}", (int)response.StatusCode);
                return Result.Fail(new CustomAPIError($"Purging Fastly: status code: {response.StatusCode}", (int)response.StatusCode, $"HTTP {response.StatusCode}", "", elapsed));
            }
            catch (Exception ex) when (ex is HttpRequestException or OperationCanceledException)
            {
                span?.Finish(SpanStatus.InternalError);
                _logger.LogCritical(ex, "Purging Fastly: no answer");
                return Result.Fail(new CustomAPIError($"Purging Fastly: no answer: {ex.Message}", 0, $"API Error, reason: {ex.Message}", "", timer.Elapsed.TotalMilliseconds));
            }
        }

        public async Task<Result<double>> DeploySnippet(string apiToken, string serviceId, string snippet, string content, CancellationToken token)
        {
            // Only the active version, never the list: that one grows with every run, and Fastly doesn't delete versions.
            var active = await Send(apiToken, HttpMethod.Get, $"/service/{serviceId}/version/active", null, "Reading the Fastly version", token);
            if (active.IsFailed) return Result.Fail(active.Errors);

            var copy = await Send(apiToken, HttpMethod.Put, $"/service/{serviceId}/version/{active.Value.Number}/clone", null, "Copying the Fastly version", token);
            if (copy.IsFailed) return Result.Fail(copy.Errors);
            if (copy.Value.Number == null) return Result.Fail(new CustomAPIError("Copying the Fastly version: the answer has no version number"));

            var version = $"/service/{serviceId}/version/{copy.Value.Number}";
            var change = await Send(apiToken, HttpMethod.Put, $"{version}/snippet/{snippet}", ("content", content), "Changing the Fastly version", token);
            if (change.IsFailed) return Result.Fail(change.Errors);

            return Time(await Send(apiToken, HttpMethod.Put, $"{version}/activate", null, "Activating the Fastly version", token));
        }

        public async Task<Result<double>> SetDictionaryItem(string apiToken, string serviceId, string dictionaryId, string key, string value, CancellationToken token) =>
            Time(await Send(apiToken, HttpMethod.Put, $"/service/{serviceId}/dictionary/{dictionaryId}/item/{key}", ("item_value", value), "Updating the Fastly dictionary", token));

        private static Result<double> Time(Result<(int? Number, double Ms)> result) => result.IsFailed ? Result.Fail(result.Errors) : result.Value.Ms;

        private async Task<Result<(int? Number, double Ms)>> Send(string apiToken, HttpMethod method, string path, (string Name, string Value)? field, string what, CancellationToken token)
        {
            var span = SentrySdk.GetSpan()?.StartChild("http", what);
            var timer = Stopwatch.StartNew();
            try
            {
                using var request = new HttpRequestMessage(method, $"https://api.fastly.com{path}")
                {
                    Headers = { { "Fastly-Key", apiToken }, { "Accept", "application/json" } },
                    Content = field is { } f ? new FormUrlEncodedContent(new Dictionary<string, string> { [f.Name] = f.Value }) : null,
                };
                using var response = await _httpClient.SendAsync(request, token);
                var elapsed = timer.Elapsed.TotalMilliseconds;
                var answer = Parse(await response.Content.ReadAsStringAsync(token));
                if (response.IsSuccessStatusCode)
                {
                    span?.Finish();
                    return (answer?["number"] is JsonValue number && number.TryGetValue<int>(out var n) ? n : null, elapsed);
                }

                span?.Finish(SpanStatus.InternalError);
                var reason = ErrorReason(answer);
                _logger.LogCritical("{what}: Fastly answered {status}: {reason}", what, (int)response.StatusCode, reason);
                return Result.Fail(new CustomAPIError($"{what}: {reason}, status code: {response.StatusCode}", (int)response.StatusCode, $"Error: {reason}", "", elapsed));
            }
            catch (Exception ex) when (ex is HttpRequestException or OperationCanceledException)
            {
                span?.Finish(SpanStatus.InternalError);
                _logger.LogCritical(ex, "{what}: no answer from Fastly", what);
                return Result.Fail(new CustomAPIError($"{what}: no answer from Fastly: {ex.Message}", 0, $"API Error, reason: {ex.Message}", "", timer.Elapsed.TotalMilliseconds));
            }
        }

        private static JsonObject? Parse(string body)
        {
            try { return JsonNode.Parse(body) as JsonObject; }
            catch (JsonException) { return null; }
        }

        /// <summary>Fastly's own words. IDs are left out: errors are stored and shown.</summary>
        private static string ErrorReason(JsonObject? answer)
        {
            var reason = answer == null ? "unreadable answer" : $"{answer["msg"]}: {answer["detail"]}".TrimEnd(':', ' ');
            reason = Regex.Replace(reason, @"\b[A-Za-z0-9]{20,24}\b", "<id>");
            return reason.Length > 200 ? reason[..200] : reason;
        }
    }
}
