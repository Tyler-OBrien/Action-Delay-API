using Action_Delay_API_Core.Models.Errors;
using Action_Delay_API_Core.Models.Local;
using Action_Delay_API_Core.Models.NATS.Responses;
using Action_Delay_API_Core.Models.Services;
using FluentResults;

namespace Action_Delay_API_Core.Jobs.Performance
{
    /// <summary>Rules the four perf jobs share for judging a run and its probes.</summary>
    public static class PerfProbe
    {
        /// <summary>A run is a Success when at least half of its probes succeeded (and at least one did).</summary>
        public static bool MeetsSuccessBar(int successes, int total) => successes > 0 && successes * 2 >= total;

        /// <summary>
        /// Warms a location's connection. Returns null once it is warm; otherwise the failed warmup, which
        /// stands in as that location's result: a probe on a cold connection would include TCP + TLS
        /// setup in its latency and be recorded as a normal sample.
        /// </summary>
        /// <remarks>Any answer from the target warms the connection, whatever its status code.</remarks>
        public static async Task<Result<SerializableHttpResponse>?> Warm(
            Func<Task<Result<SerializableHttpResponse>>> warmup, ILogger logger, string jobName, Location location,
            CancellationToken token = default)
        {
            try
            {
                var result = await warmup().WaitAsync(TimeSpan.FromMinutes(2), token);
                if (result.IsSuccess && result.ValueOrDefault != null && result.Value.IsProbeAbort() == false)
                    return null;
                logger.LogWarning(
                    "{jobName}: warmup failed at {location}, recording it as this run's result: {reason}",
                    jobName, location.DisplayName ?? location.Name,
                    result.ValueOrDefault?.Info ?? result.Errors.FirstOrDefault()?.Message);
                return result;
            }
            catch (Exception ex)
            {
                logger.LogError(ex, "{jobName}: failure warming location {location}", jobName,
                    location.DisplayName ?? location.Name);
                return Result.Fail<SerializableHttpResponse>(new QueueError(QueueErrorKind.Timeout,
                    $"Warmup failed: {ex.Message}"));
            }
        }

        /// <summary>
        /// Shares one warmup between a location's repeated requests: later requests reuse it while it
        /// is in flight or once it succeeded. A failed warmup is not kept, so the next request warms
        /// again at its own slot and each recorded failure is a request that was actually sent.
        /// </summary>
        public static Func<Task<Result<SerializableHttpResponse>?>> WarmOnce(
            Func<Task<Result<SerializableHttpResponse>?>> warm)
        {
            var gate = new object();
            Task<Result<SerializableHttpResponse>?>? current = null;
            return () =>
            {
                lock (gate)
                {
                    if (current == null || (current.IsCompleted &&
                                            (current.IsCompletedSuccessfully == false || current.Result != null)))
                        current = warm();
                    return current;
                }
            };
        }

        /// <summary>
        /// When the probe finished: the worker's clock if it falls inside the run, else ours. Same
        /// check the propagation jobs make, so a location with a bad clock cannot move its rows in time.
        /// </summary>
        public static DateTime RunTime(DateTime? workerUtc, DateTime runStartUtc, ILogger logger, Location location)
        {
            var now = DateTime.UtcNow;
            if (workerUtc == null) return now;
            if (workerUtc < runStartUtc || workerUtc > now)
            {
                logger.LogError(
                    "Warning: {location} reported a perf result at {workerUtc}, outside {runStartUtc}..{now}. Time Sync Issue, using our own clock",
                    location.DisplayName ?? location.Name, workerUtc, runStartUtc, now);
                return now;
            }
            return workerUtc.Value;
        }

        /// <summary>
        /// The error row for a probe the worker gave up on. Its 504 is the worker's own placeholder,
        /// so it is recorded as a Timeout rather than as the target answering GatewayTimeout.
        /// </summary>
        public static CustomAPIErrorPerf TimeoutError(SerializableHttpResponse response, Location location)
        {
            var description = string.IsNullOrWhiteSpace(response.Info) ? "Timeout" : response.Info;
            return new CustomAPIErrorPerf(description, (int)response.StatusCode, description, "Timeout",
                response.ResponseTimeMs)
            {
                LocationName = location.Name,
            };
        }
    }
}
