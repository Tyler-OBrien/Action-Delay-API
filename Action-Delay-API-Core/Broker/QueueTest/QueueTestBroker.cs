using System.Diagnostics;
using System.Net.Http.Json;
using System.Text.Json;
using Action_Delay_API_Core.Extensions;
using Action_Delay_API_Core.Models.Errors;
using FluentResults;

namespace Action_Delay_API_Core.Broker.QueueTest
{
    public class QueueTestBroker : IQueueTestBroker
    {
        private readonly HttpClient _httpClient;
        private readonly ILogger _logger;

        public QueueTestBroker(HttpClient httpClient, ILogger<QueueTestBroker> logger)
        {
            _httpClient = httpClient;
            _httpClient.Timeout = TimeSpan.FromSeconds(30);
            _logger = logger;
        }

        public Task<Result<SentQueueMessage>> SendMessage(string endpoint, string apiKey, string id, int attempt, CancellationToken token) =>
            Ask(HttpMethod.Post, $"{endpoint}/send?id={Uri.EscapeDataString(id)}&attempt={attempt}", apiKey, "Sending a queue message",
                async response => (await response.Content.ReadFromJsonAsync<SentQueueMessage>(token))!, token);

        public Task<Result<SentQueueMessage>> RequestPage(string endpoint, string apiKey, string id, int attempt, CancellationToken token)
        {
            var sentAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            var timer = Stopwatch.StartNew();
            return Ask(HttpMethod.Get, $"{endpoint}/?id={Uri.EscapeDataString(id)}&attempt={attempt}", apiKey, "Asking Fastly for a page",
                _ => Task.FromResult(new SentQueueMessage(sentAt, timer.Elapsed.TotalMilliseconds)), token);
        }

        private async Task<Result<SentQueueMessage>> Ask(HttpMethod method, string url, string apiKey, string what, Func<HttpResponseMessage, Task<SentQueueMessage>> read, CancellationToken token)
        {
            var timer = Stopwatch.StartNew();
            try
            {
                using var request = new HttpRequestMessage(method, url);
                request.Headers.Add("APIKEY", apiKey);
                using var response = await _httpClient.SendAsync(request, token);
                if (response.IsSuccessStatusCode)
                    return await read(response);

                var body = (await response.Content.ReadAsStringAsync(token)).Truncate(200);
                _logger.LogCritical("{what}: answered {status}: {body}", what, (int)response.StatusCode, body);
                return Result.Fail(new CustomAPIError($"{what}: status code: {response.StatusCode}: {body}", (int)response.StatusCode, $"HTTP {response.StatusCode}", "", timer.Elapsed.TotalMilliseconds));
            }
            catch (Exception ex) when (ex is HttpRequestException or OperationCanceledException or JsonException)
            {
                _logger.LogCritical(ex, "{what}: no usable answer", what);
                return Result.Fail(new CustomAPIError($"{what}: no usable answer: {ex.Message}", 0, $"API Error, reason: {ex.Message}", "", timer.Elapsed.TotalMilliseconds));
            }
        }
    }
}
