using System.Collections.Concurrent;
using Action_Delay_API_Core.Jobs.PropagationJobs;
using Action_Delay_API_Core.Models.Database.Postgres;
using Action_Delay_API_Core.Models.Errors;
using Action_Delay_API_Core.Models.Jobs;
using Action_Delay_API_Core.Models.Local;
using Action_Delay_API_Core.Models.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Moq;
using Xunit;

namespace Action_Delay_API_Core_Tests.Jobs.PropogationJobs;

/// <summary>
/// A propagation job whose single location answers like a remote worker: each probe takes a round
/// trip, and the worker reports the time it made the request (half way through the trip).
/// </summary>
public class SimulatedRemoteJob : BasePropagationJob
{
    public SimulatedRemoteJob(IOptions<LocalConfig> config, ActionDelayDatabaseContext context)
        : base(config, new Mock<ILogger<BasePropagationJob>>().Object, new Mock<IClickHouseService>().Object,
            context, new Mock<IQueue>().Object, StaticLocationProvider.From(config))
    {
    }

    public override string Name => "Simulated Remote Job";
    public override string InternalName => "simulated-remote";
    public override string JobType => "TestProp";
    public override string JobDescription => "Simulated Remote Job";
    public override int TargetExecutionSecond => 10;
    public override bool Enabled => true;

    public bool Overlap { get; set; }
    public override bool OverlapProbes => Overlap;

    /// <summary>Round trip of every probe, unless <see cref="Script"/> says otherwise.</summary>
    public TimeSpan RoundTrip { get; set; } = TimeSpan.FromMilliseconds(300);

    /// <summary>When the change becomes visible at the edge, after ConfirmedUpdateUtc.</summary>
    public TimeSpan VisibleAfter { get; set; } = TimeSpan.FromSeconds(1);

    /// <summary>How far the worker's clock is from ours (negative = behind).</summary>
    public TimeSpan ClockSkew { get; set; } = TimeSpan.Zero;

    /// <summary>Per-probe overrides by send order: round trip, and whether the probe sees the change.</summary>
    public List<(TimeSpan RoundTrip, bool Done)> Script { get; } = new();

    public int ProbesSent => _sent;
    public int MaxConcurrent => _maxConcurrent;
    public ConcurrentBag<DateTime> DoneResultTimes { get; } = new();

    /// <summary>The location's live CurrentRunLengthMs as each probe went out, in send order.</summary>
    public ConcurrentQueue<ulong?> LiveLengths { get; } = new();

    private int _sent, _concurrent, _maxConcurrent;

    public override Task PreWarmRunLocation(Location location) => Task.CompletedTask;
    public override Task RunAction() => Task.CompletedTask;
    public override Task RunRepeatableAction() => Task.CompletedTask;
    public override Task HandleCompletion() => Task.CompletedTask;
    public override TimeSpan RepeatActionAfter => TimeSpan.FromHours(1);

    public override async Task<RunLocationResult> RunLocation(Location location, CancellationToken token)
    {
        var index = Interlocked.Increment(ref _sent) - 1;
        LiveLengths.Enqueue(RunningLocationsData[location].CurrentRunLengthMs);
        var now = Interlocked.Increment(ref _concurrent);
        int seen;
        while (now > (seen = _maxConcurrent) && Interlocked.CompareExchange(ref _maxConcurrent, now, seen) != seen) { }
        try
        {
            var sentAt = DateTime.UtcNow;
            var (roundTrip, scriptedDone) = index < Script.Count ? Script[index] : (RoundTrip, false);
            await Task.Delay(roundTrip, token);
            var workerTime = sentAt + roundTrip / 2 + ClockSkew;
            var done = index < Script.Count ? scriptedDone : workerTime >= ConfirmedUpdateUtc + VisibleAfter;
            if (done) DoneResultTimes.Add(workerTime);
            return new RunLocationResult(done, done ? "Deployed" : "Undeployed", workerTime, 10, 1);
        }
        finally
        {
            Interlocked.Decrement(ref _concurrent);
        }
    }
}

public class OverlapProbesTests : IDisposable
{
    private readonly ActionDelayDatabaseContext _context = new(
        new DbContextOptionsBuilder<ActionDelayDatabaseContext>()
            .UseInMemoryDatabase($"OverlapDb_{Guid.NewGuid()}").Options);

    private readonly IOptions<LocalConfig> _config = Options.Create(new LocalConfig
    {
        Locations = new List<Location> { new() { Name = "far", DisplayName = "Far", Disabled = false } }
    });

    private SimulatedRemoteJob NewJob(bool overlap) => new(_config, _context) { Overlap = overlap };

    private async Task<(JobDataLocation Location, SimulatedRemoteJob Job)> Run(SimulatedRemoteJob job)
    {
        await job.BaseRun();
        var location = await _context.JobLocations.SingleAsync(l => l.InternalJobName == job.InternalName);
        return (location, job);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task WorkerClockBehind_TimeBeforeItsOwnProbeWasSent_IsNotUsed(bool overlap)
    {
        // The worker is 100ms behind. Its time for the first probe (300ms round trip) still falls
        // inside that probe's window. Its time for the second (100ms round trip), which sees the
        // change, is 50ms before we sent it: after the run started, so only the probe's own window
        // shows it is wrong. Taking it would report the change before the probe that found it went out.
        var job = NewJob(overlap);
        job.ClockSkew = TimeSpan.FromMilliseconds(-100);
        job.Script.Add((TimeSpan.FromMilliseconds(300), false));
        job.Script.Add((TimeSpan.FromMilliseconds(100), true));

        var (location, _) = await Run(job);

        Assert.Equal(Status.STATUS_DEPLOYED, location.CurrentRunStatus);
        // Our clock at the reply: 200ms overlapped (sent at 100ms), 400ms sequential. The worker's
        // time would have been 50ms and 250ms.
        Assert.InRange(location.CurrentRunLengthMs!.Value, overlap ? 180UL : 380UL, 1500UL);
    }

    [Fact]
    public async Task Sequential_FarLocation_ProbesOncePerRoundTrip()
    {
        var (location, job) = await Run(NewJob(overlap: false));

        Assert.Equal(Status.STATUS_DEPLOYED, location.CurrentRunStatus);
        Assert.Equal(1, job.MaxConcurrent);
        // 300ms round trips for ~1.3s: a handful of probes, the gap the overlap mode closes.
        Assert.InRange(job.ProbesSent, 3, 6);
    }

    [Fact]
    public async Task Overlapped_FarLocation_ProbesOnTheBackoffSchedule()
    {
        var (location, job) = await Run(NewJob(overlap: true));

        Assert.Equal(Status.STATUS_DEPLOYED, location.CurrentRunStatus);
        // 100ms backoff for the first 2s: about one probe per 100ms despite 300ms round trips.
        Assert.InRange(job.ProbesSent, 9, 20);
        Assert.InRange(job.MaxConcurrent, 2, BasePropagationJob.MaxOverlappedProbes);
    }

    [Fact]
    public async Task Overlapped_ReportsWithinOneProbeIntervalOfTheChange()
    {
        var sequential = (await Run(NewJob(overlap: false))).Location.CurrentRunLengthMs!.Value;
        var overlapped = (await Run(NewJob(overlap: true))).Location.CurrentRunLengthMs!.Value;

        // The change is visible from 1000ms. Probing once per 300ms round trip can report up to ~300ms
        // late; probing every 100ms, at most ~100ms (plus scheduling slack). A single sequential run can
        // still land close by luck of phase, so the two are not compared with each other.
        Assert.InRange(overlapped, 1000UL, 1180UL);
        Assert.InRange(sequential, 1000UL, 1400UL);
    }

    [Fact]
    public async Task Overlapped_NeverMoreThanTheCapInFlight()
    {
        var job = NewJob(overlap: true);
        job.RoundTrip = TimeSpan.FromSeconds(1);
        job.VisibleAfter = TimeSpan.FromMilliseconds(1500);

        var (location, _) = await Run(job);

        Assert.Equal(Status.STATUS_DEPLOYED, location.CurrentRunStatus);
        Assert.Equal(BasePropagationJob.MaxOverlappedProbes, job.MaxConcurrent);
    }

    [Fact]
    public async Task Overlapped_EarlierProbeThatAnswersLate_StillWins()
    {
        var job = NewJob(overlap: true);
        // Probe 0 sees the change but its reply is slow; probe 1, sent ~100ms later, also sees it and
        // answers first. The location must report probe 0's earlier worker time.
        job.Script.Add((TimeSpan.FromMilliseconds(900), true));
        job.Script.Add((TimeSpan.FromMilliseconds(50), true));

        var (location, _) = await Run(job);

        Assert.Equal(Status.STATUS_DEPLOYED, location.CurrentRunStatus);
        var earliest = job.DoneResultTimes.Min();
        Assert.Equal((ulong)(earliest - job.ConfirmedUpdateUtc).TotalMilliseconds, location.CurrentRunLengthMs);
        Assert.True(location.CurrentRunLengthMs < 600, $"reported {location.CurrentRunLengthMs}ms, the late probe's time is ~450ms");
    }

    [Fact]
    public async Task Overlapped_LiveLength_IsNotHeldByThePreviousRun()
    {
        // The previous run left a long length behind; BaseRun does not reset it.
        _context.JobLocations.Add(new JobDataLocation
        {
            JobName = "Simulated Remote Job", InternalJobName = "simulated-remote", LocationName = "far",
            CurrentRunLengthMs = 999_999, CurrentRunStatus = Status.STATUS_DEPLOYED,
        });
        await _context.SaveChangesAsync();

        var (location, job) = await Run(NewJob(overlap: true));

        Assert.Equal(Status.STATUS_DEPLOYED, location.CurrentRunStatus);
        Assert.Equal(999_999UL, location.LastRunLengthMs);
        // Once undeployed replies come back (a 300ms round trip in), the live length is this run's.
        var later = job.LiveLengths.Skip(5).ToList();
        Assert.NotEmpty(later);
        Assert.All(later, ms => Assert.True(ms < 5_000, $"live length {ms}ms is still the previous run's"));
    }

    [Fact]
    public async Task Overlapped_StuckOlderProbe_DoesNotHoldAConfirmedResult()
    {
        var job = NewJob(overlap: true);
        // Probe 0 never comes back in time; probe 1 sees the change ~100ms later.
        job.Script.Add((TimeSpan.FromSeconds(60), false));
        job.Script.Add((TimeSpan.FromMilliseconds(50), true));

        var timer = System.Diagnostics.Stopwatch.StartNew();
        var (location, _) = await Run(job);

        Assert.Equal(Status.STATUS_DEPLOYED, location.CurrentRunStatus);
        Assert.True(timer.Elapsed < BasePropagationJob.OlderProbesGrace + TimeSpan.FromSeconds(3),
            $"took {timer.Elapsed}, the stuck probe held the location past the grace period");
    }

    [Fact]
    public async Task Overlapped_ErroredProbe_FailsTheLocationLikeSequential()
    {
        var job = new ErroringOverlapJob(_config, _context) { Overlap = true };

        var (location, _) = await Run(job);

        Assert.Equal(Status.STATUS_ERRORED, location.CurrentRunStatus);
    }

    private sealed class ErroringOverlapJob : SimulatedRemoteJob
    {
        public ErroringOverlapJob(IOptions<LocalConfig> config, ActionDelayDatabaseContext context) : base(config, context) { }

        public override async Task<RunLocationResult> RunLocation(Location location, CancellationToken token)
        {
            await Task.Delay(200, token);
            return new RunLocationResult("Failed", null, -1);
        }
    }

    public void Dispose()
    {
        _context.Database.EnsureDeleted();
        _context.Dispose();
    }
}
