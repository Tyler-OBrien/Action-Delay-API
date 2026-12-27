using Action_Delay_API_Core.Broker.Google;
using Action_Delay_API_Core.Jobs.PropagationJobs.Google;
using Action_Delay_API_Core.Models.Database.Postgres;
using Action_Delay_API_Core.Models.Errors;
using Action_Delay_API_Core.Models.GoogleCloudAPI;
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

namespace Action_Delay_API_Core_Tests.Jobs.PropogationJobs;

/// <summary>A fake CDN: the edge keeps serving its cached copy until the cache is invalidated.</summary>
public class GoogleCloudCDNPurgeDelayJobTests : IDisposable
{
    private readonly ActionDelayDatabaseContext _context;
    private readonly IOptions<LocalConfig> _config;
    private readonly Mock<IQueue> _queue = new();
    private readonly Mock<IGoogleComputeAPIBroker> _broker = new();
    private readonly List<string> _calls = new();
    private string _origin = "previous run";
    private volatile string _edge = "previous run";

    public GoogleCloudCDNPurgeDelayJobTests()
    {
        _context = new ActionDelayDatabaseContext(new DbContextOptionsBuilder<ActionDelayDatabaseContext>()
            .UseInMemoryDatabase($"GooglePurgeDb_{Guid.NewGuid()}").Options);
        _config = Options.Create(new LocalConfig
        {
            Locations = new List<Location> { new() { Name = "loc1" }, new() { Name = "loc2" } },
            GoogleCloudCDNPurgeJob = new GoogleCloudCDNPurgeDelayJobConfig
            {
                ServiceAccountJson = "{}", ProjectId = "test-project", UrlMapName = "cdn-map",
                BucketName = "bucket", ObjectName = "purge-probe", Hostname = "cdn.example.com",
            }
        });

        _broker.Setup(b => b.UploadTextObject("bucket", "purge-probe", It.IsAny<string>(), "{}", It.IsAny<CancellationToken>(), "no-store"))
            .Callback<string, string, string, string, CancellationToken, string>((_, _, text, _, _, _) => { _calls.Add("upload"); _origin = text; })
            .ReturnsAsync(Result.Ok(new GoogleCloudAPIResponse()));
        _broker.Setup(b => b.InvalidateCache("test-project", "cdn-map", "cdn.example.com", "/purge-probe", "{}", It.IsAny<CancellationToken>()))
            .Callback(() => { _calls.Add("purge"); _edge = _origin; })
            .ReturnsAsync(Result.Ok(new GoogleCloudAPIResponse { ResponseTimeMs = 5 }));
        _queue.Setup(q => q.HTTP(It.IsAny<NATSHttpRequest>(), It.IsAny<Location>(), It.IsAny<CancellationToken>(), It.IsAny<int>()))
            .ReturnsAsync((NATSHttpRequest request, Location _, CancellationToken _, int _) =>
            {
                Assert.Equal("https://cdn.example.com/purge-probe", request.URL);
                return Result.Ok(new SerializableHttpResponse
                {
                    WasSuccess = true, StatusCode = HttpStatusCode.OK, Body = _edge, ResponseUTC = DateTime.UtcNow, ResponseTimeMs = 10,
                    Headers = new Dictionary<string, string> { ["age"] = "300" },
                });
            });
    }

    private GoogleCloudCDNPurgeDelayJob CreateJob() => new(_broker.Object, _config,
        Mock.Of<ILogger<GoogleCloudCDNPurgeDelayJob>>(), _queue.Object, Mock.Of<IClickHouseService>(), _context,
        StaticLocationProvider.From(_config)) { WarmRetryDelay = TimeSpan.FromMilliseconds(1) };

    [Fact]
    public async Task BaseRun_ReplacesFileThenPurges_MarksDeployed()
    {
        await CreateJob().BaseRun();

        Assert.Equal(new[] { "upload", "purge" }, _calls);
        var job = await _context.JobData.SingleAsync(j => j.InternalJobName == "googlepurge");
        Assert.Equal(Status.STATUS_DEPLOYED, job.CurrentRunStatus);
    }

    [Fact]
    public async Task RunLocation_EdgeStillServesOldCopy_IsNotDeployed()
    {
        var job = CreateJob();
        await job.BaseRun();
        _edge = "previous run";

        var result = await job.RunLocation(new Location { Name = "loc1" }, CancellationToken.None);

        Assert.False(result.Done);
        Assert.False(result.Errored);
    }

    [Fact]
    public async Task RunAction_FileCannotBeReplaced_FailsWithoutPurging()
    {
        _broker.Setup(b => b.UploadTextObject(It.IsAny<string>(), It.IsAny<string>(), It.IsAny<string>(), It.IsAny<string>(), It.IsAny<CancellationToken>(), It.IsAny<string>()))
            .ReturnsAsync(Result.Fail<GoogleCloudAPIResponse>(new CustomAPIError("403")));

        await Assert.ThrowsAsync<CustomAPIError>(() => CreateJob().RunAction());

        Assert.DoesNotContain("purge", _calls);
    }

    [Theory]
    [InlineData(5, "10:00:25", "10:00:26")]
    [InlineData(5, "10:00:26", "10:05:26")]
    [InlineData(5, "10:03:59", "10:05:26")]
    [InlineData(5, "10:59:00", "11:00:26")]
    [InlineData(1, "10:03:25", "10:03:26")]
    [InlineData(1, "10:03:26", "10:04:26")]
    [InlineData(1, "23:59:40", "00:00:26")]
    public void NextRunAfter_IsTheNextSlotOnTheClock(int everyMinutes, string now, string expected)
    {
        _config.Value.GoogleCloudCDNPurgeJob!.RunEveryMinutes = everyMinutes;
        var day = new DateTime(2026, 12, 25, 0, 0, 0, DateTimeKind.Utc);

        var next = CreateJob().NextRunAfter(day + TimeSpan.Parse(now));

        Assert.Equal(expected, next.ToString("HH:mm:ss"));
        Assert.Equal(DateTimeKind.Utc, next.Kind);
    }

    public void Dispose() => _context.Dispose();
}
