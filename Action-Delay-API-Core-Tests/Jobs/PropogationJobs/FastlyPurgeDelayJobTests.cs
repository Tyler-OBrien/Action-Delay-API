using Action_Delay_API_Core.Broker.Fastly;
using Action_Delay_API_Core.Jobs.PropagationJobs.Fastly;
using Action_Delay_API_Core.Models.Database.Postgres;
using Action_Delay_API_Core.Models.Errors;
using Action_Delay_API_Core.Models.Jobs;
using Action_Delay_API_Core.Models.Local;
using Action_Delay_API_Core.Models.NATS.Requests;
using Action_Delay_API_Core.Models.NATS.Responses;
using Action_Delay_API_Core.Models.Services;
using Action_Delay_API_Core.Services;
using FluentResults;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Moq;
using System.Net;

namespace Action_Delay_API_Core_Tests.Jobs.PropogationJobs;

/// <summary>A fake CDN: the edge keeps serving its cached copy until its address is purged.</summary>
public class FastlyPurgeDelayJobTests : IDisposable
{
    private readonly ActionDelayDatabaseContext _context;
    private readonly IOptions<LocalConfig> _config;
    private readonly Mock<IQueue> _queue = new();
    private readonly Mock<IFastlyBroker> _fastly = new();
    private volatile string _edge = "previous run";

    public FastlyPurgeDelayJobTests()
    {
        _context = new ActionDelayDatabaseContext(new DbContextOptionsBuilder<ActionDelayDatabaseContext>()
            .UseInMemoryDatabase($"FastlyDb_{Guid.NewGuid()}").Options);
        _config = Options.Create(new LocalConfig
        {
            Locations = new List<Location> { new() { Name = "loc1" }, new() { Name = "loc2" } },
            FastlyPurgeJob = new FastlyPurgeDelayJobConfig { Hostname = "purge.example.com" },
        });
        _fastly.Setup(b => b.PurgeUrl("https://purge.example.com/v1/purge-text/fastlypurge", It.IsAny<CancellationToken>()))
            .Callback(() => _edge = _context.GenericJobData.Single(d => d.JobName == "fastlypurge").Value).ReturnsAsync(Result.Ok(5d));
        _queue.Setup(q => q.HTTP(It.IsAny<NATSHttpRequest>(), It.IsAny<Location>(), It.IsAny<CancellationToken>(), It.IsAny<int>()))
            .ReturnsAsync(() => Result.Ok(new SerializableHttpResponse
            {
                WasSuccess = true, StatusCode = HttpStatusCode.OK, Body = _edge, ResponseUTC = DateTime.UtcNow, ResponseTimeMs = 10,
                Headers = new Dictionary<string, string> { ["x-cache"] = "HIT" },
            }));
    }

    private FastlyPurgeDelayJob CreateJob() => new(_fastly.Object, _config, Mock.Of<ILogger<FastlyPurgeDelayJob>>(),
        _queue.Object, Mock.Of<IClickHouseService>(), _context, StaticLocationProvider.From(_config), new PurgeText(new HttpClient(), _context, _config, Mock.Of<ILogger<PurgeText>>()));

    [Fact]
    public async Task BaseRun_ReplacesTheTextThenPurges_MarksDeployed()
    {
        await CreateJob().BaseRun();

        Assert.NotEqual("previous run", _edge);
        Assert.Equal(Status.STATUS_DEPLOYED, (await _context.JobData.SingleAsync(j => j.InternalJobName == "fastlypurge")).CurrentRunStatus);
    }

    [Fact]
    public async Task BaseRun_PurgeRefused_IsAnApiError()
    {
        _fastly.Setup(b => b.PurgeUrl(It.IsAny<string>(), It.IsAny<CancellationToken>())).ReturnsAsync(Result.Fail<double>(new CustomAPIError("403")));

        await Assert.ThrowsAsync<CustomAPIError>(() => CreateJob().BaseRun());

        Assert.Equal(Status.STATUS_API_ERROR, (await _context.JobData.SingleAsync(j => j.InternalJobName == "fastlypurge")).CurrentRunStatus);
    }

    public void Dispose() => _context.Dispose();
}
