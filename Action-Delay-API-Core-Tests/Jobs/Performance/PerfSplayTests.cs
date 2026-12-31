using Action_Delay_API_Core.Jobs.Performance;
using Action_Delay_API_Core.Models.Local;
using Xunit;

namespace Action_Delay_API_Core_Tests.Jobs.Performance;

/// <summary>
/// Perf probes used to go out in a burst at one second of the minute. PerfSplay spreads every probe
/// across all four perf lists evenly over the window, so the overall request rate is flat.
/// </summary>
public class PerfSplayTests
{
    private static readonly List<Location> Locations = new()
    {
        new() { Name = "AMS", Disabled = false },
        new() { Name = "IAD", Disabled = false },
        new() { Name = "SIN", Disabled = false },
        new() { Name = "SJC", Disabled = false },
        new() { Name = "OFF", Disabled = true },
    };

    private static PerfConfig Config(int? window = null) => new()
    {
        SplayWindowSeconds = window,
        BasicDownloadJobList = new()
        {
            new() { Name = "download-all" },
            new() { Name = "download-repeat", CountOfRequests = 5 },
            new() { Name = "download-coldstart", DisableSplay = true },
        },
        S3DownloadJobs = new() { new() { Name = "s3-download", AllowedEdgeLocations = new[] { "ams", "sin" } } },
        UploadJobs = new() { new() { Name = "upload", AllowedEdgeLocations = new[] { "IAD" } } },
        S3Jobs = new() { new() { Name = "s3-upload", AllowedEdgeLocations = new[] { "SJC", "OFF" } } },
    };

    [Fact]
    public void EveryProbeGetsItsOwnEvenlySpacedSlot()
    {
        var offsets = PerfSplay.BuildOffsets(Config(), Locations);

        // 4 locations x (1 + 5) download probes, 2 S3 downloads, 1 upload, 1 S3 upload (OFF is disabled).
        Assert.Equal(4 * 6 + 2 + 1 + 1, offsets.Count);

        var sorted = offsets.Values.OrderBy(offset => offset).ToList();
        var spacing = TimeSpan.FromSeconds(45) / offsets.Count;
        Assert.Equal(TimeSpan.Zero, sorted[0]);
        for (int k = 1; k < sorted.Count; k++)
            Assert.Equal(spacing.TotalMilliseconds, (sorted[k] - sorted[k - 1]).TotalMilliseconds, 3);
        Assert.True(sorted[^1] < TimeSpan.FromSeconds(45));
    }

    [Theory]
    [InlineData(null, 7, true)]
    [InlineData(10, 20, true)]
    [InlineData(10, 25, false)]
    public void ATestWithAnIntervalRunsOnlyInItsMinutes(int? every, int minute, bool due) =>
        Assert.Equal(due, new DownloadJobGeneric { RunEveryMinutes = every }.IsDue(new DateTime(2027, 1, 1, 12, minute, 1, DateTimeKind.Utc)));

    [Fact]
    public void RepeatedRequestsAreSpreadAcrossTheWindow()
    {
        var offsets = PerfSplay.BuildOffsets(Config(), Locations);

        var repeats = Enumerable.Range(0, 5)
            .Select(i => offsets[(PerfSplay.KindDownload, "download-repeat", "IAD", i)])
            .ToList();

        // Roughly a fifth of the window apart; slots are handed out by rank, so small configs wobble a bit.
        Assert.Equal(repeats.OrderBy(offset => offset), repeats);
        for (int i = 1; i < repeats.Count; i++)
            Assert.InRange((repeats[i] - repeats[i - 1]).TotalSeconds, 45.0 / 5 * 0.5, 45.0 / 5 * 1.5);
    }

    [Fact]
    public void NoLocationGetsItsProbesBunchedTogether()
    {
        var offsets = PerfSplay.BuildOffsets(Config(), Locations);

        foreach (var location in Locations.Where(location => !location.Disabled))
        {
            var mine = offsets.Where(kvp => kvp.Key.location == location.Name)
                .Select(kvp => kvp.Value).OrderBy(offset => offset).ToList();
            for (int k = 1; k < mine.Count; k++)
                Assert.True(mine[k] - mine[k - 1] > TimeSpan.FromSeconds(1),
                    $"{location.Name} has probes {mine[k - 1]} and {mine[k]} too close together");
        }
    }

    [Fact]
    public void OptedOutJobsAndDisabledLocationsAreNotScheduled()
    {
        var offsets = PerfSplay.BuildOffsets(Config(), Locations);

        Assert.DoesNotContain(offsets.Keys, key => key.job == "download-coldstart");
        Assert.DoesNotContain(offsets.Keys, key => key.location == "OFF");
    }

    [Fact]
    public void ATestWithAStartSecondAsksOneLocationPerSecondAndMovesNoOtherTest()
    {
        var config = Config();
        config.BasicDownloadJobList.Add(new() { Name = "aws", StartSecond = 20 });

        var offsets = PerfSplay.BuildOffsets(config, Locations);

        Assert.Equal(new[] { 20d, 21, 22, 23 }, offsets.Where(offset => offset.Key.job == "aws").Select(offset => offset.Value.TotalSeconds).Order());
        Assert.Equal(PerfSplay.BuildOffsets(Config(), Locations), offsets.Where(offset => offset.Key.job != "aws").ToDictionary());
    }

    [Fact]
    public void S3TestsCanHaveAStartSecondToo()
    {
        var config = Config();
        config.S3DownloadJobs[0].StartSecond = 10;
        config.S3Jobs[0].StartSecond = 30;

        var offsets = PerfSplay.BuildOffsets(config, Locations);

        Assert.Equal(new[] { 10d, 11 }, offsets.Where(offset => offset.Key.job == "s3-download").Select(offset => offset.Value.TotalSeconds).Order());
        Assert.Equal(new[] { 30d }, offsets.Where(offset => offset.Key.job == "s3-upload").Select(offset => offset.Value.TotalSeconds));
    }

    [Fact]
    public void OffsetsAreDeterministic()
    {
        Assert.Equal(PerfSplay.BuildOffsets(Config(), Locations), PerfSplay.BuildOffsets(Config(), Locations));
    }

    [Fact]
    public void ZeroWindowFiresEverythingImmediately()
    {
        var now = new DateTime(2026, 9, 22, 12, 0, 0, DateTimeKind.Utc);
        var schedule = new PerfSplaySchedule(Config(window: 0), Locations, now);

        Assert.Equal(now, schedule.SlotFor(PerfSplay.KindDownload, "download-all", "SIN"));
        Assert.Equal(now, schedule.SlotFor(PerfSplay.KindDownload, "download-repeat", "SIN", 4));
    }

    [Fact]
    public void OptedOutProbesFireAtRunStart()
    {
        var now = new DateTime(2026, 9, 22, 12, 0, 0, DateTimeKind.Utc);
        var schedule = new PerfSplaySchedule(Config(), Locations, now);

        Assert.Equal(now, schedule.SlotFor(PerfSplay.KindDownload, "download-coldstart", "SIN"));
    }

    [Fact]
    public void LateRunSqueezesIntoWhatIsLeftOfTheWindow()
    {
        var onTime = new DateTime(2026, 9, 22, 12, 0, 0, DateTimeKind.Utc);
        var late = onTime.AddSeconds(30);
        var offsets = PerfSplay.BuildOffsets(Config(), Locations);
        var lastKey = offsets.MaxBy(kvp => kvp.Value).Key;

        var onTimeSlot = new PerfSplaySchedule(Config(), Locations, onTime)
            .SlotFor(lastKey.kind, lastKey.job, lastKey.location, lastKey.index);
        var lateSlot = new PerfSplaySchedule(Config(), Locations, late)
            .SlotFor(lastKey.kind, lastKey.job, lastKey.location, lastKey.index);

        Assert.Equal(onTime + offsets[lastKey], onTimeSlot);
        // Still finishes by second 45 of the same minute, so the next run starts on time.
        Assert.True(lateSlot < onTime.AddSeconds(45));
        Assert.True(lateSlot > late);
    }
}
