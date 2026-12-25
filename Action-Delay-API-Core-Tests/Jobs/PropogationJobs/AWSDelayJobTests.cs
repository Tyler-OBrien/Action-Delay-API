using Action_Delay_API_Core.Broker.AWS;
using Action_Delay_API_Core.Jobs.PropagationJobs.AWS;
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
using System.Text.Json.Nodes;

namespace Action_Delay_API_Core_Tests.Jobs.PropogationJobs;

public class AWSDelayJobTests : IDisposable
{
    private readonly ActionDelayDatabaseContext _context;
    private readonly IOptions<LocalConfig> _config;
    private readonly Mock<IQueue> _queue = new();
    private readonly Mock<IAWSAPIBroker> _broker = new();
    private readonly List<string> _calls = new();
    private Func<Location, SerializableHttpResponse> _edge = _ => Answer(HttpStatusCode.OK, "");

    public AWSDelayJobTests()
    {
        _context = new ActionDelayDatabaseContext(new DbContextOptionsBuilder<ActionDelayDatabaseContext>()
            .UseInMemoryDatabase($"AWSDb_{Guid.NewGuid()}").Options);
        _config = Options.Create(new LocalConfig
        {
            Locations = new List<Location> { new() { Name = "loc1" }, new() { Name = "loc2" } },
            AWSDelay = new AWSDelayConfig
            {
                AccessKeyId = "key", SecretAccessKey = "secret",
                Purge = new AWSPurgeDelayJobConfig { BucketName = "bucket", ObjectName = "purge-probe", DistributionId = "dist", Hostname = "cdn.example.com" },
                WAF = new AWSWAFDelayJobConfig { WebAclName = "acl", WebAclId = "id", Url = "https://waf.example.com/probe" },
            }
        });
        _queue.Setup(q => q.HTTP(It.IsAny<NATSHttpRequest>(), It.IsAny<Location>(), It.IsAny<CancellationToken>(), It.IsAny<int>()))
            .ReturnsAsync((NATSHttpRequest _, Location location, CancellationToken _, int _) => Result.Ok(_edge(location)));
    }

    private static SerializableHttpResponse Answer(HttpStatusCode status, string body) => new()
    {
        WasSuccess = status == HttpStatusCode.OK, StatusCode = status, Body = body, ResponseUTC = DateTime.UtcNow, ResponseTimeMs = 10,
        Headers = new Dictionary<string, string> { ["age"] = "1" },
    };

    private AWSWAFDelayJob CreateWafJob() => new(_broker.Object, _config, Mock.Of<ILogger<AWSWAFDelayJob>>(), _queue.Object,
        Mock.Of<IClickHouseService>(), _context, StaticLocationProvider.From(_config)) { OpenRetryDelay = TimeSpan.FromMilliseconds(1) };

    private void SetupFirewall(Action<bool> onChange) =>
        _broker.Setup(b => b.SetWebAclRule(_config.Value.AWSDelay!, "acl", "id", AWSWAFDelayJob.RuleName, It.IsAny<JsonObject?>(), It.IsAny<CancellationToken>()))
            .Callback<AWSDelayConfig, string, string, string, JsonObject?, CancellationToken>((_, _, _, _, rule, _) => { _calls.Add(rule == null ? "open" : "block"); onChange(rule != null); })
            .ReturnsAsync(Result.Ok(new AWSAPIResponse("", null, 5)));

    [Fact]
    public async Task Waf_BlocksThenOpensAgain_MarksDeployed()
    {
        var blocked = false;
        SetupFirewall(block => blocked = block);
        _edge = _ => Answer(blocked ? HttpStatusCode.Forbidden : HttpStatusCode.OK, "ok");

        await CreateWafJob().BaseRun();

        Assert.Equal(new[] { "open", "block", "open" }, _calls);
        Assert.Equal(Status.STATUS_DEPLOYED, (await _context.JobData.SingleAsync(j => j.InternalJobName == "awswaf")).CurrentRunStatus);
    }

    [Fact]
    public async Task Waf_LocationStillBlockedBeforeTheChange_IsNotCountedAsSuccess()
    {
        SetupFirewall(_ => { });
        _edge = _ => Answer(HttpStatusCode.Forbidden, "");

        await CreateWafJob().BaseRun();

        Assert.Equal(Status.STATUS_ERRORED, (await _context.JobData.SingleAsync(j => j.InternalJobName == "awswaf")).CurrentRunStatus);
    }

    [Fact]
    public async Task Purge_FileCannotBeReplaced_FailsWithoutPurging()
    {
        _broker.Setup(b => b.PutTextObject(It.IsAny<AWSDelayConfig>(), "bucket", "purge-probe", It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(Result.Fail<AWSAPIResponse>(new CustomAPIError("403")));
        var job = new AWSPurgeDelayJob(_broker.Object, _config, Mock.Of<ILogger<AWSPurgeDelayJob>>(), _queue.Object, Mock.Of<IClickHouseService>(), _context, StaticLocationProvider.From(_config));

        await Assert.ThrowsAsync<CustomAPIError>(() => job.RunAction());

        _broker.Verify(b => b.InvalidatePath(It.IsAny<AWSDelayConfig>(), It.IsAny<string>(), It.IsAny<string>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public void Jobs_WithoutTheirSection_AreOff()
    {
        var job = new AWSDNSDelayJob(_broker.Object, _config, Mock.Of<ILogger<AWSDNSDelayJob>>(), _queue.Object, Mock.Of<IClickHouseService>(), _context, StaticLocationProvider.From(_config));
        Assert.False(job.Enabled);
        Assert.True(CreateWafJob().Enabled);
        _config.Value.AWSDelay!.WAF!.Enabled = false;
        Assert.False(CreateWafJob().Enabled);
    }

    // The example from "Authenticating Requests: Using the Authorization Header" in the S3 API reference.
    [Fact]
    public void Signer_MatchesTheExampleInTheS3Docs()
    {
        var request = new HttpRequestMessage(HttpMethod.Get, "https://examplebucket.s3.amazonaws.com/?lifecycle=");

        AWSRequestSigner.Sign(request, [], "s3", "us-east-1", "AKIAIOSFODNN7EXAMPLE", "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY", new DateTime(2013, 5, 24, 0, 0, 0, DateTimeKind.Utc));

        Assert.EndsWith("Signature=fea454ca298b7da1c68078a5d1bdbfbbe0d65c699e0f91ac7a200a0136783543", request.Headers.GetValues("Authorization").Single());
    }

    [Theory]
    [InlineData(true, "keep,delay-probe")]
    [InlineData(false, "keep")]
    public async Task SetWebAclRule_LeavesTheOtherRulesAlone(bool block, string expected)
    {
        var handler = new FirewallHandler("""[{"Name":"keep","Priority":1},{"Name":"delay-probe","Priority":0}]""");
        var broker = new AWSAPIBroker(new HttpClient(handler), Mock.Of<ILogger<AWSAPIBroker>>());

        var result = await broker.SetWebAclRule(_config.Value.AWSDelay!, "acl", "id", "delay-probe", block ? new JsonObject { ["Name"] = "delay-probe" } : null, CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.Equal("lock-1", (string?)handler.Update!["LockToken"]);
        Assert.Equal(expected, string.Join(",", handler.Update["Rules"]!.AsArray().Select(rule => (string?)rule!["Name"])));
    }

    [Fact]
    public async Task SetWebAclRule_NothingToRemove_SendsNoUpdate()
    {
        var handler = new FirewallHandler("""[{"Name":"keep","Priority":1}]""");
        var broker = new AWSAPIBroker(new HttpClient(handler), Mock.Of<ILogger<AWSAPIBroker>>());

        Assert.True((await broker.SetWebAclRule(_config.Value.AWSDelay!, "acl", "id", "delay-probe", null, CancellationToken.None)).IsSuccess);
        Assert.Null(handler.Update);
    }

    private class FirewallHandler(string rules) : HttpMessageHandler
    {
        public JsonNode? Update { get; private set; }

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token)
        {
            if (request.Headers.GetValues("x-amz-target").Single().EndsWith("UpdateWebACL"))
                Update = JsonNode.Parse(await request.Content!.ReadAsStringAsync(token));
            return new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent($$$"""{"LockToken":"lock-1","WebACL":{"DefaultAction":{"Allow":{}},"VisibilityConfig":{"MetricName":"acl"},"Rules": {{{rules}}} } }""")
            };
        }
    }

    public void Dispose() => _context.Dispose();
}
