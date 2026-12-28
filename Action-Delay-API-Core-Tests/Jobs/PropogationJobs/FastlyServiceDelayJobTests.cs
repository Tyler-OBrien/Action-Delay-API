using Action_Delay_API_Core.Broker.Fastly;
using Action_Delay_API_Core.Jobs.PropagationJobs.Fastly;
using Action_Delay_API_Core.Models.Database.Postgres;
using Action_Delay_API_Core.Models.Errors;
using Action_Delay_API_Core.Models.Jobs;
using Action_Delay_API_Core.Models.Local;
using Action_Delay_API_Core.Models.NATS.Requests;
using Action_Delay_API_Core.Models.NATS.Responses;
using Action_Delay_API_Core.Models.Services;
using FluentResults;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Moq;
using System.Net;
using System.Text.RegularExpressions;

namespace Action_Delay_API_Core_Tests.Jobs.PropogationJobs;

/// <summary>The two jobs that change a Fastly service, against a fake API whose changes reach the fake edge at once.</summary>
public class FastlyServiceDelayJobTests : IDisposable
{
    private const string Service = "aaaaaaaaaaaaaaaaaaaaaa";

    private readonly ActionDelayDatabaseContext _context;
    private readonly IOptions<LocalConfig> _config;
    private readonly Mock<IQueue> _queue = new();
    private readonly FakeFastly _api = new();

    public FastlyServiceDelayJobTests()
    {
        _context = new ActionDelayDatabaseContext(new DbContextOptionsBuilder<ActionDelayDatabaseContext>()
            .UseInMemoryDatabase($"FastlyServiceDb_{Guid.NewGuid()}").Options);
        _config = Options.Create(new LocalConfig
        {
            Locations = new List<Location> { new() { Name = "loc1" }, new() { Name = "loc2" } },
            FastlyDelay = new FastlyDelayConfig
            {
                Token = "test-token",
                Config = new FastlyServiceDelayJobConfig { ServiceId = Service, Hostname = "config.example.com" },
                Dictionary = new FastlyServiceDelayJobConfig { ServiceId = Service, Hostname = "dictionary.example.com", DictionaryId = "dict" },
            },
        });
        _queue.Setup(q => q.HTTP(It.IsAny<NATSHttpRequest>(), It.IsAny<Location>(), It.IsAny<CancellationToken>(), It.IsAny<int>()))
            .ReturnsAsync(() => Result.Ok(new SerializableHttpResponse
            {
                WasSuccess = true, StatusCode = HttpStatusCode.OK, Body = _api.Value, ResponseUTC = DateTime.UtcNow, ResponseTimeMs = 10,
                Headers = new Dictionary<string, string> { ["location"] = _api.Location },
            }));
    }

    private FastlyBroker Broker => new(new HttpClient(_api), Mock.Of<ILogger<FastlyBroker>>());

    private FastlyConfigDelayJob ConfigJob() => new(Broker, _config, Mock.Of<ILogger<FastlyConfigDelayJob>>(), _queue.Object,
        Mock.Of<IClickHouseService>(), _context, StaticLocationProvider.From(_config));

    private FastlyDictionaryDelayJob DictionaryJob() => new(Broker, _config, Mock.Of<ILogger<FastlyDictionaryDelayJob>>(), _queue.Object,
        Mock.Of<IClickHouseService>(), _context, StaticLocationProvider.From(_config));

    private async Task<string?> StatusOf(string job) => (await _context.JobData.SingleAsync(j => j.InternalJobName == job)).CurrentRunStatus;

    [Fact]
    public async Task Config_CopiesTheActiveVersion_ChangesTheCopyAndActivatesIt()
    {
        await ConfigJob().BaseRun();

        Assert.Equal(new[]
        {
            $"GET /service/{Service}/version/active", $"PUT /service/{Service}/version/7/clone",
            $"PUT /service/{Service}/version/8/snippet/target", $"PUT /service/{Service}/version/8/activate",
        }, _api.Calls);
        Assert.StartsWith("https://example.com/", _api.Location);
        Assert.Equal(Status.STATUS_DEPLOYED, await StatusOf("fastlyconfig"));
    }

    [Fact]
    public async Task Config_NoMoreVersionsAllowed_IsAnApiErrorWithoutIds()
    {
        _api.Refuse = "/clone";

        await Assert.ThrowsAsync<CustomAPIError>(() => ConfigJob().BaseRun());

        Assert.Equal(2, _api.Calls.Count);
        Assert.Equal(Status.STATUS_API_ERROR, await StatusOf("fastlyconfig"));
        var error = (await Broker.DeploySnippet("t", Service, "target", "", CancellationToken.None)).Errors[0].Message;
        Assert.Contains("Too many versions", error);
        Assert.DoesNotContain(Service, error);
    }

    [Fact]
    public async Task Dictionary_ChangesTheValueWithOneCall()
    {
        await DictionaryJob().BaseRun();

        Assert.Equal(new[] { $"PUT /service/{Service}/dictionary/dict/item/value" }, _api.Calls);
        Assert.Equal(Status.STATUS_DEPLOYED, await StatusOf("fastlydictionary"));
    }

    [Fact]
    public void WithoutSettings_BothAreOff()
    {
        _config.Value.FastlyDelay = null;
        Assert.False(ConfigJob().Enabled);
        Assert.False(DictionaryJob().Enabled);
    }

    public void Dispose() => _context.Dispose();

    private sealed class FakeFastly : HttpMessageHandler
    {
        public List<string> Calls { get; } = new();
        public string? Refuse { get; set; }
        public string Location { get; private set; } = "https://example.com/before";
        public string Value { get; private set; } = "before";
        private string _draft = "";

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token)
        {
            var path = request.RequestUri!.AbsolutePath;
            Calls.Add($"{request.Method} {path}");
            Assert.NotEmpty(request.Headers.GetValues("Fastly-Key"));
            if (Refuse != null && path.EndsWith(Refuse))
                return new HttpResponseMessage(HttpStatusCode.BadRequest) { Content = new StringContent($"{{\"msg\":\"Too many versions\",\"detail\":\"service {Service}\"}}") };

            var body = request.Content == null ? "" : WebUtility.UrlDecode(await request.Content.ReadAsStringAsync(token));
            if (path.EndsWith("/snippet/target")) _draft = Regex.Match(body, "\"(.+)\"").Groups[1].Value;
            if (path.EndsWith("/activate")) Location = _draft;
            if (path.Contains("/dictionary/")) Value = body["item_value=".Length..];
            return new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent($"{{\"number\":{(path.EndsWith("/active") ? 7 : 8)}}}") };
        }
    }
}
