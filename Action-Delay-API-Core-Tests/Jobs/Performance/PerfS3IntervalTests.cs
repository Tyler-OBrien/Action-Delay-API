using Action_Delay_API_Core.Jobs.Performance;
using Action_Delay_API_Core.Models.Database.Clickhouse;
using Action_Delay_API_Core.Models.Database.Postgres;
using Action_Delay_API_Core.Models.Jobs;
using Action_Delay_API_Core.Models.Local;
using Action_Delay_API_Core.Models.NATS.Requests;
using Action_Delay_API_Core.Models.NATS.Responses;
using Action_Delay_API_Core.Models.Services;
using FluentResults;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Moq;
using Xunit;

namespace Action_Delay_API_Core_Tests.Jobs.Performance;

/// <summary>An S3 test with <c>RunEveryMinutes</c> only runs in its minutes, and one without it still runs every minute.</summary>
public class PerfS3IntervalTests : IDisposable
{
    private readonly ActionDelayDatabaseContext _context = new(
        new DbContextOptionsBuilder<ActionDelayDatabaseContext>().UseInMemoryDatabase($"PerfS3Db_{Guid.NewGuid()}").Options);
    private readonly Mock<IClickHouseService> _clickhouseMock = new();
    private readonly Mock<IQueue> _queueMock = new();
    private readonly List<string> _runs = new();

    public PerfS3IntervalTests()
    {
        _clickhouseMock
            .Setup(x => x.InsertRunPerf(It.IsAny<List<ClickhouseJobRunPerf>>(), It.IsAny<List<ClickhouseJobLocationRunPerf>>(),
                It.IsAny<List<ClickhouseAPIErrorPerf>>(), It.IsAny<CancellationToken>()))
            .Callback<List<ClickhouseJobRunPerf>, List<ClickhouseJobLocationRunPerf>?, List<ClickhouseAPIErrorPerf>?, CancellationToken>(
                (runs, _, _, _) => _runs.AddRange(runs.Select(run => run.JobName)))
            .Returns(Task.CompletedTask);
        _queueMock
            .Setup(x => x.HTTP(It.IsAny<NATSHttpRequest>(), It.IsAny<Location>(), It.IsAny<CancellationToken>(), It.IsAny<int>()))
            .ReturnsAsync(Result.Ok(new SerializableHttpResponse
            {
                WasSuccess = true, StatusCode = System.Net.HttpStatusCode.OK, Headers = new Dictionary<string, string>(), Body = string.Empty, ResponseTimeMs = 42,
            }));
    }

    private const int NotThisMinute = int.MaxValue; // more minutes than have passed since the year 1

    private static T Test<T>(string name, int? every) where T : PerfJobGeneric, new()
    {
        dynamic test = new T { RunEveryMinutes = every };
        test.Name = name; test.Endpoint = "s3.example.invalid"; test.BucketName = "bucket";
        test.AccessKey = "key"; test.SecretKey = "secret"; test.AllowedEdgeLocations = new[] { "location1" };
        return test;
    }

    private static IOptions<LocalConfig> Config(PerfConfig perf)
    {
        perf.SplayWindowSeconds = 0;
        return Options.Create(new LocalConfig { Locations = new() { new() { Name = "location1", DisplayName = "Location 1" } }, PerfConfig = perf });
    }

    [Fact]
    public async Task DownloadsRunOnlyInTheirMinutes()
    {
        var config = Config(new() { S3DownloadJobs = new() { Test<DownloadS3Job>("every-minute", null), Test<DownloadS3Job>("later", NotThisMinute) } });

        await new GenericDownloadS3BaseJob(config, NullLogger<GenericDownloadS3BaseJob>.Instance, _clickhouseMock.Object, _context,
            _queueMock.Object, StaticLocationProvider.From(config)).BaseRun();

        Assert.Equal(new[] { "every-minute" }, _runs);
    }

    [Fact]
    public async Task UploadsRunOnlyInTheirMinutes()
    {
        var config = Config(new() { S3Jobs = new() { Test<UploadS3Job>("every-minute", null), Test<UploadS3Job>("later", NotThisMinute) } });
        var clients = new Mock<IHttpClientFactory>();
        clients.Setup(x => x.CreateClient(It.IsAny<string>())).Returns(() => new HttpClient());

        await new GenericUploadS3BaseJob(config, NullLogger<GenericUploadS3BaseJob>.Instance, _clickhouseMock.Object, _context,
            _queueMock.Object, clients.Object, StaticLocationProvider.From(config)).BaseRun();

        Assert.Equal(new[] { "every-minute" }, _runs);
    }

    public void Dispose() => _context.Dispose();
}
