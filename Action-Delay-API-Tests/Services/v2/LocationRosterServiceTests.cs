using System.Net;
using System.Text;
using Action_Delay_API.Models.API.Local;
using Action_Delay_API.Services.v2;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Moq;

namespace Action_Delay_API_Tests.Services.v2;

public class LocationRosterServiceTests
{
    private const string Url = "http://127.0.0.1:5199/internal/locations";

    private const string HealthyRoster = """
        {
          "GeneratedAtUtc": "2026-10-16T23:40:00Z",
          "Producer": "PDX",
          "Status": "Degraded",
          "Locations": [
            { "Name": "AKL", "Disabled": false, "Diagnostics": { "Health": "ok", "Policy": "dual", "SinceUtc": "2026-10-05T10:00:00Z",
              "IPv4": { "Up": true, "ConsecutiveFailures": 0 }, "IPv6": { "Up": true, "ConsecutiveFailures": 0 } } },
            { "Name": "HKG", "Disabled": false, "Diagnostics": { "Health": "degraded", "Policy": "dual",
              "IPv4": { "Up": true, "ConsecutiveFailures": 0 }, "IPv6": { "Up": false, "ConsecutiveFailures": 9, "LastError": "dial tcp [2001:db8::1]:443: timeout" } } },
            { "Name": "OTP", "Disabled": true, "Diagnostics": { "Health": "down", "Policy": "dual", "SinceUtc": "2026-10-13T21:04:00Z",
              "IPv4": { "Up": false, "ConsecutiveFailures": 4000, "LastError": "nats: no responders available for request" } } },
            { "Name": "NEW", "Disabled": false }
          ]
        }
        """;

    private sealed class ManualTime : TimeProvider
    {
        public DateTimeOffset Now { get; set; } = new(2026, 10, 16, 23, 40, 0, TimeSpan.Zero);
        public override DateTimeOffset GetUtcNow() => Now;
    }

    private sealed class StubHandler : HttpMessageHandler
    {
        public Func<HttpResponseMessage> Responder { get; set; }
        public int Calls { get; private set; }

        public StubHandler(Func<HttpResponseMessage> responder) => Responder = responder;

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Calls++;
            return Task.FromResult(Responder());
        }
    }

    private static HttpResponseMessage Json(string body) => new(HttpStatusCode.OK)
    {
        Content = new StringContent(body, Encoding.UTF8, "application/json")
    };

    private static HttpResponseMessage Unavailable() => new(HttpStatusCode.ServiceUnavailable);

    private static LocationRosterService Build(StubHandler handler, ManualTime time, string? url = Url)
    {
        var factory = new Mock<IHttpClientFactory>();
        factory.Setup(f => f.CreateClient(It.IsAny<string>())).Returns(() => new HttpClient(handler, disposeHandler: false));
        return new LocationRosterService(Options.Create(new APIConfig { LocationRosterURL = url }), factory.Object,
            NullLogger<LocationRosterService>.Instance, time);
    }

    [Fact]
    public async Task GetRoster_MapsVerdictsAndFamilies_CaseInsensitively()
    {
        var roster = await Build(new StubHandler(() => Json(HealthyRoster)), new ManualTime()).GetRoster(CancellationToken.None);

        Assert.NotNull(roster);
        Assert.Equal("ok", roster!["akl"].Health);
        Assert.True(roster["AKL"].IPv6Up);
        Assert.Equal(new DateTime(2026, 10, 5, 10, 0, 0, DateTimeKind.Utc), roster["AKL"].SinceUtc?.ToUniversalTime());
        Assert.Equal("degraded", roster["HKG"].Health);
        Assert.False(roster["HKG"].IPv6Up);
        Assert.Equal("down", roster["OTP"].Health);
        Assert.True(roster["OTP"].Disabled);
        Assert.Null(roster["OTP"].IPv6Up);
        Assert.Equal("PDX", roster["OTP"].Producer);
        // No diagnostics means no verdict to pass on.
        Assert.False(roster.ContainsKey("NEW"));
    }

    [Theory]
    [InlineData("Warming")]
    [InlineData("BrokenOpen")]
    public async Task GetRoster_NotMeasuring_ReturnsNull(string status)
    {
        var body = HealthyRoster.Replace("\"Status\": \"Degraded\"", $"\"Status\": \"{status}\"");

        var roster = await Build(new StubHandler(() => Json(body)), new ManualTime()).GetRoster(CancellationToken.None);

        Assert.Null(roster);
    }

    [Fact]
    public async Task GetRoster_CachesBetweenCalls()
    {
        var handler = new StubHandler(() => Json(HealthyRoster));
        var time = new ManualTime();
        var service = Build(handler, time);

        await service.GetRoster(CancellationToken.None);
        time.Now += TimeSpan.FromSeconds(10);
        await service.GetRoster(CancellationToken.None);
        Assert.Equal(1, handler.Calls);

        time.Now += TimeSpan.FromSeconds(30);
        await service.GetRoster(CancellationToken.None);
        Assert.Equal(2, handler.Calls);
    }

    [Fact]
    public async Task GetRoster_Unreachable_ServesLastGoodUntilItIsTooOld()
    {
        var handler = new StubHandler(() => Json(HealthyRoster));
        var time = new ManualTime();
        var service = Build(handler, time);
        await service.GetRoster(CancellationToken.None);

        handler.Responder = Unavailable;
        time.Now += TimeSpan.FromMinutes(2);
        Assert.NotNull(await service.GetRoster(CancellationToken.None));

        time.Now += TimeSpan.FromMinutes(4);
        Assert.Null(await service.GetRoster(CancellationToken.None));
    }

    [Fact]
    public async Task GetRoster_Disabled_NeverCallsOut()
    {
        var handler = new StubHandler(() => Json(HealthyRoster));

        var roster = await Build(handler, new ManualTime(), url: "").GetRoster(CancellationToken.None);

        Assert.Null(roster);
        Assert.Equal(0, handler.Calls);
    }

    [Fact]
    public async Task GetRoster_DoesNotLeakProbeErrors()
    {
        var roster = await Build(new StubHandler(() => Json(HealthyRoster)), new ManualTime()).GetRoster(CancellationToken.None);

        var serialized = System.Text.Json.JsonSerializer.Serialize(roster);
        Assert.DoesNotContain("2001:db8", serialized);
        Assert.DoesNotContain("no responders", serialized);
    }
}
