using System.Diagnostics;
using System.Net.Http.Headers;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Action_Delay_API_Core.Models.Errors;
using Action_Delay_API_Core.Models.Local;
using FluentResults;

namespace Action_Delay_API_Core.Broker.Vultr
{
    public class VultrAPIBroker : IVultrAPIBroker
    {
        private readonly HttpClient _httpClient;
        private readonly ILogger _logger;

        public VultrAPIBroker(HttpClient httpClient, ILogger<VultrAPIBroker> logger)
        {
            _httpClient = httpClient;
            _httpClient.Timeout = TimeSpan.FromSeconds(30);
            _logger = logger;
        }

        /// <summary>IPv4 only: a Vultr key works from listed addresses, and a server's IPv6 address is easily left off that list.</summary>
        public static SocketsHttpHandler IPv4Handler() => new()
        {
            ConnectCallback = async (context, token) =>
            {
                var socket = new Socket(AddressFamily.InterNetwork, SocketType.Stream, ProtocolType.Tcp) { NoDelay = true };
                try
                {
                    await socket.ConnectAsync(context.DnsEndPoint, token);
                    return new NetworkStream(socket, ownsSocket: true);
                }
                catch
                {
                    socket.Dispose();
                    throw;
                }
            }
        };

        public async Task<Result<double>> SetTxtRecord(VultrDelayConfig config, string value, CancellationToken token)
        {
            const string what = "Updating the Vultr DNS record";
            var dns = config.DNS!;
            var span = SentrySdk.GetSpan()?.StartChild("http", what);
            var timer = Stopwatch.StartNew();
            try
            {
                using var request = new HttpRequestMessage(HttpMethod.Patch, $"https://api.vultr.com/v2/domains/{dns.ZoneName}/records/{dns.RecordId}")
                {
                    Headers = { Authorization = new AuthenticationHeaderValue("Bearer", config.ApiKey) },
                    // Vultr wants the quotes of a TXT record too
                    Content = new StringContent(new JsonObject { ["data"] = $"\"{value}\"" }.ToJsonString(), Encoding.UTF8, "application/json"),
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
                _logger.LogCritical("{what}: Vultr answered {status}: {reason}", what, (int)response.StatusCode, reason);
                return Result.Fail(new CustomAPIError($"{what}: {reason}, status code: {response.StatusCode}", (int)response.StatusCode, $"Error: {reason}", "", elapsed));
            }
            catch (Exception ex) when (ex is HttpRequestException or OperationCanceledException)
            {
                span?.Finish(SpanStatus.InternalError);
                _logger.LogCritical(ex, "{what}: no answer from Vultr", what);
                return Result.Fail(new CustomAPIError($"{what}: no answer from Vultr: {ex.Message}", 0, $"API Error, reason: {ex.Message}", "", timer.Elapsed.TotalMilliseconds));
            }
        }

        /// <summary>The error's message. The server's address and IDs are left out: errors are stored and shown.</summary>
        private static string ErrorReason(string body)
        {
            string? reason = null;
            try { reason = (string?)JsonNode.Parse(body)?["error"]; }
            catch (Exception ex) when (ex is JsonException or InvalidOperationException or FormatException) { }

            reason = Regex.Replace(reason ?? "unreadable answer", @"(?i)\b(\d{1,3}(\.\d{1,3}){3}|[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|[0-9a-f]{0,4}(:[0-9a-f]{0,4}){2,})", "<hidden>");
            return reason.Length > 200 ? reason[..200] : reason;
        }
    }
}
