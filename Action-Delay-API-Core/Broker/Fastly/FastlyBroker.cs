using System.Diagnostics;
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
    }
}
