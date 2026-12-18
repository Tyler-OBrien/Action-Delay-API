using System.Net;
using Action_Delay_API_Core.Broker.Bunny;
using Action_Delay_API_Core.Jobs.PropagationJobs.Bunny;
using Action_Delay_API_Core.Models.BunnyAPI;
using Action_Delay_API_Core.Models.BunnyAPI.Shield;
using Action_Delay_API_Core.Models.Database.Postgres;
using Action_Delay_API_Core.Models.Jobs;
using Action_Delay_API_Core.Models.Local;
using Action_Delay_API_Core.Models.NATS.Requests;
using Action_Delay_API_Core.Models.NATS.Responses;
using Action_Delay_API_Core.Models.Services;
using Action_Delay_API_Core.Services.Locations;
using FluentResults;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Moq;

namespace Action_Delay_API_Core_Tests.Jobs.PropogationJobs;

public class BunnyShieldRuleDelayJobTests : IDisposable
{
    private readonly ActionDelayDatabaseContext _context;
    private readonly Mock<IOptions<LocalConfig>> _configMock = new();
    private readonly Mock<IClickHouseService> _clickhouseMock = new();
    private readonly Mock<IQueue> _queueMock = new();
    private readonly Mock<IBunnyAPIBroker> _brokerMock = new();

    public BunnyShieldRuleDelayJobTests()
    {
        _context = new ActionDelayDatabaseContext(new DbContextOptionsBuilder<ActionDelayDatabaseContext>()
            .UseInMemoryDatabase($"BunnyShieldDb_{Guid.NewGuid()}")
            .Options);

        _configMock.Setup(x => x.Value).Returns(new LocalConfig
        {
            Locations = new List<Location>
            {
                new Location { Name = "loc1", DisplayName = "Loc 1", Disabled = false },
                new Location { Name = "loc2", DisplayName = "Loc 2", Disabled = false },
            },
            BunnyShieldRuleJob = new BunnyShieldRuleDelayJobConfig
            {
                API_Key = "test-key",
                RuleId = "42",
                TargetHostname = "shield.example",
            },
        });
    }

    private BunnyShieldRuleDelayJob ShieldJob() => new(_brokerMock.Object, _configMock.Object,
        new Mock<ILogger<BunnyShieldRuleDelayJob>>().Object, _queueMock.Object, _clickhouseMock.Object, _context,
        StaticLocationProvider.From(_configMock.Object));

    private void QueueReturns(Func<NATSHttpRequest, SerializableHttpResponse> respond) =>
        _queueMock
            .Setup(q => q.HTTP(It.IsAny<NATSHttpRequest>(), It.IsAny<Location>(), It.IsAny<CancellationToken>(), It.IsAny<int>()))
            .ReturnsAsync((NATSHttpRequest request, Location _, CancellationToken _, int _) => Result.Ok(respond(request)));

    private static SerializableHttpResponse Response(HttpStatusCode status, string? body = null) => new()
    {
        WasSuccess = (int)status is >= 200 and < 300,
        StatusCode = status,
        Headers = new Dictionary<string, string>(),
        Body = body,
        ResponseUTC = DateTime.UtcNow,
        ResponseTimeMs = 10,
    };

    [Fact]
    public async Task ShieldRule_BlockedEverywhere_MarksDeployed_AndBlocksTheTokenItRequests()
    {
        BunnyShieldCustomWafRuleRequest? sentRule = null;
        _brokerMock
            .Setup(b => b.UpdateShieldCustomWafRule("42", It.IsAny<BunnyShieldCustomWafRuleRequest>(), "test-key", It.IsAny<CancellationToken>()))
            .Callback((string _, BunnyShieldCustomWafRuleRequest rule, string _, CancellationToken _) => sentRule = rule)
            .ReturnsAsync(Result.Ok(new BunnyAPIResponse { Success = true, ResponseTimeMs = 5 }));
        var requestedUrls = new System.Collections.Concurrent.ConcurrentBag<string>();
        QueueReturns(request =>
        {
            requestedUrls.Add(request.URL);
            return Response(HttpStatusCode.Forbidden);
        });

        await ShieldJob().BaseRun();

        var jobData = await _context.JobData.FirstAsync(j => j.InternalJobName == "bunnyshieldrule");
        Assert.Equal(Status.STATUS_DEPLOYED, jobData.CurrentRunStatus);

        // The rule blocks on the query string, and locations request with the value it was given.
        Assert.NotNull(sentRule);
        Assert.Equal(BunnyShieldCustomWafRuleConfiguration.ActionBlock, sentRule!.RuleConfiguration.ActionType);
        Assert.True(sentRule.RuleConfiguration.VariableTypes.ContainsKey("QUERY_STRING"));
        // (Pre-warm requests go out before the rule is written, with a value no rule blocks.)
        Assert.Equal(2, requestedUrls.Count(url => url == $"https://shield.example/?adp={sentRule.RuleConfiguration.Value}"));
        Assert.All(requestedUrls, url => Assert.Matches("^https://shield\\.example/\\?adp=adp[0-9a-f]{32}$", url));
        // Bunny rejects anything but letters and digits here.
        Assert.Matches("^[a-zA-Z0-9]+$", sentRule.RuleName);
        Assert.Matches("^[a-zA-Z0-9]+$", sentRule.RuleDescription);
    }

    [Theory]
    [InlineData(HttpStatusCode.BadGateway)] // the test zone's origin answers 502
    [InlineData(HttpStatusCode.OK)]
    public async Task ShieldRule_OriginAnswer_IsNotYetBlocked(HttpStatusCode status)
    {
        QueueReturns(_ => Response(status));

        var result = await ShieldJob().RunLocation(new Location { Name = "loc1" }, CancellationToken.None);

        Assert.False(result.Done);
    }

    // The test zone forces every status to 200, so a block only shows in CDN-Status.
    [Theory]
    [InlineData(HttpStatusCode.Forbidden, null, true)]
    [InlineData(HttpStatusCode.OK, "403", true)]
    [InlineData(HttpStatusCode.OK, "502", false)]
    [InlineData(HttpStatusCode.OK, null, false)]
    public void ShieldRule_IsBlocked_ReadsStatusOrCdnStatus(HttpStatusCode status, string? cdnStatus, bool expected)
    {
        var response = Response(status);
        if (cdnStatus != null) response.Headers["CDN-Status"] = cdnStatus;

        Assert.Equal(expected, BunnyShieldRuleDelayJob.IsBlocked(response));
    }

    public void Dispose()
    {
        _context.Database.EnsureDeleted();
        _context.Dispose();
    }
}
