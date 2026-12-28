using Action_Delay_API_Core.Models.Database.Postgres;
using Action_Delay_API_Core.Models.Local;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Action_Delay_API_Core.Services
{
    /// <summary>The text a purge test looks for. Every CDN fetches it from our REST API, from whichever server is nearest.</summary>
    public interface IPurgeText
    {
        /// <summary>Writes a new text for this job and returns it once every server answers with it.</summary>
        Task<string> Replace(string jobName, CancellationToken token);
    }

    public class PurgeText : IPurgeText
    {
        private readonly HttpClient _httpClient;
        private readonly ActionDelayDatabaseContext _dbContext;
        private readonly LocalConfig _config;
        private readonly ILogger _logger;

        public PurgeText(HttpClient httpClient, ActionDelayDatabaseContext dbContext, IOptions<LocalConfig> config, ILogger<PurgeText> logger)
        {
            _httpClient = httpClient;
            _httpClient.Timeout = TimeSpan.FromSeconds(3);
            _dbContext = dbContext;
            _config = config.Value;
            _logger = logger;
        }

        public TimeSpan CopyTimeout { get; set; } = TimeSpan.FromSeconds(10);
        private static readonly TimeSpan AskAgainAfter = TimeSpan.FromMilliseconds(100);

        public async Task<string> Replace(string jobName, CancellationToken token)
        {
            var text = $"Date: {DateTime.UtcNow:R} GUID: {Guid.NewGuid():D} By Action-Delay-API {Program.VERSION} {_config.Location}";
            var row = await _dbContext.GenericJobData.FirstOrDefaultAsync(data => data.JobName == jobName, token);
            if (row == null) _dbContext.GenericJobData.Add(row = new GenericJobData { JobName = jobName });
            row.LastUpdated = DateTime.UtcNow;
            row.Value = text;
            row.Metadata = "Updated";
            await _dbContext.SaveChangesAsync(token);

            // The other servers read copies of the database. One that is behind would hand a CDN the old text right
            // after the purge, which would then stay cached.
            if (_config.PurgeText is { } api)
                await Task.WhenAll(api.Copies.Select(server => WaitForCopy(api.Url, server, jobName, text, token)));
            return text;
        }

        private async Task WaitForCopy(string url, string server, string jobName, string text, CancellationToken token)
        {
            var giveUpAt = DateTime.UtcNow + CopyTimeout;
            var isBehind = false;
            while (true)
            {
                try
                {
                    using var response = await _httpClient.GetAsync($"{url}/{jobName}?force-{server}", token);
                    if (response.IsSuccessStatusCode)
                    {
                        // Out of rotation: the load balancer answers from another server, and sends the CDNs there too.
                        if (response.Headers.TryGetValues("X-Location-Header", out var answeredBy) && answeredBy.First() != server)
                        {
                            _logger.LogInformation("{job}: {server} is out of rotation, not waiting for it", jobName, server);
                            return;
                        }
                        if (await response.Content.ReadAsStringAsync(token) == text) return;
                        isBehind = true;
                    }
                }
                catch (Exception ex) when (ex is HttpRequestException or OperationCanceledException && token.IsCancellationRequested == false)
                {
                    _logger.LogInformation("{job}: no answer from {server}: {reason}", jobName, server, ex.Message);
                }

                if (DateTime.UtcNow > giveUpAt)
                {
                    if (isBehind) throw new TimeoutException($"{server} still answers with the old text after {CopyTimeout.TotalSeconds} seconds, so nothing was purged");
                    _logger.LogWarning("{job}: {server} doesn't answer, purging without it", jobName, server);
                    return;
                }
                await Task.Delay(AskAgainAfter, token);
            }
        }
    }
}
