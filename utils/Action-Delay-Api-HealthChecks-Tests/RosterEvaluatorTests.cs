using Action_Delay_Api_HealthChecks;
using Action_Delay_Api_HealthChecks.Models;
using Action_Delay_Api_HealthChecks.Models.Roster;
using Action_Delay_Api_HealthChecks.Roster;

namespace Action_Delay_Api_HealthChecks_Tests
{
    public class RosterEvaluatorTests
    {
        private static readonly DateTime Now = new(2026, 7, 25, 12, 0, 0, DateTimeKind.Utc);

        private static RosterOptions Options() => new()
        {
            CheckIntervalSeconds = 30,
            FailuresToDisable = 4,
            SuccessesToEnable = 6,
            BreakOpenFraction = 0.80,
            ReNotifyMinutes = 60
        };

        private static LocalConfig Config(params Location[] locations) => new()
        {
            LocationName = "PDX",
            Locations = locations.ToList()
        };

        private static RosterEvaluator Evaluator(LocalConfig config, RosterOptions? options = null) =>
            new(config, options ?? Options(), new FakeTimeProvider(Now));

        private static LocationProbeResult Probe(Location location, bool? v4Up, bool? v6Up) => new()
        {
            Location = location,
            IPv4 = v4Up is null
                ? null
                : new FamilyProbeResult
                    { Family = NetType.IPv4, Up = v4Up.Value, Error = v4Up.Value ? null : "v4 boom" },
            IPv6 = v6Up is null
                ? null
                : new FamilyProbeResult
                    { Family = NetType.IPv6, Up = v6Up.Value, Error = v6Up.Value ? null : "v6 boom" }
        };

        /// <summary>Drive a location through N identical cycles, returning the final result.</summary>
        private static RosterEvaluationResult RunCycles(LocalConfig config, Location location, bool? v4Up, bool? v6Up,
            int cycles, RosterState? seed = null, RosterOptions? options = null)
        {
            var evaluator = Evaluator(config, options);
            var state = seed ?? new RosterState();
            RosterEvaluationResult result = null!;

            for (var i = 0; i < cycles; i++)
            {
                result = evaluator.Evaluate(state, new[] { Probe(location, v4Up, v6Up) }, true, false);
                state = result.State;
            }

            return result;
        }

        private static RosterLocationEntry Entry(RosterEvaluationResult result, string name) =>
            result.Response.Locations.Single(entry => entry.Name == name);

        // ---- Decide: the policy table ----------------------------------------------------------

        [Theory]
        // Auto
        [InlineData(null, null, true, true, false, null)]
        [InlineData(null, null, true, false, false, NetType.IPv4)]
        [InlineData(null, null, false, true, false, NetType.IPv6)]
        [InlineData(null, null, false, false, true, null)]
        // V6PreferredFallback: v6 up wins even when v4 is healthy
        [InlineData(null, LocationNetPolicy.V6PreferredFallback, true, true, false, NetType.IPv6)]
        [InlineData(null, LocationNetPolicy.V6PreferredFallback, true, false, false, NetType.IPv4)]
        [InlineData(null, LocationNetPolicy.V6PreferredFallback, false, true, false, NetType.IPv6)]
        [InlineData(null, LocationNetPolicy.V6PreferredFallback, false, false, true, null)]
        // V4PreferredFallback
        [InlineData(null, LocationNetPolicy.V4PreferredFallback, true, true, false, NetType.IPv4)]
        [InlineData(null, LocationNetPolicy.V4PreferredFallback, false, true, false, NetType.IPv6)]
        [InlineData(null, LocationNetPolicy.V4PreferredFallback, false, false, true, null)]
        public void Decide_FollowsPolicyTable(NetType? configured, LocationNetPolicy? policy, bool v4Up, bool v6Up,
            bool expectDisabled, NetType? expectAdvertised)
        {
            var location = new Location { Name = "LAX", NetType = configured, Policy = policy };

            var (disabled, advertised) = RosterEvaluator.Decide(location, v4Up, v6Up);

            Assert.Equal(expectDisabled, disabled);
            Assert.Equal(expectAdvertised, advertised);
        }

        [Theory]
        [InlineData(NetType.IPv4, true, NetType.IPv4)]
        [InlineData(NetType.IPv6, true, NetType.IPv6)]
        public void Decide_HardOverride_StaysOnItsFamily(NetType configured, bool familyUp, NetType expected)
        {
            var location = new Location { Name = "HKG", NetType = configured };
            var v4Up = configured == NetType.IPv4 ? familyUp : (bool?)null;
            var v6Up = configured == NetType.IPv6 ? familyUp : (bool?)null;

            var (disabled, advertised) = RosterEvaluator.Decide(location, v4Up, v6Up);

            Assert.False(disabled);
            Assert.Equal(expected, advertised);
        }

        [Fact]
        public void Decide_HardOverride_IsNeverWidenedToTheOtherFamily()
        {
            // IPv4 pinned by config and dead. The other family is healthy but must not be used.
            var location = new Location { Name = "HKG", NetType = NetType.IPv4 };

            var (disabled, advertised) = RosterEvaluator.Decide(location, false, true);

            Assert.True(disabled);
            Assert.Equal(NetType.IPv4, advertised);
        }

        // ---- Hysteresis -------------------------------------------------------------------------

        [Fact]
        public void Hysteresis_TakesExactlyFourFailuresToDisableAFamily()
        {
            var location = new Location { Name = "LAX" };
            var config = Config(location);

            Assert.Null(Entry(RunCycles(config, location, true, false, 3), "LAX").NetType);
            Assert.Equal(NetType.IPv4, Entry(RunCycles(config, location, true, false, 4), "LAX").NetType);
        }

        [Fact]
        public void Hysteresis_TakesExactlySixSuccessesToUnpin()
        {
            var location = new Location { Name = "LAX" };
            var config = Config(location);

            var down = RunCycles(config, location, true, false, 4);
            Assert.Equal(NetType.IPv4, Entry(down, "LAX").NetType);

            var almost = RunCycles(config, location, true, true, 5, down.State);
            Assert.Equal(NetType.IPv4, Entry(almost, "LAX").NetType);

            var recovered = RunCycles(config, location, true, true, 6, down.State);
            Assert.Null(Entry(recovered, "LAX").NetType);
        }

        [Fact]
        public void BothFamiliesDown_DisablesTheNode()
        {
            // Needs healthy peers, otherwise the break-open rail correctly refuses to disable the
            // entire roster - see BreakOpen_SmallRosterCannotDisableItsOnlyLocation.
            var dead = new Location { Name = "LAX" };
            var healthy = Enumerable.Range(0, 9).Select(i => new Location { Name = $"OK{i}" }).ToArray();
            var config = Config(healthy.Prepend(dead).ToArray());
            var evaluator = Evaluator(config);

            var state = new RosterState();
            RosterEvaluationResult result = null!;
            for (var cycle = 0; cycle < 4; cycle++)
            {
                var probes = healthy.Select(location => Probe(location, true, true))
                    .Prepend(Probe(dead, false, false)).ToList();
                result = evaluator.Evaluate(state, probes, true, false);
                state = result.State;
            }

            Assert.False(result.BreakOpen);
            Assert.True(Entry(result, "LAX").Disabled);
            Assert.Equal(9, result.Response.EnabledCount);
        }

        [Fact]
        public void BreakOpen_SmallRosterCannotDisableItsOnlyLocation()
        {
            // Documented consequence of a fraction-based rail: with one location, losing it is 100%
            // of the fleet, which is indistinguishable from this host being broken. We break open.
            var location = new Location { Name = "LAX" };
            var result = RunCycles(Config(location), location, false, false, 4);

            Assert.True(result.BreakOpen);
            Assert.False(Entry(result, "LAX").Disabled);
        }

        [Fact]
        public void ConfigDisabledLocation_IsServedThroughAndNeverProbed()
        {
            var enabled = new Location { Name = "LAX" };
            var disabled = new Location { Name = "CDG", Disabled = true };
            var config = Config(enabled, disabled);

            // Only LAX is probed - CDG must still appear, still disabled, with no diagnostics.
            var result = Evaluator(config).Evaluate(new RosterState(), new[] { Probe(enabled, true, true) }, true, false);

            var entry = Entry(result, "CDG");
            Assert.True(entry.Disabled);
            Assert.Null(entry.Diagnostics);
            Assert.Equal(2, result.Response.TotalConfigured);
            Assert.Equal(1, result.Response.EnabledCount);
        }

        // ---- Break-open rail --------------------------------------------------------------------

        [Fact]
        public void BreakOpen_TripsAboveThresholdAndServesConfiguredRoster()
        {
            var locations = Enumerable.Range(0, 10)
                .Select(i => new Location { Name = $"L{i}", NetType = i == 0 ? NetType.IPv6 : null })
                .ToArray();
            var config = Config(locations);
            var evaluator = Evaluator(config);

            // Drive 9 of 10 to failure, past the hysteresis threshold. 9/10 > 80%.
            var state = new RosterState();
            RosterEvaluationResult result = null!;
            for (var cycle = 0; cycle < 4; cycle++)
            {
                var probes = locations
                    .Select((location, index) => Probe(location, index == 0 ? true : false, index == 0 ? true : false))
                    .ToList();
                result = evaluator.Evaluate(state, probes, true, false);
                state = result.State;
            }

            Assert.True(result.BreakOpen);
            Assert.Equal(RosterStatus.BrokenOpen, result.Response.Status);
            // Configured roster, untouched: nothing disabled, the config NetType preserved.
            Assert.All(result.Response.Locations, entry => Assert.False(entry.Disabled));
            Assert.Equal(NetType.IPv6, Entry(result, "L0").NetType);
        }

        [Fact]
        public void BreakOpen_FreezesHysteresisCounters()
        {
            var locations = Enumerable.Range(0, 10).Select(i => new Location { Name = $"L{i}" }).ToArray();
            var config = Config(locations);
            var evaluator = Evaluator(config);

            var state = new RosterState();
            for (var cycle = 0; cycle < 10; cycle++)
            {
                var probes = locations.Select(location => Probe(location, false, false)).ToList();
                state = evaluator.Evaluate(state, probes, true, false).State;
            }

            // Counters advance for the 3 cycles before the rail trips, then freeze there. Ten cycles of
            // total failure must never push them over the threshold, or the whole fleet would drop the
            // instant the rail cleared.
            Assert.All(state.Locations.Values, location =>
            {
                Assert.Equal(3, location.IPv4.ConsecutiveFailures);
                Assert.Equal(3, location.IPv6.ConsecutiveFailures);
                Assert.True(location.IPv4.Up);
                Assert.False(location.Disabled);
            });
        }

        [Fact]
        public void BreakOpen_TripsImmediatelyWhenNatsIsDisconnected()
        {
            var location = new Location { Name = "LAX" };
            var config = Config(location);

            var result = Evaluator(config)
                .Evaluate(new RosterState(), new[] { Probe(location, true, true) }, natsConnected: false, false);

            Assert.True(result.BreakOpen);
            Assert.Contains("NATS", result.Response.StatusReason!);
        }

        [Fact]
        public void BreakOpen_DoesNotTripWhenOneFamilyFailsEverywhere()
        {
            // A probe-provider AAAA outage looks like this. Every node keeps working on v4, so the
            // node-level rail must stay out of the way and let them pin to IPv4.
            var locations = Enumerable.Range(0, 10).Select(i => new Location { Name = $"L{i}" }).ToArray();
            var config = Config(locations);
            var evaluator = Evaluator(config);

            var state = new RosterState();
            RosterEvaluationResult result = null!;
            for (var cycle = 0; cycle < 4; cycle++)
            {
                var probes = locations.Select(location => Probe(location, true, false)).ToList();
                result = evaluator.Evaluate(state, probes, true, false);
                state = result.State;
            }

            Assert.False(result.BreakOpen);
            Assert.All(result.Response.Locations, entry =>
            {
                Assert.False(entry.Disabled);
                Assert.Equal(NetType.IPv4, entry.NetType);
            });
        }

        // ---- Transitions ------------------------------------------------------------------------

        [Fact]
        public void HealthyLocation_OnColdStart_EmitsNoTransition()
        {
            var location = new Location { Name = "LAX" };
            var result = Evaluator(Config(location))
                .Evaluate(new RosterState(), new[] { Probe(location, true, true) }, true, false);

            Assert.Empty(result.Transitions);
        }

        [Fact]
        public void FamilyGoingDown_EmitsFamilyDownOnceNotEveryCycle()
        {
            var location = new Location { Name = "LAX" };
            var config = Config(location);
            var evaluator = Evaluator(config);

            var state = new RosterState();
            var emitted = new List<RosterTransition>();
            for (var cycle = 0; cycle < 8; cycle++)
            {
                var result = evaluator.Evaluate(state, new[] { Probe(location, true, false) }, true, false);
                state = result.State;
                emitted.AddRange(result.Transitions);
            }

            var familyDown = Assert.Single(emitted, transition => transition.Kind == TransitionKind.FamilyDown);
            Assert.Equal(NetType.IPv6, familyDown.Family);
            Assert.Equal(NetType.IPv4, familyDown.AdvertisedNetType);
        }

        [Fact]
        public void SuppressAlerts_StillAdvancesStateSoNothingReplaysLater()
        {
            var location = new Location { Name = "LAX" };
            var config = Config(location);
            var evaluator = Evaluator(config);

            var state = new RosterState();
            for (var cycle = 0; cycle < 4; cycle++)
                state = evaluator.Evaluate(state, new[] { Probe(location, true, false) }, true, suppressAlerts: true)
                    .State;

            // Nothing was sent, but the state moved on, so un-suppressing must not replay the alert.
            var next = evaluator.Evaluate(state, new[] { Probe(location, true, false) }, true, suppressAlerts: false);
            Assert.DoesNotContain(next.Transitions,
                transition => transition.Kind is TransitionKind.FamilyDown or TransitionKind.NodeDown);
            Assert.Equal(CanonicalState.V4Only, state.Locations["LAX"].AlertedState);
        }

        [Fact]
        public void NodeRecovery_EmitsRecoveredTransition()
        {
            var dead = new Location { Name = "LAX" };
            var healthy = Enumerable.Range(0, 9).Select(i => new Location { Name = $"OK{i}" }).ToArray();
            var config = Config(healthy.Prepend(dead).ToArray());
            var evaluator = Evaluator(config);

            RosterEvaluationResult Cycle(RosterState state, bool deadIsUp) => evaluator.Evaluate(state,
                healthy.Select(location => Probe(location, true, true))
                    .Prepend(Probe(dead, deadIsUp, deadIsUp)).ToList(), true, false);

            var state = new RosterState();
            RosterEvaluationResult result = null!;
            for (var cycle = 0; cycle < 4; cycle++)
            {
                result = Cycle(state, false);
                state = result.State;
            }

            Assert.Contains(result.Transitions, transition => transition.Kind == TransitionKind.NodeDown);

            for (var cycle = 0; cycle < 6; cycle++)
            {
                result = Cycle(state, true);
                state = result.State;
            }

            Assert.Contains(result.Transitions, transition => transition.Kind == TransitionKind.NodeRecovered);
            Assert.False(Entry(result, "LAX").Disabled);
        }

        [Fact]
        public void V6PreferredFallback_AdvertisesIPv6WhileBothFamiliesAreHealthy()
        {
            var location = new Location { Name = "AMS", Policy = LocationNetPolicy.V6PreferredFallback };
            var result = RunCycles(Config(location), location, true, true, 1);

            Assert.Equal(NetType.IPv6, Entry(result, "AMS").NetType);
            Assert.False(Entry(result, "AMS").Disabled);
        }

        [Fact]
        public void V6PreferredFallback_FallsBackToIPv4AfterHysteresis()
        {
            var location = new Location { Name = "AMS", Policy = LocationNetPolicy.V6PreferredFallback };
            var config = Config(location);

            Assert.Equal(NetType.IPv6, Entry(RunCycles(config, location, true, false, 3), "AMS").NetType);

            var fellBack = RunCycles(config, location, true, false, 4);
            Assert.Equal(NetType.IPv4, Entry(fellBack, "AMS").NetType);
            Assert.Contains(fellBack.Transitions, transition => transition.Kind == TransitionKind.FamilyDown);
        }

        [Fact]
        public void Diagnostics_ReportProbeDetailForBothFamilies()
        {
            var location = new Location { Name = "LAX" };
            var result = RunCycles(Config(location), location, true, false, 1);

            var diagnostics = Entry(result, "LAX").Diagnostics;
            Assert.NotNull(diagnostics);
            Assert.True(diagnostics!.IPv4!.Up);
            Assert.Equal("v6 boom", diagnostics.IPv6!.LastError);
            Assert.Equal(1, diagnostics.IPv6.ConsecutiveFailures);
            Assert.Equal(nameof(LocationNetPolicy.Auto), diagnostics.Policy);
        }

        private sealed class FakeTimeProvider(DateTime utcNow) : TimeProvider
        {
            public override DateTimeOffset GetUtcNow() => new(utcNow, TimeSpan.Zero);
        }
    }
}
