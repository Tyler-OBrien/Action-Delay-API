using Action_Delay_API_Core.Models.Database.Postgres;
using Microsoft.EntityFrameworkCore;

namespace Action_Delay_API_Core.Jobs;

/// <summary>
/// The Postgres rows of one job type and their locations, loaded once per run and found by name.
/// </summary>
/// <remarks>
/// A run has thousands of results. Looking each one up through the DbContext costs a query, and
/// <c>DbSet.Local</c> compares every loaded row for changes on every call: 13 s of processor time a minute
/// for the download tests.
/// </remarks>
public sealed class StoredRows
{
    private readonly ActionDelayDatabaseContext _db;
    private readonly string _jobType;
    private readonly Dictionary<string, JobData> _jobs;
    private readonly Dictionary<(string Job, string Location), JobDataLocation> _locations;

    private StoredRows(ActionDelayDatabaseContext db, string jobType, List<JobData> jobs, List<JobDataLocation> locations)
    {
        _db = db;
        _jobType = jobType;
        _jobs = jobs.ToDictionary(job => job.InternalJobName);
        _locations = locations.ToDictionary(location => (location.InternalJobName, location.LocationName));
    }

    public static async Task<StoredRows> Load(ActionDelayDatabaseContext db, string jobType)
    {
        var jobs = await db.JobData.AsTracking().Where(job => job.JobType == jobType).ToListAsync();
        var names = jobs.Select(job => job.InternalJobName).ToList();
        var locations = await db.JobLocations.AsTracking().Where(location => names.Contains(location.InternalJobName)).ToListAsync();
        return new StoredRows(db, jobType, jobs, locations);
    }

    /// <summary>Stores a job's new run: the current one becomes "last run". Adds the row if there is none yet.</summary>
    public async Task<JobData> NextRun(string jobName, string description, DateTime? runTime, ulong? runLengthMs, string? status)
    {
        // The query is for a row that was stored under another job type
        if (_jobs.TryGetValue(jobName, out var job) == false)
            job = await _db.JobData.AsTracking().FirstOrDefaultAsync(row => row.InternalJobName == jobName);

        if (job == null)
        {
            job = new JobData { JobName = jobName, InternalJobName = jobName, JobType = _jobType, JobDescription = description };
            _db.JobData.Add(job);
        }
        else
        {
            job.LastRunStatus = job.CurrentRunStatus;
            job.LastRunLengthMs = job.CurrentRunLengthMs;
            job.LastRunTime = job.CurrentRunTime;
        }

        job.CurrentRunTime = runTime;
        job.CurrentRunLengthMs = runLengthMs;
        job.CurrentRunStatus = status;
        return _jobs[jobName] = job;
    }

    /// <summary>The same for a job at one location.</summary>
    public async Task<JobDataLocation> NextRunAt(string locationName, string jobName, DateTime? runTime, ulong? runLengthMs, string? status)
    {
        var key = (jobName, locationName);
        if (_locations.TryGetValue(key, out var location) == false)
            location = await _db.JobLocations.AsTracking().FirstOrDefaultAsync(row => row.InternalJobName == jobName && row.LocationName == locationName);

        if (location == null)
        {
            location = new JobDataLocation { JobName = jobName, InternalJobName = jobName, LocationName = locationName };
            _db.JobLocations.Add(location);
        }
        else
        {
            location.LastRunStatus = location.CurrentRunStatus;
            location.LastRunLengthMs = location.CurrentRunLengthMs;
            location.LastRunTime = location.CurrentRunTime;
        }

        location.CurrentRunTime = runTime;
        location.CurrentRunLengthMs = runLengthMs;
        location.CurrentRunStatus = status;
        return _locations[key] = location;
    }
}
