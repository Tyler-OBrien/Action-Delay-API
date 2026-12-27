using System.Diagnostics;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Action_Delay_API_Core.Models.Errors;
using Action_Delay_API_Core.Models.Local;
using FluentResults;

namespace Action_Delay_API_Core.Broker.Azure
{
    public class AzureAPIBroker : IAzureAPIBroker
    {
        private readonly HttpClient _httpClient;
        private readonly ILogger _logger;

        public AzureAPIBroker(HttpClient httpClient, ILogger<AzureAPIBroker> logger)
        {
            _httpClient = httpClient;
            _httpClient.Timeout = TimeSpan.FromSeconds(30);
            _logger = logger;
        }

        public Task<Result<double>> SetTxtRecord(AzureDelayConfig config, string value, CancellationToken token) =>
            Change(config, HttpMethod.Put, $"Microsoft.Network/dnsZones/{config.DNS!.ZoneName}/TXT/{config.DNS.RecordName}?api-version=2018-05-01", new JsonObject
            {
                ["properties"] = new JsonObject { ["TTL"] = 1, ["TXTRecords"] = new JsonArray(new JsonObject { ["value"] = new JsonArray(value) }) }
            }, "Updating the Azure DNS record", token);

        public Task<Result<double>> PurgeFrontDoor(AzureDelayConfig config, string path, CancellationToken token) =>
            Change(config, HttpMethod.Post, $"Microsoft.Cdn/profiles/{config.FrontDoor!.ProfileName}/afdEndpoints/{config.FrontDoor.EndpointName}/purge?api-version=2024-02-01", new JsonObject
            {
                ["contentPaths"] = new JsonArray(path), ["domains"] = new JsonArray(config.FrontDoor.Hostname)
            }, "Purging Azure Front Door", token);

        // The API can only replace the whole policy.
        public Task<Result<double>> SetFirewallRule(AzureDelayConfig config, JsonObject rule, CancellationToken token) =>
            Change(config, HttpMethod.Put, $"Microsoft.Network/FrontDoorWebApplicationFirewallPolicies/{config.FrontDoor!.Firewall!.PolicyName}?api-version=2024-02-01", new JsonObject
            {
                ["location"] = "Global", ["sku"] = new JsonObject { ["name"] = "Standard_AzureFrontDoor" },
                ["properties"] = new JsonObject
                {
                    ["policySettings"] = new JsonObject { ["enabledState"] = "Enabled", ["mode"] = "Prevention" },
                    ["customRules"] = new JsonObject { ["rules"] = new JsonArray(rule) },
                },
            }, "Updating the Azure firewall rule", token);

        /// <summary>Signs in and sends one change. <paramref name="resource"/> starts at the provider, inside the config's resource group.</summary>
        private async Task<Result<double>> Change(AzureDelayConfig config, HttpMethod method, string resource, JsonObject body, string what, CancellationToken token)
        {
            // A token lasts an hour, but a run is minutes apart and this is one small request: not worth keeping.
            var signIn = await Send(new HttpRequestMessage(HttpMethod.Post, $"https://login.microsoftonline.com/{config.TenantId}/oauth2/v2.0/token")
            {
                Content = new FormUrlEncodedContent(new Dictionary<string, string>
                {
                    ["grant_type"] = "client_credentials", ["client_id"] = config.ClientId, ["client_secret"] = config.ClientSecret,
                    ["scope"] = "https://management.azure.com/.default",
                })
            }, "Signing in to Azure", token);
            if (signIn.IsFailed) return Result.Fail(signIn.Errors);

            var change = await Send(new HttpRequestMessage(method,
                $"https://management.azure.com/subscriptions/{config.SubscriptionId}/resourceGroups/{config.ResourceGroup}/providers/{resource}")
            {
                Headers = { Authorization = new AuthenticationHeaderValue("Bearer", (string?)JsonNode.Parse(signIn.Value.Body)?["access_token"]) },
                Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json"),
            }, what, token);
            return change.IsFailed ? Result.Fail(change.Errors) : change.Value.Ms;
        }

        private async Task<Result<(string Body, double Ms)>> Send(HttpRequestMessage request, string what, CancellationToken token)
        {
            var span = SentrySdk.GetSpan()?.StartChild("http", what);
            var timer = Stopwatch.StartNew();
            try
            {
                using var _ = request;
                using var response = await _httpClient.SendAsync(request, token);
                var elapsed = timer.Elapsed.TotalMilliseconds;
                var body = await response.Content.ReadAsStringAsync(token);
                if (response.IsSuccessStatusCode)
                {
                    span?.Finish();
                    return (body, elapsed);
                }

                span?.Finish(SpanStatus.InternalError);
                var reason = ErrorReason(body);
                _logger.LogCritical("{what}: Azure answered {status}: {reason}", what, (int)response.StatusCode, reason);
                return Result.Fail(new CustomAPIError($"{what}: {reason}, status code: {response.StatusCode}", (int)response.StatusCode, $"Error: {reason}", "", elapsed));
            }
            catch (Exception ex) when (ex is HttpRequestException or OperationCanceledException)
            {
                span?.Finish(SpanStatus.InternalError);
                _logger.LogCritical(ex, "{what}: no answer from Azure", what);
                return Result.Fail(new CustomAPIError($"{what}: no answer from Azure: {ex.Message}", 0, $"API Error, reason: {ex.Message}", "", timer.Elapsed.TotalMilliseconds));
            }
        }

        /// <summary>The error's code and message. The API nests them in <c>error</c>, Azure DNS doesn't, and the sign-in has its own names. IDs are left out: errors are stored and shown.</summary>
        private static string ErrorReason(string body)
        {
            string? code = null, message = null;
            try
            {
                var json = JsonNode.Parse(body);
                var error = json?["error"] as JsonObject ?? json;
                code = (string?)error?["code"] ?? (string?)json?["error"];
                message = (string?)error?["message"] ?? (string?)json?["error_description"];
            }
            catch (Exception ex) when (ex is JsonException or InvalidOperationException) { }

            var reason = code == null && message == null ? "unreadable answer" : $"{code}: {message}";
            reason = Regex.Replace(reason, "[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}", "<id>");
            return reason.Length > 200 ? reason[..200] : reason;
        }
    }
}
