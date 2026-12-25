using Action_Delay_Api_HealthChecks.Models;

namespace Action_Delay_Api_HealthChecks.Roster
{
    public class FamilyProbeResult
    {
        public NetType Family { get; init; }

        public bool Up { get; init; }

        /// <summary>Which target won the race. Null when the family is down.</summary>
        public string? WonBy { get; init; }

        /// <summary>Every target's error, joined. Null when the family is up.</summary>
        public string? Error { get; init; }
    }

    public class LocationProbeResult
    {
        public required Location Location { get; init; }

        public FamilyProbeResult? IPv4 { get; init; }

        public FamilyProbeResult? IPv6 { get; init; }

        /// <summary>True when every family we actually probed came back down.</summary>
        public bool AllProbedFamiliesDown =>
            (IPv4 is null || IPv4.Up == false) && (IPv6 is null || IPv6.Up == false);
    }

    /// <summary>
    /// Probes each address family independently. A NetType.Either probe is useless here: the edge worker
    /// resolves A and AAAA together and connects to whichever answers first, so a location with entirely
    /// dead IPv6 still comes back clean. Every verdict has to come from an explicitly forced family.
    /// </summary>
    public class LocationProber
    {
        private static readonly NetType[] BothFamilies = { NetType.IPv4, NetType.IPv6 };

        private readonly ILogger<LocationProber> _logger;
        private readonly NATSQueue _natsQueue;
        private readonly RosterOptions _options;

        public LocationProber(NATSQueue natsQueue, RosterOptions options, ILogger<LocationProber> logger)
        {
            _natsQueue = natsQueue;
            _options = options;
            _logger = logger;
        }

        /// <summary>Hard NetType override wins and is never widened; otherwise both families are measured.</summary>
        public static IReadOnlyList<NetType> FamiliesFor(Location location) => location.NetType switch
        {
            NetType.IPv4 => new[] { NetType.IPv4 },
            NetType.IPv6 => new[] { NetType.IPv6 },
            _ => BothFamilies
        };

        public async Task<IReadOnlyList<LocationProbeResult>> ProbeAll(IEnumerable<Location> locations,
            CancellationToken token)
        {
            using var gate = new SemaphoreSlim(16);

            var tasks = locations.Select(async location =>
            {
                await gate.WaitAsync(token);
                try
                {
                    return await ProbeLocation(location, token);
                }
                finally
                {
                    gate.Release();
                }
            });

            return await Task.WhenAll(tasks);
        }

        public async Task<LocationProbeResult> ProbeLocation(Location location, CancellationToken token)
        {
            var families = FamiliesFor(location);

            var ipv4Task = families.Contains(NetType.IPv4) ? ProbeFamily(location, NetType.IPv4, token) : null;
            var ipv6Task = families.Contains(NetType.IPv6) ? ProbeFamily(location, NetType.IPv6, token) : null;

            var result = new LocationProbeResult
            {
                Location = location,
                IPv4 = ipv4Task is null ? null : await ipv4Task,
                IPv6 = ipv6Task is null ? null : await ipv6Task
            };

            _logger.LogInformation(
                $"Probed {location.DisplayName ?? location.Name}: v4={Describe(result.IPv4)} v6={Describe(result.IPv6)}");

            return result;
        }

        private static string Describe(FamilyProbeResult? family) => family switch
        {
            null => "n/a",
            { Up: true } => $"up ({family.WonBy})",
            _ => $"DOWN ({family.Error})"
        };

        /// <summary>One raced round, then a single retry. Hysteresis does the rest of the damping.</summary>
        private async Task<FamilyProbeResult> ProbeFamily(Location location, NetType family, CancellationToken token)
        {
            var result = await RaceTargets(location, family, token);
            if (result.Up || token.IsCancellationRequested)
                return result;

            await Task.Delay(250, token);
            return await RaceTargets(location, family, token);
        }

        private async Task<FamilyProbeResult> RaceTargets(Location location, NetType family, CancellationToken token)
        {
            var targets = _options.ProbeTargets
                .Where(target => string.IsNullOrWhiteSpace(target.UrlFor(family)) == false)
                .ToList();

            if (targets.Count == 0)
                return new FamilyProbeResult
                {
                    Family = family,
                    Up = false,
                    Error = $"no probe target configured with a {family} url"
                };

            using var raceCts = CancellationTokenSource.CreateLinkedTokenSource(token);

            var running = new Dictionary<Task<string?>, ProbeTarget>();
            foreach (var target in targets)
                running.Add(ProbeOneTarget(location, target, family, raceCts.Token), target);

            var errors = new List<string>();

            while (running.Count > 0)
            {
                var finished = await Task.WhenAny(running.Keys);
                var target = running[finished];
                running.Remove(finished);

                var error = await finished;
                if (error is null)
                {
                    // Winner - stop the losers. They swallow the cancellation internally.
                    raceCts.Cancel();
                    return new FamilyProbeResult { Family = family, Up = true, WonBy = target.Name };
                }

                errors.Add($"{target.Name}: {error}");
            }

            return new FamilyProbeResult { Family = family, Up = false, Error = string.Join("; ", errors) };
        }

        /// <summary>Returns null on success, otherwise the failure reason. Never throws.</summary>
        private async Task<string?> ProbeOneTarget(Location location, ProbeTarget target, NetType family,
            CancellationToken token)
        {
            try
            {
                var request = new NATSHttpRequest
                {
                    Headers = new Dictionary<string, string>
                    {
                        { "User-Agent", "Action-Delay-API Health Checks" },
                        { "Worker", location.DisplayName ?? location.Name }
                    },
                    URL = target.UrlFor(family)!,
                    TimeoutMs = _options.ProbeTimeoutMs,
                    EnableConnectionReuse = true,
                    Method = MethodType.GET,
                    ReturnBody = false,
                    RetriesCount = 1,
                    ReturnBodyOnError = true
                };

                request.SetDefaultsFromLocation(location);
                // Must come after SetDefaultsFromLocation, which would otherwise hand us Either.
                request.NetType = family;

                var timeoutSeconds = Math.Max(5, (_options.ProbeTimeoutMs / 1000) + 4);
                var response = await _natsQueue.HTTP(request, location, token, timeoutSeconds);

                if (response.IsFailed || response.ValueOrDefault == null)
                    return response.Errors?.FirstOrDefault()?.Message ?? "unknown NATS failure";

                var message = response.ValueOrDefault;
                if (message.ProxyFailure)
                    return $"proxy failure: {message.Info}";
                if (message.WasSuccess == false)
                    return $"request failed: {message.Info}";

                return null;
            }
            catch (Exception ex)
            {
                return ex.Message;
            }
        }
    }
}
