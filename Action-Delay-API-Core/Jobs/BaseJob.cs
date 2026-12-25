using Action_Delay_API_Core.Broker;
using Action_Delay_API_Core.Models.Database.Clickhouse;
using Action_Delay_API_Core.Models.Database.Postgres;
using Action_Delay_API_Core.Models.Errors;
using Action_Delay_API_Core.Models.Jobs;
using Action_Delay_API_Core.Models.Local;
using Action_Delay_API_Core.Models.Services;
using GraphQL;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using Action_Delay_API_Core.Services;
using Action_Delay_API_Core.Services.Locations;
using Polly;


public class Status
{
    public const string STATUS_UNDEPLOYED = "Undeployed";
    public const string STATUS_DEPLOYED = "Deployed";
    public const string STATUS_PENDING = "Pending";
    public const string STATUS_ERRORED = "Errored";
    public const string STATUS_API_ERROR = "API_Error";
}

public abstract class BaseJob
{
    internal readonly LocalConfig _config;
    internal readonly ILogger _logger;
    internal readonly IClickHouseService _clickHouseService;
    internal readonly ActionDelayDatabaseContext _dbContext;
    internal readonly IQueue _queue;
    internal readonly ILocationProvider _locationProvider;



    protected BaseJob(IOptions<LocalConfig> config, ILogger<BaseJob> logger, IClickHouseService clickhouseService, ActionDelayDatabaseContext context, IQueue queue, ILocationProvider locationProvider)
    {
        _config = config.Value;
        _logger = logger;
        _clickHouseService = clickhouseService;
        _dbContext = context;
        _queue = queue;
        _locationProvider = locationProvider;
    }

    /// <summary>
    /// The roster this run is working against. Captured once per run so a mid-run refresh cannot swap
    /// Location instances underneath BasePropagationJob's dictionaries, which key on object identity,
    /// or move the completion thresholds after locations have already reported.
    /// </summary>
    protected IReadOnlyList<Location> RunLocations { get; private set; } = Array.Empty<Location>();

    protected int RunLocationCount { get; private set; }

    protected void CaptureLocationSnapshot()
    {
        RunLocations = _locationProvider.GetEnabledLocations();
        RunLocationCount = RunLocations.Count;
    }

    public DateTime ConfirmedUpdateUtc { get; set; }

    public JobData JobData { get; set; }

    /// <summary>
    /// What this run concluded, for the <c>outcome</c> column on <c>job_runs</c>.
    /// </summary>
    /// <remarks>
    /// <c>CurrentRunStatus</c> writes "Errored" for three unrelated things: our API call threw, our
    /// probes broke, and fewer than 75% of locations reported success. This separates them without
    /// disturbing the status value that the dashboards read.
    /// </remarks>
    public RunOutcome JobRunOutcome { get; set; } = RunOutcome.None;

    /// <summary>
    /// The value for the <c>outcome</c> column: what the run concluded, or <paramref name="fallback"/>
    /// when nothing assigned one.
    /// </summary>
    /// <remarks>
    /// Four emission sites share this, across this class and <c>BasePropagationJob</c>. They have to
    /// agree, because <see cref="RunOutcome.Unknown"/> is defined to mean "a call site was missed" -
    /// a site drifting into emitting it for a run that merely took a path with no outcome assigned
    /// would report a code defect that is not there.
    /// </remarks>
    protected string ResolveEmittedOutcome(RunOutcome fallback) =>
        (JobRunOutcome == RunOutcome.None ? fallback : JobRunOutcome).ToColumnValue();

    /// <summary>
    /// The fallback for a run that reached its normal emission point without recording an outcome.
    /// Only the assignments inside the threshold blocks set one, and those are gated on the run still
    /// being Undeployed, so a run can legitimately arrive here having skipped them.
    /// </summary>
    protected RunOutcome CompletedRunFallback =>
        JobData.CurrentRunStatus == Status.STATUS_DEPLOYED ? RunOutcome.Deployed : RunOutcome.Unknown;


    public abstract string Name { get; }

    public abstract string InternalName { get; }
    public abstract string JobType { get; }
    public abstract string JobDescription { get; }


    public abstract int TargetExecutionSecond { get; }

    /// <summary>Minutes between runs, aligned to the clock: 5 runs at :00, :05, :10. More than 1 for jobs billed per run or per probe.</summary>
    public virtual int RunEveryMinutes => 1;

    /// <summary>The first slot after <paramref name="nowUtc"/>.</summary>
    public DateTime NextRunAfter(DateTime nowUtc)
    {
        var interval = TimeSpan.FromMinutes(Math.Max(1, RunEveryMinutes));
        var slot = new DateTime(nowUtc.Ticks - nowUtc.Ticks % interval.Ticks, nowUtc.Kind).AddSeconds(TargetExecutionSecond);
        return slot > nowUtc ? slot : slot + interval;
    }

    public abstract bool Enabled { get; }

    public RateLimitedEventLogger RateLimitedEventLogger { get; } =  new RateLimitedEventLogger();



    public virtual async Task TrySave(bool force)
    {
        try
        {

            foreach (var entry in _dbContext.ChangeTracker.Entries()
                         .Where(e => e.State == EntityState.Modified))
            {
                entry.Property("LastEditDate").CurrentValue = DateTime.UtcNow;
                entry.Property("LastEditDate").IsModified = true;
            }

        }
        catch (Exception ex)
        {
            SentrySdk.CaptureException(ex);
        }
        await _dbContext.SaveChangesAsync();
    }

    public virtual async Task BaseRun()
    {
        using var scope = _logger.BeginScope(Name);
        using var sentryScope = SentrySdk.PushScope();
        var transaction = SentrySdk.StartTransaction(Name, "Job");
        SentrySdk.ConfigureScope(scope => scope.Transaction = transaction);
        SentrySdk.AddBreadcrumb($"Starting Job {Name}");
        try
        {
            var cancellationTokenSource = new CancellationTokenSource();
            // Pre-init job and locations in database
            _logger.LogInformation($"Trying to find job {Name} in dbContext {_dbContext.ContextId}");
            JobData = await _dbContext.JobData.AsTracking().FirstOrDefaultAsync(job => job.InternalJobName == InternalName);
            if (JobData == null)
            {
                var newJobData = new JobData()
                {
                    JobName = Name,
                    InternalJobName = InternalName,
                    JobType = JobType,
                    JobDescription = JobDescription
                };
                _dbContext.JobData.Add(newJobData);
                await TrySave(true);
                JobData = await _dbContext.JobData.AsTracking().FirstAsync(job => job.InternalJobName == InternalName);
            }
            else
            {
                JobData.LastRunStatus = JobData.CurrentRunStatus;
                JobData.LastRunLengthMs = JobData.CurrentRunLengthMs;
                JobData.LastRunTime = JobData.CurrentRunTime;
            }

            JobData.JobType = JobType;
            JobData.JobDescription = JobDescription;

            JobData.CurrentRunStatus = Status.STATUS_PENDING;
            JobData.CurrentRunLengthMs = null;
            JobData.CurrentRunTime = DateTime.UtcNow;
            SentrySdk.AddBreadcrumb($"Got Job Data: {JobData.CurrentRunStatus}");

            // Execute the action for this Job
            try
            {
                await RunAction();
            }
            catch (CustomAPIError ex)
            {
                _logger.LogWarning(ex, "Run for {jobName} failed due to API Issues: {err}", this.Name, ex.Message);
                this.JobData.CurrentRunStatus = Status.STATUS_API_ERROR;
                JobRunOutcome = RunOutcome.ApiError;
                await InsertRunFailure(Status.STATUS_API_ERROR, ex);
                throw;
            }
            catch (Exception)
            {
                this.JobData.CurrentRunStatus = Status.STATUS_ERRORED;
                JobRunOutcome = RunOutcome.JobError;
                await InsertRunFailure(Status.STATUS_ERRORED, null);
                throw;
            }

        }
        finally
        {
            await TrySave(true);
            // await _queue.DisposeAsync();
            transaction.Finish();
        }
    }

    public abstract Task RunAction();



    public async Task InsertRunResult(CustomAPIError? customApiError = null)
    {
        try
        {
            if (customApiError != null)
                await InsertTrackedError(_dbContext, customApiError, JobType, _logger);
            await _clickHouseService.InsertRun(
                new ClickhouseJobRun()
                {
                    JobName = JobData.InternalJobName,
                    RunStatus = JobData.CurrentRunStatus!,
                    RunLength = JobData.CurrentRunLengthMs ?? 0,
                    RunTime = JobData.CurrentRunTime ?? DateTime.UtcNow,
                    ResponseLatency = (uint)(JobData.APIResponseTimeUtc ?? 0),
                    Outcome = ResolveEmittedOutcome(CompletedRunFallback)
                }, new List<ClickhouseJobLocationRun>(), ClickhouseAPIError.CreateFromCustomError(this.InternalName, customApiError));
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "{jobName}: Error inserting run result", Name);
        }
        try
        {
            await TrySave(true);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "{jobName}: Error inserting run result", Name);
        }
    }

    public static Task InsertTrackedError(ActionDelayDatabaseContext context, CustomAPIError error,
        string firstService, ILogger logger)
    {

        var clickhouseApiError = new ClickhouseAPIError()
        {
            ErrorType = String.IsNullOrWhiteSpace(error.WorkerStatusCode)
                ? error.StatusCode.ToString()
                : error.WorkerStatusCode,
            ErrorDescription = error.SimpleErrorMessage ?? error.Message ?? string.Empty
        };
        clickhouseApiError.ErrorHash = ClickhouseAPIError.Sha256Hash(clickhouseApiError.ErrorDescription, clickhouseApiError.ErrorType);
        return InsertTrackedError(context, clickhouseApiError, firstService, logger);
    }

    public static async Task InsertTrackedError(ActionDelayDatabaseContext context, IClickhouseError error, string firstService, ILogger logger)
    {
        try
        {

            var tryGetError = await context.JobErrors.AnyAsync(existingError =>
                existingError.ErrorHash == error.ErrorHash );
            if (tryGetError == false)
            {
                var newError = new JobError()
                {
                    ErrorDescription = error.ErrorDescription,
                    ErrorHash = error.ErrorHash,
                    ErrorType = error.ErrorType,
                    FirstSeen = DateTime.UtcNow,
                    FirstService = firstService
                };
                context.JobErrors.Add(newError);

                try
                {
                    foreach (var entry in context.ChangeTracker.Entries()
                                 .Where(e => e.State == EntityState.Modified))
                    {
                        entry.Property("LastEditDate").CurrentValue = DateTime.UtcNow;
                        entry.Property("LastEditDate").IsModified = true;
                    }
                }
                catch (Exception ex)
                {
                    SentrySdk.CaptureException(ex);
                }

                await context.SaveChangesAsync();
            }
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "{jobName}: Error inserting run failure into db", firstService);
        }
    }

    public static async Task InsertTrackedErrors(ActionDelayDatabaseContext context, IEnumerable<IClickhouseError> errors, string firstService, ILogger logger)
    {
        try
        {
            List<string> errorHashes = new List<string>(errors.Select(error => error.ErrorHash));

            var tryGetError = await context.JobErrors.Where(existingError =>
                errorHashes.Contains(existingError.ErrorHash)).Select(existingError => existingError.ErrorHash).ToListAsync();

            var errorsNotFound = errors.ExceptBy(tryGetError, error => error.ErrorHash).ToList();
            foreach (var error in errorsNotFound)
            {
                var newError = new JobError()
                {
                    ErrorDescription = error.ErrorDescription,
                    ErrorHash = error.ErrorHash,
                    ErrorType = error.ErrorType,
                    FirstSeen = DateTime.UtcNow,
                    FirstService = firstService
                };
                context.JobErrors.Add(newError);
            }


            if (errorsNotFound.Any())
            {
                try
                {

                    foreach (var entry in context.ChangeTracker.Entries()
                                 .Where(e => e.State == EntityState.Modified))
                    {
                        entry.Property("LastEditDate").CurrentValue = DateTime.UtcNow;
                        entry.Property("LastEditDate").IsModified = true;
                    }
                }
                catch (Exception ex)
                {
                    SentrySdk.CaptureException(ex);
                    logger.LogError(ex, "Error updating LastEditDate");
                }
                await context.SaveChangesAsync();
            }

        }
        catch (Exception ex)
        {
            logger.LogError(ex, "{jobName}: Error inserting run failure into db", firstService);
        }
    }

    /// <summary>
    /// True once this run has been written out as a failure. The scheduler's retry exists for
    /// failures that left no record (database or connection trouble); retrying a recorded one would
    /// write the same scheduled run several times and call the provider's API again.
    /// </summary>
    public bool RunFailureRecorded { get; protected set; }

    public async Task InsertRunFailure(string errorCause, CustomAPIError? customApiError)
    {
        RunFailureRecorded = true;
        try
        {
            if (customApiError != null)
                await InsertTrackedError(_dbContext, customApiError, JobType, _logger);
            await _clickHouseService.InsertRun(
                new ClickhouseJobRun()
                {
                    JobName = JobData.InternalJobName,
                    RunStatus = JobData.CurrentRunStatus ?? errorCause,
                    RunLength = JobData.CurrentRunLengthMs ?? 0,
                    RunTime = JobData.CurrentRunTime ?? DateTime.UtcNow,
                    ResponseLatency = (uint)(JobData.APIResponseTimeUtc ?? 0),
                    Outcome = ResolveEmittedOutcome(RunOutcome.JobError)
                }, new List<ClickhouseJobLocationRun>(), ClickhouseAPIError.CreateFromCustomError(this.InternalName, customApiError));
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "{jobName}: Error inserting run failure for error cause: {errorCause}", Name, errorCause);
        }
        try
        {
            await TrySave(true);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "{jobName}: Error saving run status, failure for error cause: {errorCause}", Name, errorCause);
        }
    }


}