using Action_Delay_API_Core.Broker;
using Action_Delay_API_Core.Jobs;
using Action_Delay_API_Core.Jobs.PropagationJobs;
using Action_Delay_API_Core.Models.CloudflareAPI;
using Action_Delay_API_Core.Models.CloudflareAPI.PurgeCache;
using Action_Delay_API_Core.Models.Database.Postgres;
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
using System.Text.Json;

namespace Action_Delay_API_Core_Tests.Jobs.PropogationJobs;

public class CacheDelayJobTests : IDisposable
{
    private readonly DbContextOptions<ActionDelayDatabaseContext> _database = new DbContextOptionsBuilder<ActionDelayDatabaseContext>()
        .UseInMemoryDatabase($"CacheDb_{Guid.NewGuid()}").Options;
    private readonly ActionDelayDatabaseContext _context;
    private readonly IOptions<LocalConfig> _config = Options.Create(new LocalConfig
    {
        Locations = new List<Location> { new() { Name = "loc1" }, new() { Name = "loc2" } },
        CacheJob = new CacheDelayJobConfig { API_Key = "key", ZoneId = "zone", URL = "https://tests.example.com/cache" },
        CacheTagJob = new CacheTagDelayJobConfig { API_Key = "tag-key", ZoneId = "zone", URL = "https://tests.example.com/cache-tag", Tag = "probe" },
    });
    private readonly Mock<ICloudflareAPIBroker> _broker = new();
    private readonly Mock<IQueue> _queue = new();

    public CacheDelayJobTests() => _context = new ActionDelayDatabaseContext(_database);

    /// <summary>The two purge tests share their code, but never each other's URL, text or purge.</summary>
    [Theory]
    [InlineData("purge", "https://tests.example.com/cache", "key", """{"files":["https://tests.example.com/cache"]}""")]
    [InlineData("purgetag", "https://tests.example.com/cache-tag", "tag-key", """{"tags":["probe"]}""")]
    public async Task PurgesItsOwnUrl_AndIsDeployedOnceTheEdgeServesTheNewText(string name, string url, string key, string purge)
    {
        string edge = "old", sent = "";
        var asked = new HashSet<string?>();
        _broker.Setup(b => b.PurgeCache("zone", It.IsAny<PurgeCacheRequest>(), key, It.IsAny<CancellationToken>()))
            .Callback((string _, PurgeCacheRequest request, string _, CancellationToken _) =>
            {
                using var context = new ActionDelayDatabaseContext(_database);
                edge = context.GenericJobData.AsNoTracking().Single(d => d.JobName == name).Value;
                sent = JsonSerializer.Serialize(request);
            })
            .ReturnsAsync(Result.Ok(new ApiResponse<PurgeCacheResponse>()));
        _queue.Setup(q => q.HTTP(It.IsAny<NATSHttpRequest>(), It.IsAny<Location>(), It.IsAny<CancellationToken>(), It.IsAny<int>()))
            .ReturnsAsync((NATSHttpRequest request, Location _, CancellationToken _, int _) =>
            {
                lock (asked) asked.Add(request.URL);
                return Result.Ok(new SerializableHttpResponse { StatusCode = HttpStatusCode.OK, WasSuccess = true, Body = edge, ResponseUTC = DateTime.UtcNow, Headers = new() { ["CF-Cache-Status"] = "HIT", ["Age"] = "60" } });
            });
        var locations = StaticLocationProvider.From(_config);
        CacheDelayJob job = name == "purge"
            ? new CacheDelayJob(_broker.Object, _config, Mock.Of<ILogger<CacheDelayJob>>(), _queue.Object, Mock.Of<IClickHouseService>(), _context, locations, new PurgeText(new HttpClient(), _context, _config, Mock.Of<ILogger<PurgeText>>()))
            : new CacheTagDelayJob(_broker.Object, _config, Mock.Of<ILogger<CacheTagDelayJob>>(), _queue.Object, Mock.Of<IClickHouseService>(), _context, locations, new PurgeText(new HttpClient(), _context, _config, Mock.Of<ILogger<PurgeText>>()));

        await job.BaseRun();

        Assert.Equal(purge, sent);
        Assert.Equal(url, Assert.Single(asked));
        Assert.Equal(Status.STATUS_DEPLOYED, (await _context.JobData.SingleAsync(j => j.InternalJobName == name)).CurrentRunStatus);
    }

    public void Dispose() => _context.Dispose();
}
