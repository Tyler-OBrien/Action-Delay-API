using Action_Delay_API_Core.Models.Database.Postgres;
using Action_Delay_API_Core.Models.Jobs;
using Action_Delay_API_Core.Models.Local;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.Options;
using Xunit;

namespace Action_Delay_API_Core_Tests.Jobs.PropogationJobs;

public class SaveProgressTests
{
    private class CountSaves : SaveChangesInterceptor
    {
        public int Count;
        public override ValueTask<int> SavedChangesAsync(SaveChangesCompletedEventData data, int result, CancellationToken token = default)
        {
            if (result > 0) Interlocked.Increment(ref Count);
            return new(result);
        }
    }

    [Fact]
    public async Task Progress_IsSavedOnceASecond_AndTheResultAlways()
    {
        var saves = new CountSaves();
        var options = new DbContextOptionsBuilder<ActionDelayDatabaseContext>().UseInMemoryDatabase($"SaveDb_{Guid.NewGuid()}").AddInterceptors(saves).Options;
        await using var context = new ActionDelayDatabaseContext(options);
        var job = new SimulatedRemoteJob(Options.Create(new LocalConfig
        {
            Locations = new List<Location> { new() { Name = "far", DisplayName = "Far", Disabled = false } }
        }), context) { Overlap = true, RoundTrip = TimeSpan.FromMilliseconds(50), VisibleAfter = TimeSpan.FromMilliseconds(2500) };

        var run = job.BaseRun();
        await Task.Delay(1500);
        await using (var live = new ActionDelayDatabaseContext(options))
            Assert.Equal(Status.STATUS_UNDEPLOYED, (await live.JobLocations.SingleAsync()).CurrentRunStatus);
        await run;

        // About 25 probes: three or four progress saves, next to the ones at the start and the end of a run
        Assert.InRange(job.ProbesSent, 15, 60);
        Assert.InRange(saves.Count, 4, 10);
        var atTheEnd = saves.Count;
        await using var after = new ActionDelayDatabaseContext(options);
        var place = await after.JobLocations.SingleAsync();
        Assert.Equal(Status.STATUS_DEPLOYED, place.CurrentRunStatus);
        Assert.InRange(place.CurrentRunLengthMs!.Value, 2500UL, 3200UL);
        Assert.Equal(Status.STATUS_DEPLOYED, (await after.JobData.SingleAsync()).CurrentRunStatus);

        await Task.Delay(1200);
        Assert.Equal(atTheEnd, saves.Count); // a save that was still planned doesn't come after the run
    }
}
