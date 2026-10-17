using System.Text.Json;
using System.Text.Json.Serialization;
using Action_Delay_API.Models.API.Local;
using Action_Delay_API.Models.API.Responses.DTOs;
using Action_Delay_API.Models.Services.v2;
using Microsoft.Extensions.Options;

namespace Action_Delay_API.Services.v2;

/// <summary>
/// Reads the roster health check service on this machine (Action-Delay-API-HealthChecks-v2), the same
/// verdicts Core and the status page use. Cached briefly so /v2/locations doesn't hit it per request.
/// </summary>
public class LocationRosterService : ILocationRosterService
{
    public const string HttpClientName = "LocationRoster";

    private static readonly TimeSpan CacheFor = TimeSpan.FromSeconds(30);

    /// <summary>How long a last-good roster keeps being served while the service can't be reached.</summary>
    private static readonly TimeSpan ServeStaleFor = TimeSpan.FromMinutes(5);

    private static readonly JsonSerializerOptions SerializerOptions = new()
    {
        PropertyNameCaseInsensitive = true
    };

    private readonly IHttpClientFactory _httpClientFactory;
    private readonly ILogger<LocationRosterService> _logger;
    private readonly TimeProvider _timeProvider;
    private readonly string? _url;
    private readonly SemaphoreSlim _refreshLock = new(1, 1);

    private IReadOnlyDictionary<string, LocationRosterResponse>? _cached;
    private DateTimeOffset _cachedAt = DateTimeOffset.MinValue;
    private DateTimeOffset _lastGoodAt = DateTimeOffset.MinValue;

    public LocationRosterService(IOptions<APIConfig> config, IHttpClientFactory httpClientFactory,
        ILogger<LocationRosterService> logger, TimeProvider timeProvider)
    {
        _httpClientFactory = httpClientFactory;
        _logger = logger;
        _timeProvider = timeProvider;
        _url = string.IsNullOrWhiteSpace(config.Value?.LocationRosterURL) ? null : config.Value.LocationRosterURL;
    }

    public async Task<IReadOnlyDictionary<string, LocationRosterResponse>?> GetRoster(CancellationToken token)
    {
        if (_url == null)
            return null;

        if (_timeProvider.GetUtcNow() - _cachedAt < CacheFor)
            return _cached;

        await _refreshLock.WaitAsync(token);
        try
        {
            var now = _timeProvider.GetUtcNow();
            if (now - _cachedAt < CacheFor)
                return _cached;

            var fetched = await Fetch(token);
            if (fetched.Ok)
            {
                _cached = fetched.Roster;
                _lastGoodAt = now;
            }
            else if (now - _lastGoodAt > ServeStaleFor)
            {
                _cached = null;
            }

            _cachedAt = now;
            return _cached;
        }
        finally
        {
            _refreshLock.Release();
        }
    }

    /// <summary>
    /// Ok=false means the roster couldn't be read, so a cached copy may stand in. Ok=true with a null roster
    /// means it answered but isn't measuring (Warming/BrokenOpen), which is a real answer and replaces the cache.
    /// </summary>
    private async Task<(bool Ok, IReadOnlyDictionary<string, LocationRosterResponse>? Roster)> Fetch(CancellationToken token)
    {
        try
        {
            var client = _httpClientFactory.CreateClient(HttpClientName);
            using var response = await client.GetAsync(_url, token);
            if (!response.IsSuccessStatusCode)
            {
                _logger.LogWarning("Location roster at {Url} returned {StatusCode}", _url, (int)response.StatusCode);
                return (false, null);
            }

            var payload = await response.Content.ReadFromJsonAsync<RosterPayload>(SerializerOptions, token);
            if (payload?.Locations == null)
                return (false, null);

            // Both serve the configured roster verbatim rather than measurements, so they say nothing about health.
            if (payload.Status is "Warming" or "BrokenOpen")
                return (true, null);

            var roster = new Dictionary<string, LocationRosterResponse>(StringComparer.OrdinalIgnoreCase);
            foreach (var location in payload.Locations)
            {
                if (string.IsNullOrWhiteSpace(location.Name) || location.Diagnostics?.Health == null)
                    continue;
                roster[location.Name] = new LocationRosterResponse
                {
                    Health = location.Diagnostics.Health,
                    Disabled = location.Disabled,
                    SinceUtc = location.Diagnostics.SinceUtc,
                    IPv4Up = location.Diagnostics.IPv4?.Up,
                    IPv6Up = location.Diagnostics.IPv6?.Up,
                    Producer = payload.Producer
                };
            }

            return (true, roster);
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or JsonException)
        {
            if (token.IsCancellationRequested)
                throw;
            _logger.LogWarning(ex, "Could not read the location roster at {Url}", _url);
            return (false, null);
        }
    }

    private class RosterPayload
    {
        public string? Status { get; set; }
        public string? Producer { get; set; }
        public List<RosterLocation>? Locations { get; set; }
    }

    private class RosterLocation
    {
        public string? Name { get; set; }
        public bool Disabled { get; set; }
        public RosterDiagnostics? Diagnostics { get; set; }
    }

    private class RosterDiagnostics
    {
        public string? Health { get; set; }
        public DateTime? SinceUtc { get; set; }
        public RosterFamily? IPv4 { get; set; }
        public RosterFamily? IPv6 { get; set; }
    }

    private class RosterFamily
    {
        public bool Up { get; set; }
    }
}
