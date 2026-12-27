using Action_Delay_API_Core.Broker.Google;
using Action_Delay_API_Core.Broker.Vercel;
using Action_Delay_API_Core.Jobs.PropagationJobs.Vercel;
using Action_Delay_API_Core.Models.Database.Postgres;
using Action_Delay_API_Core.Models.Errors;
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

public class VercelDelayJobTests : IDisposable
{
    private readonly ActionDelayDatabaseContext _context = new(new DbContextOptionsBuilder<ActionDelayDatabaseContext>()
        .UseInMemoryDatabase($"VercelDb_{Guid.NewGuid()}").Options);
    private readonly IOptions<LocalConfig> _config = Options.Create(new LocalConfig
    {
        Locations = new List<Location> { new() { Name = "loc1" }, new() { Name = "loc2" } },
        VercelDelay = new VercelDelayConfig
        {
            Token = "token", TeamId = "team_abc", ProjectId = "prj_abc", Hostname = "tests.example.com",
            Purge = new VercelPurgeDelayJobConfig { ServiceAccountJson = "{}", BucketName = "bucket", ObjectName = "file" },
            Firewall = new VercelRuleDelayJobConfig { RuleId = "rule_block" },
            Redirect = new VercelRuleDelayJobConfig { RuleId = "rule_redirect" },
            DNS = new VercelDNSDelayJobConfig { Token = "dns-token", ZoneName = "example.xyz", RecordName = "probe", NameServer = "ns1.example.net" },
        }
    });
    private readonly Mock<IQueue> _queue = new();
    private readonly Mock<IVercelAPIBroker> _broker = new();
    private readonly List<NATSHttpRequest> _asked = [];
    private JsonObject? _rule;

    public VercelDelayJobTests()
    {
        _broker.Setup(b => b.UpdateFirewallRule(It.IsAny<VercelDelayConfig>(), It.IsAny<string>(), It.IsAny<JsonObject>(), It.IsAny<CancellationToken>()))
            .Callback<VercelDelayConfig, string, JsonObject, CancellationToken>((_, _, rule, _) => _rule = rule).ReturnsAsync(Result.Ok(5.0));
    }

    private void Answer(Func<NATSHttpRequest, SerializableHttpResponse> answer) =>
        _queue.Setup(q => q.HTTP(It.IsAny<NATSHttpRequest>(), It.IsAny<Location>(), It.IsAny<CancellationToken>(), It.IsAny<int>()))
            .ReturnsAsync((NATSHttpRequest request, Location _, CancellationToken _, int _) =>
            {
                lock (_asked) _asked.Add(request);
                return Result.Ok(answer(request));
            });

    private static SerializableHttpResponse Response(HttpStatusCode status, string body = "", params (string, string)[] headers) =>
        new() { StatusCode = status, WasSuccess = (int)status < 400, Body = body, ResponseUTC = DateTime.UtcNow, Headers = headers.ToDictionary(h => h.Item1, h => h.Item2) };

    private async Task<string?> StatusOf(string job) => (await _context.JobData.SingleAsync(j => j.InternalJobName == job)).CurrentRunStatus;

    [Fact]
    public async Task Purge_IsDeployedOnceTheEdgeServesTheReplacedFile()
    {
        string file = "old", edge = "old";
        var google = new Mock<IGoogleComputeAPIBroker>();
        google.Setup(g => g.UploadTextObject("bucket", "file", It.IsAny<string>(), "{}", It.IsAny<CancellationToken>(), "no-store"))
            .Callback(new InvocationAction(call => file = (string)call.Arguments[2])).ReturnsAsync(Result.Ok(new GoogleCloudAPIResponse()));
        _broker.Setup(b => b.PurgeTag(It.IsAny<VercelDelayConfig>(), "purge-probe", It.IsAny<CancellationToken>())).Callback(() => edge = file).ReturnsAsync(Result.Ok(5.0));
        Answer(_ => Response(HttpStatusCode.OK, edge, ("x-vercel-cache", "HIT")));

        await new VercelPurgeDelayJob(_broker.Object, google.Object, _config, Mock.Of<ILogger<VercelPurgeDelayJob>>(), _queue.Object, Mock.Of<IClickHouseService>(), _context, StaticLocationProvider.From(_config)) { WarmRetryDelay = TimeSpan.Zero }.BaseRun();

        Assert.NotEqual("old", edge);
        Assert.All(_asked, request => Assert.Equal("https://tests.example.com/purge", request.URL));
        Assert.Equal(Status.STATUS_DEPLOYED, await StatusOf("vercelpurge"));
    }

    [Fact]
    public async Task Firewall_IsDeployedOnceTheNewValueGetsThrough()
    {
        string? Allowed() => (string?)_rule?["conditionGroup"]![0]!["conditions"]![1]!["value"];
        Answer(request => Response(Allowed() is { } value && request.Headers["x-adp-probe"] == value ? HttpStatusCode.OK : HttpStatusCode.Forbidden, "", ("x-vercel-mitigated", "deny")));

        await new VercelFirewallDelayJob(_broker.Object, _config, Mock.Of<ILogger<VercelFirewallDelayJob>>(), _queue.Object, Mock.Of<IClickHouseService>(), _context, StaticLocationProvider.From(_config)).BaseRun();

        _broker.Verify(b => b.UpdateFirewallRule(It.IsAny<VercelDelayConfig>(), "rule_block", It.IsAny<JsonObject>(), It.IsAny<CancellationToken>()), Times.Once);
        Assert.Equal(Status.STATUS_DEPLOYED, await StatusOf("vercelfirewall"));
    }

    // Vercel answers 403 by itself when it finds an address suspicious, for 10 minutes.
    [Fact]
    public async Task ChallengedByVercelItself_FailsTheLocation()
    {
        Answer(_ => Response(HttpStatusCode.Forbidden, "Forbidden", ("x-vercel-mitigated", "challenge")));
        var job = new VercelFirewallDelayJob(_broker.Object, _config, Mock.Of<ILogger<VercelFirewallDelayJob>>(), _queue.Object, Mock.Of<IClickHouseService>(), _context, StaticLocationProvider.From(_config));

        Assert.True((await job.RunLocation(new Location { Name = "loc1" }, CancellationToken.None)).Errored);
    }

    [Fact]
    public async Task Redirect_IsDeployedOnceTheLocationHeaderChanges()
    {
        Answer(_ => Response(HttpStatusCode.TemporaryRedirect, "", ("location", (string?)_rule?["action"]!["mitigate"]!["redirect"]!["location"] ?? "https://old.example.com")));

        await new VercelRedirectDelayJob(_broker.Object, _config, Mock.Of<ILogger<VercelRedirectDelayJob>>(), _queue.Object, Mock.Of<IClickHouseService>(), _context, StaticLocationProvider.From(_config)).BaseRun();

        _broker.Verify(b => b.UpdateFirewallRule(It.IsAny<VercelDelayConfig>(), "rule_redirect", It.IsAny<JsonObject>(), It.IsAny<CancellationToken>()), Times.Once);
        Assert.Equal(Status.STATUS_DEPLOYED, await StatusOf("vercelredirect"));
    }

    [Fact]
    public async Task SetTxtRecord_LooksUpTheRecordsCurrentIdFirst()
    {
        var handler = new Vercel(HttpStatusCode.OK, """{"records":[{"id":"rec_a","name":"","type":"TXT"},{"id":"rec_b","name":"probe","type":"CAA"},{"id":"rec_c","name":"probe","type":"TXT"}]}""");

        Assert.True((await new VercelAPIBroker(new HttpClient(handler), Mock.Of<ILogger<VercelAPIBroker>>()).SetTxtRecord(_config.Value.VercelDelay!, "new text", CancellationToken.None)).IsSuccess);

        Assert.Equal("https://api.vercel.com/v1/domains/records/rec_c?&teamId=team_abc", handler.Url);
        Assert.Equal(("Bearer dns-token", """{"value":"new text"}"""), (handler.Authorization, handler.Body));
    }

    [Fact]
    public async Task Broker_SaysWhyItFailed_WithoutIds()
    {
        var handler = new Vercel(HttpStatusCode.Forbidden, """{"error":{"code":"forbidden","message":"No access to prj_abc in team_abc."}}""");

        var result = await new VercelAPIBroker(new HttpClient(handler), Mock.Of<ILogger<VercelAPIBroker>>()).PurgeTag(_config.Value.VercelDelay!, "purge-probe", CancellationToken.None);

        Assert.Equal("https://api.vercel.com/v1/edge-cache/dangerously-delete-by-tags?projectIdOrName=prj_abc&teamId=team_abc", handler.Url);
        Assert.Equal("Error: forbidden: No access to <id> in <id>.", Assert.IsType<CustomAPIError>(result.Errors.Single()).SimpleErrorMessage);
    }

    private class Vercel(HttpStatusCode status, string body) : HttpMessageHandler
    {
        public string? Url { get; private set; }
        public string? Authorization { get; private set; }
        public string? Body { get; private set; }

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token)
        {
            (Url, Authorization) = (request.RequestUri!.ToString(), request.Headers.Authorization?.ToString());
            Body = request.Content == null ? null : await request.Content.ReadAsStringAsync(token);
            return new HttpResponseMessage(status) { Content = new StringContent(body) };
        }
    }

    public void Dispose() => _context.Dispose();
}
