using Action_Delay_Api_HealthChecks.Models;
using Action_Delay_Api_HealthChecks.Models.Roster;

namespace Action_Delay_Api_HealthChecks.Roster
{
    public class RosterEvaluationResult
    {
        public required RosterState State { get; init; }

        public required RosterResponse Response { get; init; }

        public required IReadOnlyList<RosterTransition> Transitions { get; init; }

        public bool BreakOpen { get; init; }
    }

    /// <summary>
    /// Pure. Probe results plus the previous state in, new state plus the roster to serve out.
    /// No I/O, so the policy table, hysteresis and the break-open rail are all testable without NATS.
    /// </summary>
    public class RosterEvaluator
    {
        private readonly LocalConfig _config;
        private readonly RosterOptions _options;
        private readonly TimeProvider _timeProvider;

        public RosterEvaluator(LocalConfig config, RosterOptions options, TimeProvider? timeProvider = null)
        {
            _config = config;
            _options = options;
            _timeProvider = timeProvider ?? TimeProvider.System;
        }

        /// <summary>
        /// Which NetType we advertise, and whether the location stays in the roster.
        /// <paramref name="v4Up"/>/<paramref name="v6Up"/> are the debounced family verdicts;
        /// null means the family was not probed.
        /// </summary>
        public static (bool Disabled, NetType? Advertised) Decide(Location location, bool? v4Up, bool? v6Up)
        {
            // Hard config override: only that family counts, and it is never widened to the other.
            if (location.NetType == NetType.IPv4)
                return (v4Up != true, NetType.IPv4);
            if (location.NetType == NetType.IPv6)
                return (v6Up != true, NetType.IPv6);

            var up4 = v4Up == true;
            var up6 = v6Up == true;

            if (up4 == false && up6 == false)
                return (true, location.NetType);

            return (location.Policy ?? LocationNetPolicy.Auto) switch
            {
                LocationNetPolicy.V6PreferredFallback => (false, up6 ? NetType.IPv6 : NetType.IPv4),
                LocationNetPolicy.V4PreferredFallback => (false, up4 ? NetType.IPv4 : NetType.IPv6),
                // Auto: only narrow when a family is actually dead, otherwise leave config alone.
                _ => (false, up4 && up6 ? location.NetType : up4 ? NetType.IPv4 : NetType.IPv6)
            };
        }

        public RosterEvaluationResult Evaluate(RosterState previous, IReadOnlyList<LocationProbeResult> probes,
            bool natsConnected, bool suppressAlerts)
        {
            var now = _timeProvider.GetUtcNow().UtcDateTime;
            var candidate = previous.Clone();
            var transitions = new List<RosterTransition>();

            var configured = _config.Locations ?? new List<Location>();
            var enabledInConfig = configured.Where(location => location.Disabled == false).ToList();

            // Advance hysteresis into the candidate, then decide whether we are allowed to keep it.
            var verdicts = new Dictionary<string, (bool Disabled, NetType? Advertised)>(StringComparer.OrdinalIgnoreCase);
            foreach (var probe in probes)
            {
                var state = GetOrAdd(candidate, probe.Location.Name);

                ApplyFamily(state.IPv4, probe.IPv4, now);
                ApplyFamily(state.IPv6, probe.IPv6, now);

                var v4Up = probe.IPv4 is null ? (bool?)null : state.IPv4.Up;
                var v6Up = probe.IPv6 is null ? (bool?)null : state.IPv6.Up;

                verdicts[probe.Location.Name] = Decide(probe.Location, v4Up, v6Up);
            }

            var wouldDisable = verdicts.Count(pair => pair.Value.Disabled);
            var breakOpenReason = DetermineBreakOpen(natsConnected, wouldDisable, enabledInConfig.Count);

            if (breakOpenReason is not null)
            {
                // Freeze every counter. If they kept advancing through a NATS outage they would all cross
                // the threshold while we were broken open, and the whole fleet would drop the moment the
                // rail cleared.
                var frozen = previous.Clone();
                frozen.BreakOpenActive = true;

                if (previous.BreakOpenActive == false ||
                    ShouldRepeat(previous.LastBreakOpenAlertUtc, now, _options.ReNotifyMinutes))
                {
                    frozen.LastBreakOpenAlertUtc = now;
                    if (suppressAlerts == false)
                        transitions.Add(new RosterTransition
                        {
                            Kind = TransitionKind.BreakOpen,
                            Location = _config.LocationName ?? string.Empty,
                            Detail = breakOpenReason,
                            Affected = wouldDisable,
                            Total = enabledInConfig.Count
                        });
                }

                return new RosterEvaluationResult
                {
                    State = frozen,
                    Response = RosterStore.BuildFromConfig(_config, _options, RosterStatus.BrokenOpen, breakOpenReason),
                    Transitions = transitions,
                    BreakOpen = true
                };
            }

            if (previous.BreakOpenActive && suppressAlerts == false)
                transitions.Add(new RosterTransition
                {
                    Kind = TransitionKind.BreakOpenCleared,
                    Location = _config.LocationName ?? string.Empty,
                    Affected = enabledInConfig.Count - wouldDisable,
                    Total = enabledInConfig.Count
                });

            candidate.BreakOpenActive = false;

            var entries = new List<RosterLocationEntry>();
            foreach (var location in configured)
            {
                var entry = RosterLocationEntry.FromConfig(location);

                if (location.Disabled)
                {
                    // Quick-disabled in config: never probed, passed through so consumers still see it.
                    entries.Add(entry);
                    continue;
                }

                if (verdicts.TryGetValue(location.Name, out var verdict) == false)
                {
                    entries.Add(entry);
                    continue;
                }

                var state = GetOrAdd(candidate, location.Name);
                var probe = probes.First(result =>
                    string.Equals(result.Location.Name, location.Name, StringComparison.OrdinalIgnoreCase));

                entry.Disabled = verdict.Disabled;
                entry.NetType = verdict.Advertised;

                var changed = state.Disabled != verdict.Disabled || state.AdvertisedNetType != verdict.Advertised;
                if (changed || state.SinceUtc is null)
                    state.SinceUtc = now;

                var duration = state.SinceUtc is null ? (TimeSpan?)null : now - state.SinceUtc.Value;
                state.Disabled = verdict.Disabled;
                state.AdvertisedNetType = verdict.Advertised;

                var canonical = CanonicalState.For(verdict.Disabled, verdict.Advertised);
                if (state.AlertedState != canonical)
                {
                    var transition = BuildTransition(location, state, canonical, probe, duration);
                    if (transition is not null && suppressAlerts == false)
                        transitions.Add(transition);
                    state.AlertedState = canonical;
                }

                entry.Diagnostics = new RosterDiagnostics
                {
                    Policy = (location.Policy ?? LocationNetPolicy.Auto).ToString(),
                    ConfiguredNetType = location.NetType,
                    SinceUtc = state.SinceUtc,
                    IPv4 = probe.IPv4 is null ? null : ToDiagnostics(state.IPv4),
                    IPv6 = probe.IPv6 is null ? null : ToDiagnostics(state.IPv6)
                };

                entries.Add(entry);
            }

            var downNames = entries.Where(entry => entry.Disabled).Select(entry => entry.Name).ToList();
            var pinnedNames = entries
                .Where(entry => entry.Disabled == false && entry.NetType is NetType.IPv4 or NetType.IPv6)
                .Select(entry => entry.Name).ToList();

            // Anything we just said counts as a notification, so the reminder clock is "time since we
            // last spoke" rather than "time since the last reminder". Without this the first reminder
            // lands one cycle after the alert that caused it.
            if (transitions.Count > 0)
                candidate.LastReminderUtc = now;

            var degraded = downNames.Count > 0 || pinnedNames.Count > 0;
            if (degraded && transitions.Count == 0 && suppressAlerts == false &&
                ShouldRepeat(candidate.LastReminderUtc, now, _options.ReNotifyMinutes))
            {
                candidate.LastReminderUtc = now;
                transitions.Add(new RosterTransition
                {
                    Kind = TransitionKind.Reminder,
                    Location = _config.LocationName ?? string.Empty,
                    DownLocations = downNames,
                    PinnedLocations = pinnedNames
                });
            }

            candidate.SavedAtUtc = now;

            var response = new RosterResponse
            {
                GeneratedAtUtc = now,
                Producer = _config.LocationName ?? string.Empty,
                CycleIntervalSeconds = _options.CheckIntervalSeconds,
                Status = degraded ? RosterStatus.Degraded : RosterStatus.Healthy,
                StatusReason = degraded
                    ? $"{downNames.Count} location(s) removed, {pinnedNames.Count} pinned to a single family."
                    : null,
                TotalConfigured = entries.Count,
                EnabledCount = entries.Count(entry => entry.Disabled == false),
                Locations = entries
            };

            return new RosterEvaluationResult
            {
                State = candidate,
                Response = response,
                Transitions = transitions,
                BreakOpen = false
            };
        }

        private string? DetermineBreakOpen(bool natsConnected, int wouldDisable, int enabledCount)
        {
            if (natsConnected == false)
                return "the local NATS connection is not open";

            if (enabledCount > 0 && wouldDisable > enabledCount * _options.BreakOpenFraction)
                return
                    $"{wouldDisable}/{enabledCount} locations failing every probed family (over {_options.BreakOpenFraction:P0})";

            return null;
        }

        private void ApplyFamily(FamilyState state, FamilyProbeResult? probe, DateTime now)
        {
            if (probe is null)
                return;

            state.LastError = probe.Error;
            state.WonBy = probe.WonBy;

            if (probe.Up)
            {
                state.ConsecutiveFailures = 0;
                state.ConsecutiveSuccesses++;
                state.LastSuccessUtc = now;

                if (state.Up == false && state.ConsecutiveSuccesses >= _options.SuccessesToEnable)
                    state.Up = true;

                return;
            }

            state.ConsecutiveSuccesses = 0;
            state.ConsecutiveFailures++;

            if (state.Up && state.ConsecutiveFailures >= _options.FailuresToDisable)
                state.Up = false;
        }

        /// <summary>
        /// Null when the change is not worth saying out loud - notably reaching a healthy state from an
        /// unknown one, which is what every location does on a cold start or when newly added to config.
        /// </summary>
        private static RosterTransition? BuildTransition(Location location, LocationState state, string canonical,
            LocationProbeResult probe, TimeSpan? duration)
        {
            var policy = location.Policy ?? LocationNetPolicy.Auto;
            var configPinned = location.NetType is NetType.IPv4 or NetType.IPv6;
            var name = location.DisplayName ?? location.Name;

            if (canonical == CanonicalState.Down)
                return new RosterTransition
                {
                    Kind = TransitionKind.NodeDown,
                    Location = name,
                    ConfigPinned = configPinned,
                    Policy = policy,
                    Detail = DescribeFailures(probe)
                };

            if (state.AlertedState == CanonicalState.Down)
                return new RosterTransition
                {
                    Kind = TransitionKind.NodeRecovered,
                    Location = name,
                    Policy = policy,
                    Duration = duration,
                    AdvertisedNetType = state.AdvertisedNetType
                };

            if (canonical == CanonicalState.Ok)
            {
                var wasNarrowed = state.AlertedState is CanonicalState.V4Only or CanonicalState.V6Only;
                if (wasNarrowed == false)
                    return null;

                return new RosterTransition
                {
                    Kind = TransitionKind.FamilyRecovered,
                    Location = name,
                    Family = state.AlertedState == CanonicalState.V4Only ? NetType.IPv6 : NetType.IPv4,
                    Policy = policy,
                    Duration = duration,
                    AdvertisedNetType = state.AdvertisedNetType
                };
            }

            var downFamily = canonical == CanonicalState.V4Only ? NetType.IPv6 : NetType.IPv4;

            return new RosterTransition
            {
                Kind = TransitionKind.FamilyDown,
                Location = name,
                Family = downFamily,
                AdvertisedNetType = state.AdvertisedNetType,
                Policy = policy,
                Detail = downFamily == NetType.IPv6 ? probe.IPv6?.Error : probe.IPv4?.Error
            };
        }

        private static string DescribeFailures(LocationProbeResult probe)
        {
            var parts = new List<string>();
            if (probe.IPv4 is { Up: false })
                parts.Add($"v4: {probe.IPv4.Error}");
            if (probe.IPv6 is { Up: false })
                parts.Add($"v6: {probe.IPv6.Error}");
            return string.Join(". ", parts);
        }

        private static RosterFamilyDiagnostics ToDiagnostics(FamilyState state) => new()
        {
            Up = state.Up,
            ConsecutiveFailures = state.ConsecutiveFailures,
            WonBy = state.WonBy,
            LastError = state.LastError
        };

        private static bool ShouldRepeat(DateTime? last, DateTime now, int minutes) =>
            last is null || now - last.Value >= TimeSpan.FromMinutes(minutes);

        private static LocationState GetOrAdd(RosterState state, string name)
        {
            if (state.Locations.TryGetValue(name, out var existing))
                return existing;

            var created = new LocationState();
            state.Locations[name] = created;
            return created;
        }
    }
}
