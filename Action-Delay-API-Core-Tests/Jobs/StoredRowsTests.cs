using Action_Delay_API_Core.Jobs;
using Action_Delay_API_Core.Models.Database.Postgres;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Action_Delay_API_Core_Tests.Jobs;

public class StoredRowsTests : IDisposable
{
    private static readonly DateTime Earlier = new(2026, 12, 29, 1, 0, 0, DateTimeKind.Utc), Now = Earlier.AddMinutes(1);

    private readonly string _database = $"StoredRowsDb_{Guid.NewGuid()}";
    private readonly ActionDelayDatabaseContext _context;

    public StoredRowsTests()
    {
        using (var before = Open())
        {
            // The second is one of ours that was stored under another type
            foreach (var (name, type) in new[] { ("download", "Perf"), ("moved", "Old") })
            {
                before.JobData.Add(new JobData { JobName = name, InternalJobName = name, JobType = type, JobDescription = "", CurrentRunStatus = "Deployed", CurrentRunLengthMs = 10, CurrentRunTime = Earlier });
                before.JobLocations.Add(new JobDataLocation { JobName = name, InternalJobName = name, LocationName = "ams", CurrentRunStatus = "Deployed", CurrentRunLengthMs = 10, CurrentRunTime = Earlier });
            }
            before.SaveChanges();
        }
        _context = Open();
    }

    private ActionDelayDatabaseContext Open() => new(new DbContextOptionsBuilder<ActionDelayDatabaseContext>().UseInMemoryDatabase(_database).Options);

    [Theory]
    [InlineData("download")]
    [InlineData("moved")]
    public async Task KnownRow_CurrentRunBecomesLastRun(string job)
    {
        var stored = await StoredRows.Load(_context, "Perf");
        await stored.NextRun(job, "new", Now, 20, "Errored");
        await stored.NextRunAt("ams", job, Now, 25, "Errored");
        await _context.SaveChangesAsync();

        using var after = Open();
        var row = await after.JobData.SingleAsync(r => r.InternalJobName == job);
        Assert.Equal((Earlier, 10UL, "Deployed"), (row.LastRunTime!.Value, row.LastRunLengthMs!.Value, row.LastRunStatus));
        Assert.Equal((Now, 20UL, "Errored"), (row.CurrentRunTime!.Value, row.CurrentRunLengthMs!.Value, row.CurrentRunStatus));
        var place = await after.JobLocations.SingleAsync(r => r.InternalJobName == job);
        Assert.Equal((10UL, 25UL), (place.LastRunLengthMs!.Value, place.CurrentRunLengthMs!.Value));
    }

    [Fact]
    public async Task NewRow_IsAddedOnce_EvenWithSeveralResults()
    {
        var stored = await StoredRows.Load(_context, "Perf");
        await stored.NextRun("new", "New Test", Now, 1, "Deployed");
        await stored.NextRunAt("ams", "new", Now, 1, "Deployed");
        await stored.NextRunAt("ams", "new", Now, 2, "Deployed");
        await _context.SaveChangesAsync();

        using var after = Open();
        Assert.Equal(("Perf", "New Test"), await after.JobData.Where(r => r.InternalJobName == "new").Select(r => ValueTuple.Create(r.JobType, r.JobDescription)).SingleAsync());
        var place = await after.JobLocations.SingleAsync(r => r.InternalJobName == "new");
        Assert.Equal((1UL, 2UL), (place.LastRunLengthMs!.Value, place.CurrentRunLengthMs!.Value));
    }

    public void Dispose() => _context.Dispose();
}
