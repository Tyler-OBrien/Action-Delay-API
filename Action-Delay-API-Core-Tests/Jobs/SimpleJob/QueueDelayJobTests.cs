using Action_Delay_API_Core.Broker.QueueTest;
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
    private readonly DbContextOptions<ActionDelayDatabaseContext> _database = new DbContextOptionsBuilder<ActionDelayDatabaseContext>()
        .UseInMemoryDatabase($"TestDb_{Guid.NewGuid()}").Options;
    private readonly ActionDelayDatabaseContext _context;
    private readonly Mock<IQueueTestBroker> _broker = new();
    private readonly Mock<IClickHouseService> _clickHouse = new();
    private readonly List<string> _sentIds = [];
    private readonly List<int> _attempts = [];

    public QueueDelayJobTests() => _context = new ActionDelayDatabaseContext(_database);

    /// <summary>Doesn't wait. Before each look at the database, <paramref name="beforeLook"/> plays the REST API.</summary>
    private class InstantJob(IQueueTestBroker broker, IOptions<LocalConfig> config, IClickHouseService clickHouse, ActionDelayDatabaseContext context, TimeSpan resendAfter, Func<int, Task> beforeLook)
        : QueueJob(broker, config, Mock.Of<ILogger<QueueJob>>(), Mock.Of<IQueue>(), clickHouse, context, StaticLocationProvider.From(config))
    {
        private int _waits;
        protected override TimeSpan ResendAfter => resendAfter;

        // The first wait is the one before sending
        protected override Task Wait(TimeSpan time) => _waits++ == 0 ? Task.CompletedTask : beforeLook(_waits - 1);
    }

    private InstantJob Job(Func<int, Task> beforeLook, TimeSpan? resendAfter = null) =>
        new(_broker.Object, Options.Create(new LocalConfig { QueueDelayJob = new QueueConfig { Endpoint = "https://queue.test", API_Key = "key" } }), _clickHouse.Object, _context, resendAfter ?? TimeSpan.FromMinutes(10), beforeLook);

    private void Sends() => _broker.Setup(b => b.SendMessage("https://queue.test", "key", Capture.In(_sentIds), Capture.In(_attempts), It.IsAny<CancellationToken>()))
        .ReturnsAsync(Result.Ok(new SentQueueMessage(1_000, 42)));

    /// <summary>What the REST API's saveArrivals does, on a connection of its own.</summary>
    private async Task Arrives(string arrival)
    {
        await using var api = new ActionDelayDatabaseContext(_database);
        var row = await api.GenericJobData.SingleAsync(data => data.JobName == "queue");
        Assert.Equal((_sentIds[0], ""), (row.Value, row.Metadata)); // the row was ready before the message went out
        row.Metadata = arrival;
        await api.SaveChangesAsync();
    }

    private Task<JobData> Saved() => _context.JobData.AsNoTracking().SingleAsync();

    [Fact]
    public async Task TheDelayIsTheTimeBetweenTheTwoReportedMoments()
    {
        Sends();
        _context.GenericJobData.Add(new GenericJobData { JobName = "queue", Value = "the run before", Metadata = "900 1" });
        await _context.SaveChangesAsync();

        await Job(look => look == 3 ? Arrives("3345 1") : Task.CompletedTask).BaseRun();

        var job = await Saved();
        Assert.Equal(("Deployed", 2_345UL), (job.CurrentRunStatus, job.CurrentRunLengthMs));
        _clickHouse.Verify(c => c.InsertRun(It.Is<ClickhouseJobRun>(run => run.RunLength == 2_345 && run.RunStatus == "Deployed" && run.ResponseLatency == 42),
            It.IsAny<List<ClickhouseJobLocationRun>>(), It.IsAny<ClickhouseAPIError?>()), Times.Once);
        Assert.Single(_sentIds);
    }

    [Fact]
    public async Task AQueueThatRefusesTheMessageIsAnApiError()
    {
        _broker.Setup(b => b.SendMessage(It.IsAny<string>(), It.IsAny<string>(), It.IsAny<string>(), It.IsAny<int>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(Result.Fail<SentQueueMessage>(new CustomAPIError("refused", 502, "HTTP 502", "", 10)));

        await Assert.ThrowsAsync<CustomAPIError>(() => Job(_ => Task.CompletedTask).BaseRun());

        Assert.Equal("API_Error", (await Saved()).CurrentRunStatus);
    }

    [Fact]
    public async Task WhatNeverArrivesIsSentAgainAndTheRunFails()
    {
        Sends();

        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            Job(look => look == 2 ? Arrives("703000 2") : Task.CompletedTask, resendAfter: TimeSpan.Zero).BaseRun());

        Assert.Equal("Errored", (await Saved()).CurrentRunStatus);
        Assert.Equal([1, 2], _attempts);
        Assert.Equal(_sentIds[0], _sentIds[1]);
    }

    public void Dispose() => _context.Dispose();
}
