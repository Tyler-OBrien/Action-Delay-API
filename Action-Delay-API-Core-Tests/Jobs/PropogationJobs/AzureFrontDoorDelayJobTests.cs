using Action_Delay_API_Core.Broker.Azure;
using Action_Delay_API_Core.Broker.Google;
using Action_Delay_API_Core.Jobs.PropagationJobs.Azure;
using Action_Delay_API_Core.Models.Database.Postgres;
using Action_Delay_API_Core.Models.GoogleCloudAPI;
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
using System.Text.Json.Nodes;

namespace Action_Delay_API_Core_Tests.Jobs.PropogationJobs;

public class AzureFrontDoorDelayJobTests : IDisposable
{
    private readonly ActionDelayDatabaseContext _context = new(new DbContextOptionsBuilder<ActionDelayDatabaseContext>()
        .UseInMemoryDatabase($"AzureFrontDoorDb_{Guid.NewGuid()}").Options);
    private readonly IOptions<LocalConfig> _config = Options.Create(new LocalConfig
    {
        Locations = new List<Location> { new() { Name = "loc1" }, new() { Name = "loc2" } },
        AzureDelay = new AzureDelayConfig
        {
            TenantId = "tenant", ClientId = "client", ClientSecret = "secret", SubscriptionId = "sub", ResourceGroup = "group",
            FrontDoor = new AzureFrontDoorConfig
            {
                ProfileName = "profile", EndpointName = "endpoint", Hostname = "tests.example.net",
                Purge = new AzurePurgeDelayJobConfig { ServiceAccountJson = "{}", BucketName = "bucket", ObjectName = "file" },
                Firewall = new AzureFirewallDelayJobConfig { PolicyName = "policy" },
            },
        }
    });
    private readonly Mock<IQueue> _queue = new();
    private readonly Mock<IAzureAPIBroker> _broker = new();

    private void Answer(Func<NATSHttpRequest, SerializableHttpResponse> answer) =>
        _queue.Setup(q => q.HTTP(It.IsAny<NATSHttpRequest>(), It.IsAny<Location>(), It.IsAny<CancellationToken>(), It.IsAny<int>()))
            .ReturnsAsync((NATSHttpRequest request, Location _, CancellationToken _, int _) => Result.Ok(answer(request)));

    private static SerializableHttpResponse Response(HttpStatusCode status, string body = "", string cache = "TCP_REMOTE_HIT") =>
        new() { StatusCode = status, WasSuccess = (int)status < 400, Body = body, ResponseUTC = DateTime.UtcNow, Headers = new() { ["x-cache"] = cache } };

    private async Task<string?> StatusOf(string job) => (await _context.JobData.SingleAsync(j => j.InternalJobName == job)).CurrentRunStatus;

    private AzureFirewallDelayJob Firewall() =>
        new(_broker.Object, _config, Mock.Of<ILogger<AzureFirewallDelayJob>>(), _queue.Object, Mock.Of<IClickHouseService>(), _context, StaticLocationProvider.From(_config));

    private AzurePurgeDelayJob Purge(IGoogleComputeAPIBroker google) =>
        new(_broker.Object, google, _config, Mock.Of<ILogger<AzurePurgeDelayJob>>(), _queue.Object, Mock.Of<IClickHouseService>(), _context, StaticLocationProvider.From(_config)) { WarmRetryDelay = TimeSpan.Zero };

    [Fact]
    public async Task Purge_IsDeployedOnceTheEdgeServesTheReplacedFile()
    {
        string file = "old", edge = "old", asked = "";
        var google = new Mock<IGoogleComputeAPIBroker>();
        google.Setup(g => g.UploadTextObject("bucket", "file", It.IsAny<string>(), "{}", It.IsAny<CancellationToken>(), "public, max-age=0"))
            .Callback(new InvocationAction(call => file = (string)call.Arguments[2])).ReturnsAsync(Result.Ok(new GoogleCloudAPIResponse()));
        _broker.Setup(b => b.PurgeFrontDoor(It.IsAny<AzureDelayConfig>(), "/file", It.IsAny<CancellationToken>())).Callback(() => edge = file).ReturnsAsync(Result.Ok(5.0));
        Answer(request => { asked = request.URL; return Response(HttpStatusCode.OK, edge); });

        await Purge(google.Object).BaseRun();

        Assert.NotEqual("old", edge);
        Assert.Equal("https://tests.example.net/file", asked);
        Assert.Equal(Status.STATUS_DEPLOYED, await StatusOf("azurepurge"));
    }

    // Front Door answered PRIVATE_NOSTORE everywhere at first, and every purge looked done in two seconds.
    [Fact]
    public async Task Purge_FailsWhenNoLocationHadACachedCopy()
    {
        var google = new Mock<IGoogleComputeAPIBroker>();
        google.Setup(g => g.UploadTextObject(It.IsAny<string>(), It.IsAny<string>(), It.IsAny<string>(), It.IsAny<string>(), It.IsAny<CancellationToken>(), It.IsAny<string>())).ReturnsAsync(Result.Ok(new GoogleCloudAPIResponse()));
        Answer(_ => Response(HttpStatusCode.OK, "text", "PRIVATE_NOSTORE"));

        await Assert.ThrowsAnyAsync<Exception>(() => Purge(google.Object).BaseRun());

        _broker.Verify(b => b.PurgeFrontDoor(It.IsAny<AzureDelayConfig>(), It.IsAny<string>(), It.IsAny<CancellationToken>()), Times.Never);
        Assert.Equal(Status.STATUS_API_ERROR, await StatusOf("azurepurge"));
    }

    [Fact]
    public async Task Firewall_IsDeployedOnceTheNewValueGetsThrough()
    {
        JsonObject? rule = null;
        _broker.Setup(b => b.SetFirewallRule(It.IsAny<AzureDelayConfig>(), It.IsAny<JsonObject>(), It.IsAny<CancellationToken>()))
            .Callback<AzureDelayConfig, JsonObject, CancellationToken>((_, sent, _) => rule = sent).ReturnsAsync(Result.Ok(5.0));
        Answer(request => Response((string?)rule?["matchConditions"]![1]!["matchValue"]![0] is { } value && request.Headers["x-adp-probe"] == value ? HttpStatusCode.OK : HttpStatusCode.Forbidden));

        await Firewall().BaseRun();

        _broker.Verify(b => b.SetFirewallRule(It.IsAny<AzureDelayConfig>(), It.IsAny<JsonObject>(), It.IsAny<CancellationToken>()), Times.Once);
        Assert.Equal(Status.STATUS_DEPLOYED, await StatusOf("azurefirewall"));
    }

    // Azure works through changes one at a time, so two at once would measure the queue.
    [Fact]
    public void PurgeAndFirewall_DontRunAtTheSameTime()
    {
        var hour = new DateTime(2027, 1, 1, 12, 0, 0, DateTimeKind.Utc);

        Assert.Equal(hour.AddSeconds(46), Purge(Mock.Of<IGoogleComputeAPIBroker>()).NextRunAfter(hour));
        Assert.Equal(hour.AddMinutes(5).AddSeconds(46), Firewall().NextRunAfter(hour));
    }

    [Fact]
    public async Task Broker_AsksForThePurge_AndReplacesThePolicy()
    {
        var handler = new Azure();
        var broker = new AzureAPIBroker(new HttpClient(handler), Mock.Of<ILogger<AzureAPIBroker>>());

        Assert.True((await broker.PurgeFrontDoor(_config.Value.AzureDelay!, "/file", CancellationToken.None)).IsSuccess);
        Assert.True((await broker.SetFirewallRule(_config.Value.AzureDelay!, new JsonObject { ["name"] = "rule" }, CancellationToken.None)).IsSuccess);

        const string group = "https://management.azure.com/subscriptions/sub/resourceGroups/group/providers";
        Assert.Equal(($"POST {group}/Microsoft.Cdn/profiles/profile/afdEndpoints/endpoint/purge?api-version=2024-02-01", """{"contentPaths":["/file"],"domains":["tests.example.net"]}"""), handler.Requests[1]);
        Assert.Equal($"PUT {group}/Microsoft.Network/FrontDoorWebApplicationFirewallPolicies/policy?api-version=2024-02-01", handler.Requests[3].Url);
        Assert.Equal("rule", (string?)JsonNode.Parse(handler.Requests[3].Body)!["properties"]!["customRules"]!["rules"]![0]!["name"]);
    }

    private class Azure : HttpMessageHandler
    {
        public List<(string Url, string Body)> Requests { get; } = [];

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token)
        {
            Requests.Add(($"{request.Method} {request.RequestUri}", await request.Content!.ReadAsStringAsync(token)));
            return new HttpResponseMessage(HttpStatusCode.Accepted) { Content = new StringContent("""{"access_token":"token-1"}""") };
        }
    }

    public void Dispose() => _context.Dispose();
}
