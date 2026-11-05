using Action_Delay_API_Core.Models.Jobs;
using Action_Delay_API_Core.Services.Locations;
using Action_Delay_API_Core.Extensions;
using Action_Delay_API_Core.Helpers;
using Action_Delay_API_Core.Models.Database.Clickhouse;
using Action_Delay_API_Core.Models.Database.Postgres;
using Action_Delay_API_Core.Models.Errors;
using Action_Delay_API_Core.Models.Local;
using Action_Delay_API_Core.Models.NATS;
using Action_Delay_API_Core.Models.NATS.Requests;
using Action_Delay_API_Core.Models.NATS.Responses;
using Action_Delay_API_Core.Models.Services;
using FluentResults;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using System.Collections.Concurrent;
using System.Net;
using System.Security.Cryptography;

namespace Action_Delay_API_Core.Jobs.Performance
{
    public class GenericUploadS3BaseJob : BaseJob
    {

        private readonly IHttpClientFactory _clientFactory;


        public GenericUploadS3BaseJob(IOptions<LocalConfig> config,
            ILogger<GenericUploadS3BaseJob> logger, IClickHouseService clickhouseService,
            ActionDelayDatabaseContext context, IQueue queue, IHttpClientFactory clientFactory, ILocationProvider locationProvider) : base(config, logger, clickhouseService,
            context, queue, locationProvider)
        {
            _clientFactory = clientFactory;
            _httpClient = _clientFactory.CreateClient("CustomClient");
            _httpClient.Timeout = TimeSpan.FromSeconds(30);

        }




        public override string Name => "PerfBaseUploadS3Job";
        public override string InternalName => "PerfBaseUploadS3Job";

        public override string JobType => "Perf";

        public override string JobDescription => "Generic Perf Job";
        public override int TargetExecutionSecond => 0;

        public override bool Enabled => _config.PerfConfig != null &&
                                        (_config.PerfConfig.Enabled.HasValue == false || _config.PerfConfig is
                                            { Enabled: true });

        public readonly HttpClient _httpClient;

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

            var getDownloadTasks = _config.PerfConfig!.S3Jobs;

            var schedule = new PerfSplaySchedule(_config.PerfConfig!, RunLocations, DateTime.UtcNow);

            List<Task> runningJobs = new List<Task>();
            foreach (var uploadTask in getDownloadTasks)
            {

                runningJobs.Add(RunSpecificJob(uploadTask, schedule));
            }

            runningJobs.Add(Task.Delay(1000));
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
                                    JobDescription = "S3 Upload Test"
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


        public async Task RunSpecificJob(UploadS3Job s3Job, PerfSplaySchedule schedule)
        {
            var locationsToUse = PerfSplay.LocationsFor(RunLocations, s3Job.AllowedEdgeLocations, emptyMeansAll: false);
            var name = s3Job.Name;
            var cancellationTokenSource = new CancellationTokenSource();
            // Virtual-host style requests go to {bucket}.{endpoint}; path style goes to {endpoint}.
            // Warm the same hostname the real requests will use.
            var warmupUrl = GetWarmupUrl(s3Job.Endpoint, s3Job.BucketName, s3Job.UsePathStyle is true);

            var runningLocations = new Dictionary<Location, Task<Result<SerializableHttpResponse>?>>();

            var finishedLocationStatus = new Dictionary<Location, UploadS3PerformanceLocationReturn>();

            List<CustomAPIErrorPerf>? errors = new List<CustomAPIErrorPerf>();

            var locations = locationsToUse;

            var newClient = new S3PresignedUrlGenerator(s3Job.AccessKey, s3Job.SecretKey,
                String.IsNullOrEmpty(s3Job.Region) ? "auto" : s3Job.Region, s3Job.Endpoint,
                s3Job.UsePathStyle is true);


            // Start monitoring on each Location
            foreach (var location in locations)
            {

    

   

                string getUrl = string.Empty;

                var seed = Guid.NewGuid().GetHashCode();
                var randomBytes = GenerateRandomBytes(s3Job.Size ?? 10_000, seed);

                string md5Hash = Convert.ToBase64String(MD5.HashData(randomBytes));
                string? contentHash = null;

                if (s3Job.UnsignedPayload == false)
                {
                    contentHash =  BitConverter.ToString(SHA256.HashData(randomBytes)).Replace("-", "").ToLowerInvariant();
                }

                Dictionary<string, string> headers = new Dictionary<string, string>()
                {
                    {"Content-MD5", md5Hash},
                };
                if (s3Job.UnsignedPayload == false)
                {
                    headers["X-Amz-Content-Sha256"] = contentHash;
                }

                string objectName = $"action-delay-api-s3uploadtest/{s3Job.Name.Replace(" ", "-", StringComparison.OrdinalIgnoreCase)}-{location.NATSName ?? location.Name}-{s3Job.Size ?? 10_000}";

                if (s3Job.KeepOldAndDumpToDiskOnMisMatch.HasValue && s3Job.KeepOldAndDumpToDiskOnMisMatch.Value)
                {
                    objectName = $"action-delay-api-s3uploadtest/{s3Job.Name.Replace(" ", "-", StringComparison.OrdinalIgnoreCase)}-{location.NATSName ?? location.Name}-{s3Job.Size ?? 10_000}-{Guid.NewGuid().ToString("N")}";
                }

                var putUrl = newClient.GenerateUploadUrl(s3Job.BucketName, objectName, TimeSpan.FromSeconds(900), md5Hash, s3Job.UnsignedPayload is true ? null : contentHash);

                if (s3Job is { CheckUploadedContentHash: true })
                {
                    getUrl =  newClient.GenerateDownloadUrl(s3Job.BucketName, objectName, TimeSpan.FromSeconds(900));
                }

                // Wait for this location's slot in the minute, then warm it and send the real request.
                var slot = schedule.SlotFor(PerfSplay.KindS3Upload, name, location.Name);
                runningLocations[location] = PerfSplay.RunInSlot(slot,
                    () => TryWarmLocation(name, location, () => SendRequestWarmup(location, warmupUrl, s3Job, CancellationToken.None)),
                    () => BaseRunLocation(newClient, location, objectName, randomBytes, seed, md5Hash, contentHash, putUrl, getUrl, s3Job, cancellationTokenSource.Token));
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
                        Result<SerializableHttpResponse> taskResult = null;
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
                                new UploadS3PerformanceLocationReturn(false, 0, DateTime.UtcNow, null, null)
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
                                new UploadS3PerformanceLocationReturn(tryGetValue.WasSuccess,
                                    (uint)(tryGetValue.ResponseTimeMs ?? 0),
                                    tryGetValue.ResponseUTC ?? DateTime.UtcNow,
                                    GetColoId(tryGetValue.Headers), TryGetBindingDir(tryGetValue.Headers)) { Outcome = RunOutcome.Deployed });

                        }
                        else if (tryGetValue.WasSuccess == false)
                        {
                            // One rule for "whose fault was this", shared with the propagation jobs.
                            var probeVerdict = RunLocationResult.FromProbe(tryGetValue, tryGetValue.ResponseTimeMs, -1);
                            _logger.LogInformation(
                                $"Non-Success for {name}, location: {completedLocation.DisplayName ?? completedLocation.Name}, status: {tryGetValue.StatusCode} and error looks like: {tryGetValue.Body?.IntelligentCloudflareErrorsS3FriendlyTruncate(75)}, info: {tryGetValue.Info}");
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
                                new UploadS3PerformanceLocationReturn(tryGetValue.WasSuccess,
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
                SentrySdk.CaptureException(ex);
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

                _logger.LogInformation($"Finished {name}, runStatus: {runStatus}, average ms: {averageOfSuccessFull},  avg binding dir {averageBindingLatencyOfSuccessful}");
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
                SentrySdk.CaptureException(ex);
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

        private async Task<Result<SerializableHttpResponse>> SendRequestWarmup(Location location, string url, UploadS3Job job,
            CancellationToken token)
        {
            // just send to no path/root to warm up conn
            var resolvedUrl = new UriBuilder(url)
            {
                Scheme = Uri.UriSchemeHttps,
                Port = -1
            };

            resolvedUrl.Path = "/";
            var newRequest = new NATSHttpRequest()
            {
                Headers = new Dictionary<string, string>()
                {
                    { "User-Agent", $"Action-Delay-API {Name} {Program.VERSION}" },
                },
                URL = resolvedUrl.ToString(),
                TimeoutMs = 10_000,
                EnableConnectionReuse = true,
                ReturnBody = false,
                ReturnBodyOnError = false,
                NoResponseHeaders = true
            };
            newRequest.SetDefaultsFromLocation(location);
            if (job.ForceNetType.HasValue)
                newRequest.NetType = job.ForceNetType.Value;
            return await _queue.HTTP(newRequest, location, token);
        }



        public virtual async Task<Result<SerializableHttpResponse>> BaseRunLocation(S3PresignedUrlGenerator client, Location location,
            string objectName, byte[] randomBytes, int seed,  string md5Hash, string? sha256Hash, string putUrl, string getUrl, UploadS3Job job, CancellationToken token)
        {
            try
            {
                var newRequest = new NATSHttpRequest()
                {
                    Headers = new Dictionary<string, string>()
                    {
                        { "User-Agent", $"Action-Delay-API {Name} {Program.VERSION}" },
                        { "Content-MD5", md5Hash }
                    },
                    URL = putUrl,
                    TimeoutMs = 30_000,
                    EnableConnectionReuse = true,
                    Method = MethodType.PUT,
                    ReturnBody = false,
                    RetriesCount = 0,
                    ReturnBodyOnError = true,
                    ResponseHeaders = new List<string>()
                    {
                        "content-length",
                        "x-amz-version-id",
                        "x-adp-dur",
                        "colo",
                        "server",
                    },
                    RandomSeed = seed,
                    RandomBytesBody = job.Size ?? 10_000,
                };

                if (String.IsNullOrWhiteSpace(sha256Hash) == false)
                {
                    newRequest.Headers["X-Amz-Content-Sha256"] = sha256Hash;
                }


                newRequest.SetDefaultsFromLocation(location);
                if (job.ForceNetType.HasValue)
                    newRequest.NetType = job.ForceNetType.Value;
                var tryPut = await _queue.HTTP(newRequest, location, token);

                if (job is { CheckUploadedContentHash: true } &&
                    tryPut is { IsSuccess: true, ValueOrDefault.WasSuccess: true })
                {
                    try
                    {
                        var getBytesSha256 = Convert.ToHexString(SHA256.HashData(randomBytes));
                        // if this worked, let's pull it back and look at what we get back!
                        newRequest.URL = getUrl;
                        newRequest.Method = MethodType.GET;
                        newRequest.Headers.Remove("Content-MD5");
                        newRequest.Headers.Remove("X-Amz-Content-Sha256");
                        // The GET must not carry the upload body - GCS resets the HTTP/2 stream on a GET with a body.
                        newRequest.RandomSeed = null;
                        newRequest.RandomBytesBody = null;
                        newRequest.Base64Body = null;
                        newRequest.ContentType = null;
                        newRequest.ReturnBodySha256 = true;
                        newRequest.ReturnBodyOnError = false;
                        var tryGet = await _queue.HTTP(newRequest, location, token);
                        if (tryGet is not { IsSuccess: true, ValueOrDefault.WasSuccess: true } ||
                            tryGet.Value.BodySha256 == null)
                        {
                            if (RateLimitedEventLogger.ShouldLog())
                                _logger.LogWarning(
                                    $"{Name}: could not pull back {objectName} from {location.Name} to check its hash, status: {tryGet.ValueOrDefault?.StatusCode}, info: {tryGet.ValueOrDefault?.Info ?? tryGet.Errors.FirstOrDefault()?.Message}");
                        }
                        else
                        {
                            if (tryGet.ValueOrDefault!.BodySha256!.Equals(getBytesSha256,
                                    StringComparison.OrdinalIgnoreCase) == false)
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
                                    tryPut.Value.Body +=
                                        $" Content Length Different then expected: {parsedContentLength}";

                                try
                                {
                                    if (job.KeepOldAndDumpToDiskOnMisMatch.HasValue &&
                                        job.KeepOldAndDumpToDiskOnMisMatch.Value)
                                    {
                                        if (Directory.Exists("HashMissMash") == false)
                                            Directory.CreateDirectory("HashMissMash");
                                        await File.WriteAllBytesAsync($"HashMissMash/{objectName}", randomBytes,
                                            CancellationToken.None);
                                        await File.WriteAllTextAsync($"HashMissMash/{objectName}",
                                            $"{tryPut.Value.Body}. I thought we uploaded {getBytesSha256} but we actually got {tryGet.ValueOrDefault!.BodySha256}, md5: {md5Hash}, other response headers: {String.Join(" | ", tryGet.Value.Headers.Select(kvp => $"[{kvp.Key}] = [{kvp.Value}]"))}",
                                            CancellationToken.None);
                                    }
                                }
                                catch (Exception ex)
                                {
                                    _logger.LogError(ex, "Error on KeepOldAndDumpToDiskOnMisMatch ");
                                    SentrySdk.CaptureException(ex);
                                }


                                return tryPut;
                            }
                        }
                    }
                    catch (Exception ex)
                    {
                        _logger.LogError(ex, "Error pulling back upload info");
                        SentrySdk.CaptureException(ex);
                    }

                    bool attachedVersionId = false;
                    try
                    {
                        if (job.KeepOldAndDumpToDiskOnMisMatch.HasValue && job.KeepOldAndDumpToDiskOnMisMatch.Value)
                        {

                            string? versionId = null;

                            if (job.DeleteWithVersionId is true)
                            {
                                var tryGetHeader = tryPut.Value.Headers.FirstOrDefault(headerKvp =>
                                    headerKvp.Key.Equals("x-amz-version-id", StringComparison.OrdinalIgnoreCase));

                                if (String.IsNullOrWhiteSpace(tryGetHeader.Value) == false)
                                {
                                    versionId = (tryGetHeader.Value);
                                    attachedVersionId = true;
                                }
                            }

                            var tryGetDownloadLink = client.CreateDeleteRequest(job.BucketName, objectName,
                                attachedVersionId ? versionId : null);

                            try
                            {
                                var deletionRequest = await _httpClient.SendAsync(tryGetDownloadLink, token);
                                if (deletionRequest.IsSuccessStatusCode == false)
                                {
                                    var getResponseBody = await deletionRequest.Content.ReadAsStringAsync(token);
                                    _logger.LogError(
                                        $"Error deleting file: {deletionRequest.StatusCode}, {deletionRequest.ReasonPhrase}, attached version id {attachedVersionId}, status {deletionRequest.StatusCode.ToString("D")}, content: {getResponseBody}");
                                }
                            }
                            catch (HttpRequestException ex)
                            {
                                string extraInfo =
                                    $"Error deleting file: status {ex.StatusCode}, {ex.Message}, attached version id {attachedVersionId}, httpRequestError: {ex.HttpRequestError.ToString("G")}";
                                _logger.LogError(
                                    extraInfo);
                                SentrySdk.CaptureException(ex, scope =>
                                {
                                    scope.SetExtra("ExtraInfo", extraInfo);
                                } );

                            }
                            catch (Exception ex)
                            {
                              _logger.LogError(ex, "Issue with deleting file");

                              SentrySdk.CaptureException(ex);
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
            catch (OperationCanceledException ex)
            {
                _logger.LogWarning(ex,
                    $"{job.Name} had {location.Name} time out.");
                return Result.Fail($"{job.Name} had {location.Name} time out.");

            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex,
                    $"{job.Name} had {location.Name} error out.");
                return Result.Fail($"{job.Name} had {location.Name} error out.");

            }
        }

        public static byte[] GenerateRandomBytes(int sizeInBytes, int seed)
        {
            byte[] randomBytes = new byte[sizeInBytes];
            var random = new Random(seed);
            random.NextBytes(randomBytes);
            return randomBytes;
        }

        public static string GetWarmupUrl(string endpoint, string bucketName, bool usePathStyle) =>
            usePathStyle ? $"https://{endpoint}" : $"https://{bucketName}.{endpoint}";

        public override Task RunAction()
        {
            throw new NotImplementedException();
        }
    }



    public class UploadS3PerformanceLocationReturn
    {
        /// <summary>What this run concluded about this location. See <c>RunOutcome</c>.</summary>
        public RunOutcome Outcome { get; set; } = RunOutcome.None;

        /// <summary>Bounded sub-classification, from <c>FailureReason</c>.</summary>
        public string FailureReasonCode { get; set; } = Action_Delay_API_Core.Models.Jobs.FailureReason.None;

        public UploadS3PerformanceLocationReturn(bool success, uint duration, DateTime responseUtc, string? locationId, uint? bindingDuration)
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

