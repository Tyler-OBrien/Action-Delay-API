using Action_Delay_API_Core.Broker.QueueTest;
using Action_Delay_API_Core.Jobs.SimpleJob;
using Action_Delay_API_Core.Models.Database.Clickhouse;
using Action_Delay_API_Core.Models.Database.Postgres;
using Action_Delay_API_Core.Models.Errors;
using Action_Delay_API_Core.Models.Local;
using Action_Delay_API_Core.Models.Services;
using FluentResults;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Moq;
using QueueConfig = Action_Delay_API_Core.Models.Local.QueueDelayJob;
using QueueJob = Action_Delay_API_Core.Jobs.SimpleJob.QueueDelayJob;

namespace Action_Delay_API_Core_Tests.Jobs.SimpleJob;

public class QueueDelayJobTests : IDisposable
{
    private readonly ActionDelayDatabaseContext _context = new(new DbContextOptionsBuilder<ActionDelayDatabaseContext>()
        .UseInMemoryDatabase($"TestDb_{Guid.NewGuid()}").Options);
    private readonly Mock<IQueueTestBroker> _broker = new();
    private readonly Mock<IClickHouseService> _clickHouse = new();

    private static readonly ReceivedQueueMessage OnItsWay = new(false);

    private class InstantJob(IQueueTestBroker broker, IOptions<LocalConfig> config, IClickHouseService clickHouse, ActionDelayDatabaseContext context)
        : QueueJob(broker, config, Mock.Of<ILogger<QueueJob>>(), Mock.Of<IQueue>(), clickHouse, context, StaticLocationProvider.From(config))
    {
        protected override Task Wait(TimeSpan time) => Task.CompletedTask;
    }

    private InstantJob Job() => new(_broker.Object, Options.Create(new LocalConfig { QueueDelayJob = new QueueConfig { Endpoint = "https://queue.test", API_Key = "key" } }), _clickHouse.Object, _context);

    private void Sends() => _broker.Setup(b => b.Send("https://queue.test", "key", It.IsAny<CancellationToken>()))
        .ReturnsAsync(Result.Ok(new SentQueueMessage("abc", 1_000, 42)));

    private void LooksUp(params Result<ReceivedQueueMessage>[] answers)
    {
        var setup = _broker.SetupSequence(b => b.GetReceived("https://queue.test", "key", "abc", It.IsAny<CancellationToken>()));
        foreach (var answer in answers) setup = setup.ReturnsAsync(answer);
    }

    private Task<JobData> Saved() => _context.JobData.AsNoTracking().SingleAsync();

    [Fact]
    public async Task TheDelayIsTheTimeTheWorkerMeasuredAndFailedLookupsDoNotEndTheRun()
    {
        Sends();
        LooksUp(OnItsWay, Result.Fail("D1 is busy"), OnItsWay, new ReceivedQueueMessage(true, 1_000, 3_345, 1));

        await Job().BaseRun();

        var job = await Saved();
        Assert.Equal(("Deployed", 2_345UL), (job.CurrentRunStatus, job.CurrentRunLengthMs));
        _clickHouse.Verify(c => c.InsertRun(It.Is<ClickhouseJobRun>(run => run.RunLength == 2_345 && run.RunStatus == "Deployed" && run.ResponseLatency == 42),
            It.IsAny<List<ClickhouseJobLocationRun>>(), It.IsAny<ClickhouseAPIError?>()), Times.Once);
    }

    [Fact]
    public async Task AQueueThatRefusesTheMessageIsAnApiError()
    {
        _broker.Setup(b => b.Send(It.IsAny<string>(), It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(Result.Fail<SentQueueMessage>(new CustomAPIError("refused", 502, "HTTP 502", "", 10)));

        await Assert.ThrowsAsync<CustomAPIError>(() => Job().BaseRun());

        Assert.Equal("API_Error", (await Saved()).CurrentRunStatus);
    }

    [Fact]
    public async Task AMessageThatWasSavedLateHasNoUsableTime()
    {
        Sends();
        LooksUp(new ReceivedQueueMessage(true, 1_000, 90_000, 2));

        await Assert.ThrowsAsync<InvalidOperationException>(() => Job().BaseRun());

        Assert.Equal("Errored", (await Saved()).CurrentRunStatus);
    }

    [Fact]
    public async Task LookupsThatKeepFailingAreOurFailure()
    {
        Sends();
        LooksUp(Enumerable.Repeat(Result.Fail<ReceivedQueueMessage>("D1 is down"), QueueJob.MaxFailedLookups).ToArray());

        await Assert.ThrowsAsync<InvalidOperationException>(() => Job().BaseRun());

        Assert.Equal("Errored", (await Saved()).CurrentRunStatus);
    }

    public void Dispose() => _context.Dispose();
}
