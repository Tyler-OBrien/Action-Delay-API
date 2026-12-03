using Action_Delay_API_Core.Models.Jobs;
using Action_Delay_API_Core.Services.Locations;
using System.Net;
using System.Security.Cryptography;
using Action_Delay_API_Core.Models.Database.Clickhouse;
using Action_Delay_API_Core.Models.Database.Postgres;
using Action_Delay_API_Core.Models.Errors;
using Action_Delay_API_Core.Models.Local;
using Action_Delay_API_Core.Models.NATS.Requests;
using Action_Delay_API_Core.Models.Services;
using FluentResults;
using Microsoft.Extensions.Options;
using Action_Delay_API_Core.Extensions;
using Action_Delay_API_Core.Models.NATS;
using Action_Delay_API_Core.Models.NATS.Responses;
using Microsoft.EntityFrameworkCore;
using System.Collections.Concurrent;

namespace Action_Delay_API_Core.Jobs.Performance
{
    public class GenericUploadBaseJob : BaseJob
    {
        public GenericUploadBaseJob(IOptions<LocalConfig> config,
            ILogger<GenericUploadBaseJob> logger, IClickHouseService clickhouseService,
            ActionDelayDatabaseContext context, IQueue queue, ILocationProvider locationProvider) : base(config, logger, clickhouseService,
            context, queue, locationProvider)
        {
        }




        public override string Name => "PerfBaseUploadJob";
        public override string InternalName => "PerfBaseUploadJob";

        public override string JobType => "Perf";

        public override string JobDescription => "Generic Perf Job";
        public override int TargetExecutionSecond => 0;

        public override bool Enabled => _config.PerfConfig != null &&
                                        (_config.PerfConfig.Enabled.HasValue == false || _config.PerfConfig is
                                        { Enabled: true });

        public override async Task BaseRun()
        {
            CaptureLocationSnapshot();

            using var scope = _logger.BeginScope(Name);
            using var sentryScope = SentrySdk.PushScope();
            SentrySdk.AddBreadcrumb($"Starting Job {Name}");

            _logger.LogInformation($"Trying to find job {Name} in dbContext {_dbContext.ContextId}");
            var prefetchJobData = await _dbContext.JobData.AsTracking().Where(job => job.JobType == JobType).ToListAsync();
            var listOfJobNames = new List<string>(prefetchJobData.Select(job => job.InternalJobName));
            var prefetchJobLocsData = await _dbContext.JobLocations.AsTracking().Where(job => listOfJobNames.Contains(job.InternalJobName)).ToListAsync();

            var getDownloadTasks = _config.PerfConfig!.UploadJobs;

            var schedule = new PerfSplaySchedule(_config.PerfConfig!, RunLocations, DateTime.UtcNow);

            List<Task> runningJobs = new List<Task>();
            foreach (var uploadTask in getDownloadTasks)
            {

                runningJobs.Add(RunSpecificJob(uploadTask, schedule));
            }

            runningJobs.Add(Task.Delay(5000));
            await Task.WhenAll(runningJobs);
            try
            {
                if (Runs.Any())
                {
                    try
                    {
                        foreach (var run in Runs)
                        {
                            var tryGetJob = await _dbContext.JobData.AsTracking()
                                .FirstOrDefaultAsync(job => job.InternalJobName == run.JobName);
                            if (tryGetJob == null)
                            {
                                var newJobData = tryGetJob = new JobData()
                                {
                                    JobName = run.JobName,
                                    InternalJobName = run.JobName,
                                    JobType = "Perf",
                                    JobDescription = "Upload Test"
                                };
                                _dbContext.JobData.Add(newJobData);
                            }
                            else
                            {
                                tryGetJob.LastRunStatus = tryGetJob.CurrentRunStatus;
                                tryGetJob.LastRunLengthMs = tryGetJob.CurrentRunLengthMs;
                                tryGetJob.LastRunTime = tryGetJob.CurrentRunTime;
                            }
                            var tryGetDownloadTasks =
                                getDownloadTasks.FirstOrDefault(download => download.Name == run.JobName);
                            if (tryGetDownloadTasks != null)
                                tryGetJob.JobDescription = tryGetDownloadTasks.Description ?? "Upload Test";

                            tryGetJob.CurrentRunTime = run.RunTime;
                            tryGetJob.CurrentRunLengthMs =
                                run.ResponseLatency; // for Perf jobs, Latency = Latency
                            tryGetJob.CurrentRunStatus = run.RunStatus;
                        }

                        foreach (var location in Locations)
                        {
                            var tryGetLocation = await _dbContext.JobLocations.AsTracking()
                                .FirstOrDefaultAsync(job => job.InternalJobName == location.JobName && job.LocationName == location.LocationName);
                            if (tryGetLocation == null)
                            {
                                var newJobData = tryGetLocation = new JobDataLocation()
                                {
                                    JobName = location.JobName,
                                    InternalJobName = location.JobName,
                                    LocationName = location.LocationName
                                };
                                _dbContext.JobLocations.Add(newJobData);
                            }
                            else
                            {
                                tryGetLocation.LastRunStatus = tryGetLocation.CurrentRunStatus;
                                tryGetLocation.LastRunLengthMs = tryGetLocation.CurrentRunLengthMs;
                                tryGetLocation.LastRunTime = tryGetLocation.CurrentRunTime;
                            }

                            tryGetLocation.CurrentRunTime = location.RunTime;
                            tryGetLocation.CurrentRunLengthMs =
                                location.ResponseLatency; // for Perf jobs, Latency = Latency
                            tryGetLocation.CurrentRunStatus = location.RunStatus;
                        }

                        await TrySave(true);

                    }
                    catch (Exception ex)
                    {
                        _logger.LogError(ex, "Issue saving to Db");
                    }

                    var errorList = Errors.ToList();
                    try
                    {
                        await InsertTrackedErrors(_dbContext, errorList, JobType, _logger);
                    }
                    catch (Exception ex)
                    {
                        _logger.LogError(ex, "Error logging errors to postgres");
                    }
                    await _clickHouseService.InsertRunPerf(Runs.ToList(), Locations.ToList(), errorList);
                }

                Runs.Clear();
                Locations.Clear();
                Errors.Clear();
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Error inserting into Clickhouse");
            }

            _logger.LogInformation($"Perf Run over");
        }


        public async Task RunSpecificJob(UploadJobGeneric job, PerfSplaySchedule schedule)
        {
            var locationsToUse = PerfSplay.LocationsFor(RunLocations, job.AllowedEdgeLocations, emptyMeansAll: false);
            var name = job.Name;
            var cancellationTokenSource = new CancellationTokenSource();

            var runningLocations = new Dictionary<Location, Task<Result<SerializableHttpResponse>?>>();

            var finishedLocationStatus = new Dictionary<Location, UploadPerformanceLocationReturn>();

            List<CustomAPIErrorPerf>? errors = new List<CustomAPIErrorPerf>();

            var locations = locationsToUse;

            // Start monitoring on each Location
            foreach (var location in locations)
            {

                // Wait for this location's slot in the minute, then warm it and send the real request.
                var slot = schedule.SlotFor(PerfSplay.KindUpload, name, location.Name);
                runningLocations[location] = PerfSplay.RunInSlot(slot,
                    () => TryWarmLocation(name, location, () => SendRequestWarmup(location, job, CancellationToken.None)),
                    () => BaseRunLocation(location, cancellationTokenSource.Token, job));
            }

            SentrySdk.AddBreadcrumb($"Started Locations for {name}");

            try
            {
                // Check the status of tasks continuously
                while (runningLocations.Values.Count(task => task != null) > 0)
                {
                    try
                    {
                        // Get the task that finishes first

                        var completedTask = await Task.WhenAny(runningLocations.Values);
                        var completedLocation = runningLocations.First(x => x.Value == completedTask).Key;
                        Result<SerializableHttpResponse>? taskResult = null;
                        try
                        {
                            taskResult = await completedTask.WaitAsync(TimeSpan.FromMinutes(2), cancellationTokenSource.Token);
                            if (taskResult == null)
                            {
                                // Warmup failed, so this location sits the run out rather than counting as a failure.
                                runningLocations.Remove(completedLocation);
                                locations.Remove(completedLocation);
                                continue;
                            }
                        }
                        catch (OperationCanceledException ex)
                        {
                            _logger.LogWarning(ex,
                                $"{name} had {completedLocation} time out.");
                            taskResult = null;
                        }
                        catch (Exception ex)
                        {
                            _logger.LogWarning(ex,
                                $"{name} had {completedLocation} error out.");
                            taskResult = null;
                        }


                        // Remove the completed task from the running tasks
                        runningLocations.Remove(completedLocation);


                        if (taskResult == null || (taskResult?.IsFailed ?? true) || taskResult.ValueOrDefault == null)
                        {
                            finishedLocationStatus.Add(completedLocation,
                                new UploadPerformanceLocationReturn(false, 0, DateTime.UtcNow, null, null)
                                {
                                    // The request never reached a worker, or the reply was unusable.
                                    // Says nothing about the target being measured.
                                    Outcome = RunOutcome.TransportFailed,
                                    FailureReasonCode = FailureReason.FromQueueErrorKind(
                                        QueueError.KindOf(taskResult?.Errors) ?? QueueErrorKind.Connection),
                                });
                            continue;
                        }

                        var tryGetValue = taskResult.Value!;


                        if (tryGetValue.WasSuccess)
                        {
                            finishedLocationStatus.Add(completedLocation,
                                new UploadPerformanceLocationReturn(tryGetValue.WasSuccess,
                                    (uint)tryGetValue.ResponseTimeMs.Value,
                                    tryGetValue.ResponseUTC ?? DateTime.UtcNow,
                                    GetColoId(tryGetValue.Headers), TryGetBindingDir(tryGetValue.Headers)) { Outcome = RunOutcome.Deployed });

                        }
                        else if (tryGetValue.WasSuccess == false)
                        {
                            // One rule for "whose fault was this", shared with the propagation jobs.
                            var probeVerdict = RunLocationResult.FromProbe(tryGetValue, tryGetValue.ResponseTimeMs, -1);
                            _logger.LogInformation(
                                $"Non-Success for {name}, location: {completedLocation.DisplayName ?? completedLocation.Name}, status: {tryGetValue.StatusCode} and error looks like: {tryGetValue.Body?.IntelligentCloudflareErrorsS3FriendlyTruncate(50)}");
                            if (tryGetValue.ProxyFailure == false)
                            {
                                var newError = new CustomAPIErrorPerf(
                                    tryGetValue.Body?.IntelligentCloudflareErrorsS3FriendlyTruncate(255),
                                    (int)(tryGetValue.StatusCode),
                                    tryGetValue.Body?.IntelligentCloudflareErrorsS3FriendlyTruncate(255),
                                    tryGetValue.StatusCode.ToString(), tryGetValue.ResponseTimeMs,
                                    GetColoId(tryGetValue.Headers));
                                newError.LocationName = completedLocation.Name;
                                errors.Add(newError);
                            }
                            finishedLocationStatus.Add(completedLocation,
                                new UploadPerformanceLocationReturn(tryGetValue.WasSuccess,
                                    (uint)(tryGetValue?.ResponseTimeMs.HasValue == false
                                        ? 0
                                        : tryGetValue!.ResponseTimeMs!.Value),
                                    tryGetValue.ResponseUTC ?? DateTime.UtcNow,
                                    GetColoId(tryGetValue.Headers), TryGetBindingDir(tryGetValue.Headers))
                                {
                                    Outcome = probeVerdict.Outcome,
                                    FailureReasonCode = probeVerdict.FailureReasonCode,
                                });
                        }



                    }
                    catch (OperationCanceledException)
                    {
                        _logger.LogInformation(
                            $"{name} had {runningLocations.Count} locations, namely: {string.Join(", ", runningLocations.Select(loc => loc.Key.DisplayName ?? loc.Key.Name))} timed out.");
                        /* NOM NOM */
                    }
                }
            }
            catch (Exception ex)
            {
                _logger.LogError(ex,
                    "Error handling location runs for job {name}, aborting... Locations not finished yet: {locations}",
                    name, string.Join(", ", runningLocations.Select(loc => loc.Key.DisplayName ?? loc.Key.Name)));
            }

            SentrySdk.AddBreadcrumb($"Finished Locations for {name}");



            try
            {
                uint averageBindingLatencyOfSuccessful = 0;
                uint averageOfSuccessFull = 0;
                if (finishedLocationStatus.Any(kvp => kvp.Value.Success))
                {
                    var tryGetSuccessful = finishedLocationStatus.Where(kvp => kvp.Value.Success)
                        .Select(kvp => (double)kvp.Value.Duration).ToList();
                    if (tryGetSuccessful.Any()) averageOfSuccessFull = (uint)tryGetSuccessful.Median();

                    var tryGetBindingLatenciesToUse = finishedLocationStatus.Where(kvp => kvp.Value.Success)
                        .Where(kvp => kvp.Value.BindingDuration != null)
                        .Select(kvp => (double)kvp.Value.BindingDuration!.Value).ToList();
                    if (tryGetBindingLatenciesToUse.Any())
                        averageBindingLatencyOfSuccessful = (uint)tryGetBindingLatenciesToUse
                            .Median();

                }

                var runStatus = (finishedLocationStatus.All(kvp => kvp.Value.Success) ||
                                 (finishedLocationStatus.Count(kvp => kvp.Value.Success) >=
                                  (locations.Count() / 2)))
                    ? "Success"
                    : "Failure";

                if (finishedLocationStatus.Any() == false)
                    runStatus = "Failure";

                _logger.LogInformation($"Finished {name}, runStatus: {runStatus}, average ms: {averageOfSuccessFull}, avg binding dir {averageBindingLatencyOfSuccessful}");
                FinishedRunInsertLater(
                    new ClickhouseJobRunPerf()
                    {
                        JobName = name,
                        RunStatus = runStatus,
                        // Same split as the propagation jobs: a run that missed the bar because our
                        // own probes fell over is probe_degraded, not insufficient_coverage.
                        Outcome = (runStatus == "Success"
                            ? RunOutcome.Deployed
                            : RunOutcomeExtensions.RefineCoverageOutcome(
                                finishedLocationStatus.Values.Select(loc => loc.Outcome))).ToColumnValue(),
                        RunLength = 0,
                        RunTime = DateTime.UtcNow,
                        ResponseLatency = averageOfSuccessFull,
                        BindingResponseLatency = averageBindingLatencyOfSuccessful
                    }, finishedLocationStatus.ToList().Select(
                        locationDataKv => new ClickhouseJobLocationRunPerf()
                        {
                            JobName = name,
                            RunStatus = locationDataKv.Value.Success ? "Success" : "Failure",
                            Outcome = locationDataKv.Value.Outcome.ToColumnValue(),
                            FailureReason = FailureReason.Sanitize(locationDataKv.Value.FailureReasonCode),
                            LocationName = locationDataKv.Key.Name,
                            RunLength = 0,
                            RunTime = locationDataKv.Value.ResponseUtc,
                            ResponseLatency = locationDataKv.Value.Duration,
                            LocationId = locationDataKv.Value.LocationId ?? string.Empty,
                            BindingResponseLatency = locationDataKv.Value.BindingDuration ?? 0,
                        }).ToList(),
                    errors?.Any() == false
                        ? new List<ClickhouseAPIErrorPerf>()
                        : errors?.Select(error => ClickhouseAPIErrorPerf.CreateFromCustomError(name, error)).ToList() ??
                          null);
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Error inserting run statistics into Clickhouse");
            }
        }


        public ConcurrentBag<ClickhouseJobRunPerf> Runs = new ConcurrentBag<ClickhouseJobRunPerf>();
        public ConcurrentBag<ClickhouseJobLocationRunPerf> Locations = new ConcurrentBag<ClickhouseJobLocationRunPerf>();
        public ConcurrentBag<ClickhouseAPIErrorPerf> Errors = new ConcurrentBag<ClickhouseAPIErrorPerf>();

        public void FinishedRunInsertLater(ClickhouseJobRunPerf run, List<ClickhouseJobLocationRunPerf>? locations,
            List<ClickhouseAPIErrorPerf>? apiError = null)
        {

            if (run != null)
                Runs.Add(run);
            if (locations != null)
                Locations.AddRange(locations);
            if (apiError != null)
                Errors.AddRange(apiError);
        }


        public static uint? TryGetBindingDir(Dictionary<string, string> headers)
        {
            if (headers != null)
            {
                var tryGetHeader = headers.FirstOrDefault(headerKvp =>
                    headerKvp.Key.Equals("x-adp-dur", StringComparison.OrdinalIgnoreCase));
                if (String.IsNullOrWhiteSpace(tryGetHeader.Value) == false &&
                    uint.TryParse(tryGetHeader.Value, out var parsedDur))
                    return parsedDur;
            }

            return null;
        }

        public static string GetColoId(Dictionary<string, string> headers)
        {
            if (headers != null && headers.TryGetValue("colo", out var coloStr))
                return coloStr;
            if (headers != null && headers.TryGetValue("server", out var serverHdr) &&
                serverHdr.StartsWith("BunnyCDN-", StringComparison.OrdinalIgnoreCase))
            {
                var trySplit = serverHdr.Split('-');
                if (trySplit.Length > 1)
                    return trySplit[1];
            }
            if (headers != null && headers.TryGetValue("Server", out var ServerHdr) &&
                ServerHdr.StartsWith("BunnyCDN-", StringComparison.OrdinalIgnoreCase))
            {
                var trySplit = ServerHdr.Split('-');
                if (trySplit.Length > 1)
                    return trySplit[1];
            }
            return null;
        }


        private async Task<bool> TryWarmLocation(string name, Location location, Func<Task> warmup)
        {
            try
            {
                await warmup().WaitAsync(TimeSpan.FromMinutes(2));
                return true;
            }
            catch (Exception ex)
            {
                _logger.LogCritical(ex,
                    $"{name}: Failure warming location: {location.DisplayName ?? location.Name}, removing from this run");
                return false;
            }
        }

        private async Task<Result<SerializableHttpResponse>> SendRequestWarmup(Location location, UploadJobGeneric job,
            CancellationToken token)
        {

            string prewarmUrl = job.PrewarmEndpoint;

            if (string.IsNullOrEmpty(prewarmUrl))
            {
                // just send to no path/root to warm up conn
                var resolvedUrl = new UriBuilder(job.Endpoint)
                {
                    Scheme = Uri.UriSchemeHttps,
                    Port = -1
                };

                resolvedUrl.Path = "/";
                prewarmUrl = resolvedUrl.ToString();
            }

            var newRequest = new NATSHttpRequest()
            {
                Headers = new Dictionary<string, string>()
                {
                    { "User-Agent", $"Action-Delay-API {Name} {Program.VERSION}" },
                },
                URL = prewarmUrl,
                TimeoutMs = 10_000,
                EnableConnectionReuse = true,
                ReturnBody = false,
                ReturnBodyOnError = false,
                NoResponseHeaders = true
            };
            if (String.IsNullOrWhiteSpace(job.PrewarmEndpoint) == false) // align with legacy behavior, no auth headers unless manually set
            {
                foreach (var customHeaderKvp in job.CustomHeaders)
                {
                    newRequest.Headers[customHeaderKvp.Key] = customHeaderKvp.Value;
                }
            }

            newRequest.SetDefaultsFromLocation(location);
            if (job.ForceNetType.HasValue)
                newRequest.NetType = job.ForceNetType.Value;
            return await _queue.HTTP(newRequest, location, token);
        }



        public virtual async Task<Result<SerializableHttpResponse>> BaseRunLocation(Location location,
            CancellationToken token, UploadJobGeneric job)
        {
            int seed = -1;
            byte[] randomBytes = null;
     

            var newRequest = new NATSHttpRequest()
            {
                Headers = new Dictionary<string, string>()
                {
                    { "User-Agent", $"Action-Delay-API {Name} {Program.VERSION}" },
                    { "Worker", location.DisplayName ?? location.Name },
                },
                URL = job.Endpoint + "/" + $"action-delay-api-s3uploadtest/action-delay-api-uploadtest-{location.NATSName ?? location.Name}",
                TimeoutMs = 30_000,
                EnableConnectionReuse = true,
                Method = MethodType.PUT,
                ReturnBody = false,
                RetriesCount = 0,
                ReturnBodyOnError = true,
                ResponseHeaders = new List<string>()
                {
                    "content-length",
                    "x-adp-dur",
                    "colo",
                    "server",
                },
                RandomBytesBody = job.Size ?? 10_000,
            };
            if (job is { CheckUploadedContentHash: true })
            {
                seed = Guid.NewGuid().GetHashCode();
                randomBytes = GenerateRandomBytes(job.Size ?? 10_000, seed);
                newRequest.RandomSeed = seed;
            }


            foreach (var customHeaderKvp in job.CustomHeaders)
            {
                newRequest.Headers[customHeaderKvp.Key] = customHeaderKvp.Value;
            }
            newRequest.SetDefaultsFromLocation(location);
            if (job.ForceNetType.HasValue)
                newRequest.NetType = job.ForceNetType.Value;

            var tryPut = await _queue.HTTP(newRequest, location, token);

            if (job is { CheckUploadedContentHash: true } && tryPut is { IsSuccess: true, ValueOrDefault.WasSuccess: true })
            {
                try
                {
                    var getBytesSha256 = Convert.ToHexString(SHA256.HashData(randomBytes));
                    // if this worked, let's pull it back and look at what we get back!
                    newRequest.Method = MethodType.GET;
                    // The GET must not carry the upload body - GCS resets the HTTP/2 stream on a GET with a body.
                    newRequest.RandomSeed = null;
                    newRequest.RandomBytesBody = null;
                    newRequest.ReturnBodySha256 = true;
                    newRequest.ReturnBodyOnError = false;
                    var tryGet = await _queue.HTTP(newRequest, location, token);
                    if (tryGet is not { IsSuccess: true, ValueOrDefault.WasSuccess: true } ||
                        tryGet.Value.BodySha256 == null)
                    {
                        if (RateLimitedEventLogger.ShouldLog())
                            _logger.LogWarning(
                                $"{Name}: could not pull back the upload from {location.Name} to check its hash, status: {tryGet.ValueOrDefault?.StatusCode}, info: {tryGet.ValueOrDefault?.Info ?? tryGet.Errors.FirstOrDefault()?.Message}");
                    }
                    else
                    {
                        if (tryGet.ValueOrDefault!.BodySha256!.Equals(getBytesSha256, StringComparison.OrdinalIgnoreCase) == false)
                        {
                            tryPut.Value.WasSuccess = false;
                            tryPut.Value.StatusCode = HttpStatusCode.PreconditionFailed;
                            tryPut.Value.Body =
                                $"Uploaded Content Hash was different then retrieved.";
                            var tryGetHeader = tryGet.ValueOrDefault.Headers.FirstOrDefault(headerkvp =>
                                headerkvp.Key.Equals("content-length", StringComparison.OrdinalIgnoreCase));
                            if (String.IsNullOrEmpty(tryGetHeader.Key) == false &&
                                int.TryParse(tryGetHeader.Value, out var parsedContentLength) &&
                                parsedContentLength != randomBytes.Length)
                                tryPut.Value.Body += $" Content Length Different then expected: {parsedContentLength}";
                            return tryPut;
                        }
                    }
                }
                catch (Exception ex)
                {
                    _logger.LogError(ex, "Error pulling back upload info");
                    SentrySdk.CaptureException(ex);
                }

            }

            return tryPut;
        }

        public static byte[] GenerateRandomBytes(int sizeInBytes, int seed)
        {
            byte[] randomBytes = new byte[sizeInBytes];
            var newRandom = new Random(seed);
            newRandom.NextBytes(randomBytes);
            return randomBytes;
        }

        public override Task RunAction()
        {
            throw new NotImplementedException();
        }
    }



    public class UploadPerformanceLocationReturn
    {
        /// <summary>What this run concluded about this location. See <c>RunOutcome</c>.</summary>
        public RunOutcome Outcome { get; set; } = RunOutcome.None;

        /// <summary>Bounded sub-classification, from <c>FailureReason</c>.</summary>
        public string FailureReasonCode { get; set; } = Action_Delay_API_Core.Models.Jobs.FailureReason.None;

        public UploadPerformanceLocationReturn(bool success, uint duration, DateTime responseUtc, string? locationId, uint? bindingDuration)
        {
            Success = success;
            Duration = duration;
            ResponseUtc = responseUtc;
            LocationId = locationId;
            BindingDuration = bindingDuration;
        }

        public bool Success { get; set; }

        public uint Duration { get; set; }

        public DateTime ResponseUtc { get; set; }

        public uint? BindingDuration { get; set; }

        public string? LocationId { get; set; }

    }
}
