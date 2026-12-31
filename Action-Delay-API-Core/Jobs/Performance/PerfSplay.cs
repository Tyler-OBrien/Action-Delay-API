using Action_Delay_API_Core.Models.Local;

namespace Action_Delay_API_Core.Jobs.Performance
{
    /// <summary>
    /// Spreads every perf probe (all four perf job lists, every location, every repeat) evenly across the
    /// first <c>SplayWindowSeconds</c> of the minute, instead of each job firing everything at once.
    /// Volume is unchanged: same probes, one run per minute, just a flat request rate.
    /// </summary>
    public static class PerfSplay
    {
        public const string KindDownload = "Download";
        public const string KindS3Download = "S3Download";
        public const string KindUpload = "Upload";
        public const string KindS3Upload = "S3Upload";

        public const int DefaultWindowSeconds = 45;

        public static List<Location> LocationsFor(IEnumerable<Location> locations, string[]? allowedEdgeLocations, bool emptyMeansAll)
        {
            var allowed = new HashSet<string>(allowedEdgeLocations ?? Array.Empty<string>(), StringComparer.OrdinalIgnoreCase);
            return locations.Where(location => location.Disabled == false &&
                                               ((emptyMeansAll && allowed.Count == 0) || allowed.Contains(location.Name))).ToList();
        }

        public static TimeSpan Window(PerfConfig config) =>
            TimeSpan.FromSeconds(Math.Max(config.SplayWindowSeconds ?? DefaultWindowSeconds, 0));

        /// <summary>Offset of each probe from the start of the window, keyed (kind, job, location, request index).</summary>
        public static Dictionary<(string kind, string job, string location, int index), TimeSpan> BuildOffsets(PerfConfig config, IReadOnlyList<Location> locations)
        {
            var window = Window(config);

            // One series per (kind, job, location); a series with CountOfRequests = c repeats c times per run.
            var series = new List<(string kind, string job, string location, int count)>();
            var fixedOffsets = new Dictionary<(string, string, string, int), TimeSpan>();
            void Add(string kind, string name, bool disableSplay, string[]? allowed, bool emptyMeansAll, int count, int? startSecond = null)
            {
                if (disableSplay) return;
                var fromStart = 0;
                foreach (var location in LocationsFor(locations, allowed, emptyMeansAll))
                {
                    if (startSecond == null) series.Add((kind, name, location.Name, Math.Max(count, 1)));
                    else
                        for (int i = 0; i < Math.Max(count, 1); i++)
                            fixedOffsets[(kind, name, location.Name, i)] = TimeSpan.FromSeconds(startSecond.Value + fromStart++);
                }
            }

            foreach (var job in config.BasicDownloadJobList ?? new()) Add(KindDownload, job.Name, job.DisableSplay, job.AllowedEdgeLocations, true, job.CountOfRequests ?? 1, job.StartSecond);
            foreach (var job in config.S3DownloadJobs ?? new()) Add(KindS3Download, job.Name, job.DisableSplay, job.AllowedEdgeLocations, false, 1, job.StartSecond);
            foreach (var job in config.UploadJobs ?? new()) Add(KindUpload, job.Name, job.DisableSplay, job.AllowedEdgeLocations, false, 1, job.StartSecond);
            foreach (var job in config.S3Jobs ?? new()) Add(KindS3Upload, job.Name, job.DisableSplay, job.AllowedEdgeLocations, false, 1, job.StartSecond);

            // Consecutive series are different locations, so no location gets its probes bunched together.
            series.Sort((a, b) =>
            {
                var cmp = string.CompareOrdinal(a.kind, b.kind);
                if (cmp == 0) cmp = string.CompareOrdinal(a.job, b.job);
                if (cmp == 0) cmp = string.CompareOrdinal(a.location, b.location);
                return cmp;
            });

            // Each series gets an ideal position in [0, 1): spread by series order, repeats 1/count apart.
            // Sorting by that and handing out evenly spaced slots keeps the overall rate exactly flat.
            var probes = new List<(double position, (string, string, string, int) key)>();
            for (int s = 0; s < series.Count; s++)
            {
                var (kind, job, location, count) = series[s];
                var basePosition = (double)s / series.Count / count;
                for (int i = 0; i < count; i++)
                    probes.Add((basePosition + (double)i / count, (kind, job, location, i)));
            }
            probes.Sort((a, b) => a.position.CompareTo(b.position));

            var offsets = fixedOffsets;
            for (int k = 0; k < probes.Count; k++)
                offsets[probes[k].key] = window * k / probes.Count;
            return offsets;
        }

        /// <summary>
        /// Waits for the probe's slot, then warms the location (null = no warmup), then runs the probe.
        /// <paramref name="warm"/> returns null once the location is warm. Anything else is the failed
        /// warmup, which becomes the result and the probe is not sent (see <see cref="PerfProbe.Warm"/>).
        /// </summary>
        public static async Task<T?> RunInSlot<T>(DateTime slotUtc, Func<Task<T?>>? warm, Func<Task<T>> probe) where T : class
        {
            var wait = slotUtc - DateTime.UtcNow;
            if (wait > TimeSpan.Zero)
                await Task.Delay(wait);
            if (warm != null && await warm() is { } warmupFailure)
                return warmupFailure;
            return await probe();
        }
    }

    /// <summary>A run's view of <see cref="PerfSplay"/>: turns probe offsets into wall-clock slots.</summary>
    public class PerfSplaySchedule
    {
        private readonly Dictionary<(string kind, string job, string location, int index), TimeSpan> _offsets;
        private readonly DateTime _startUtc;
        private readonly double _scale;

        public PerfSplaySchedule(PerfConfig config, IReadOnlyList<Location> locations, DateTime nowUtc)
        {
            _offsets = PerfSplay.BuildOffsets(config, locations);
            _startUtc = nowUtc;

            // Anchor on the top of the minute. A run that started late squeezes into what's left of the window
            // rather than spilling into the next minute, so the schedule catches back up on its own.
            var window = PerfSplay.Window(config);
            var minuteStart = new DateTime(nowUtc.Year, nowUtc.Month, nowUtc.Day, nowUtc.Hour, nowUtc.Minute, 0, DateTimeKind.Utc);
            var remaining = minuteStart + window - nowUtc;
            _scale = window > TimeSpan.Zero && remaining > TimeSpan.Zero ? remaining / window : 0;
        }

        /// <summary>When to send this probe. Probes that opted out of splaying go immediately.</summary>
        public DateTime SlotFor(string kind, string job, string location, int index = 0) =>
            _offsets.TryGetValue((kind, job, location, index), out var offset) ? _startUtc + offset * _scale : _startUtc;
    }
}
