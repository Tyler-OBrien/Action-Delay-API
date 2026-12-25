using System.Collections.Concurrent;
using Action_Delay_Api_HealthChecks;
using Action_Delay_Api_HealthChecks.Models;
using Action_Delay_Api_HealthChecks.Roster;
using FluentResults;
using Microsoft.Extensions.Logging.Abstractions;

namespace Action_Delay_Api_HealthChecks_Tests
{
    public class LocationProberTests
    {
        private static RosterOptions Options(params ProbeTarget[] targets) => new()
        {
            ProbeTimeoutMs = 1_000,
            ProbeTargets = targets.ToList()
        };

        private static ProbeTarget Target(string name) => new()
        {
            Name = name,
            V4Url = $"https://v4.{name}.test/",
            V6Url = $"https://v6.{name}.test/"
        };

        private static LocationProber Prober(FakeNatsQueue queue, RosterOptions options) =>
            new(queue, options, NullLogger<LocationProber>.Instance);

        [Fact]
        public async Task Race_FirstSuccessWins_AndReportsWhichTargetAnswered()
        {
            var options = Options(Target("slow"), Target("fast"));
            var queue = new FakeNatsQueue
            {
                Handler = async (request, token) =>
                {
                    if (request.URL.Contains("slow"))
                        await Task.Delay(5_000, token);
                    return true;
                }
            };

            var result = await Prober(queue, options)
                .ProbeLocation(new Location { Name = "LAX" }, CancellationToken.None);

            Assert.True(result.IPv4!.Up);
            Assert.Equal("fast", result.IPv4.WonBy);
        }

        [Fact]
        public async Task Race_CancelsTheLosersOnceAWinnerIsFound()
        {
            var options = Options(Target("slow"), Target("fast"));
            var queue = new FakeNatsQueue
            {
                Handler = async (request, token) =>
                {
                    if (request.URL.Contains("slow"))
                        await Task.Delay(30_000, token);
                    return true;
                }
            };

            await Prober(queue, options).ProbeLocation(new Location { Name = "LAX" }, CancellationToken.None);

            Assert.True(queue.SawCancellation);
        }

        [Fact]
        public async Task Race_FamilyIsOnlyDownWhenEveryTargetFails_AndKeepsEveryError()
        {
            var options = Options(Target("alpha"), Target("beta"));
            var queue = new FakeNatsQueue { Handler = (_, _) => Task.FromResult(false) };

            var result = await Prober(queue, options)
                .ProbeLocation(new Location { Name = "LAX" }, CancellationToken.None);

            Assert.False(result.IPv4!.Up);
            Assert.Contains("alpha", result.IPv4.Error!);
            Assert.Contains("beta", result.IPv4.Error!);
            Assert.True(result.AllProbedFamiliesDown);
        }

        [Fact]
        public async Task Race_RetriesTheWholeRaceOnceBeforeGivingUp()
        {
            var options = Options(Target("alpha"));
            var queue = new FakeNatsQueue { Handler = (_, _) => Task.FromResult(false) };

            await Prober(queue, options).ProbeLocation(new Location { Name = "LAX" }, CancellationToken.None);

            // One target, two families, two rounds each.
            Assert.Equal(4, queue.CallCount);
        }

        [Fact]
        public async Task Race_OneHealthyFamilyDoesNotMaskTheOther()
        {
            var options = Options(Target("alpha"));
            var queue = new FakeNatsQueue
            {
                // v6 hostname is dead everywhere, v4 is fine.
                Handler = (request, _) => Task.FromResult(request.URL.Contains("v6.") == false)
            };

            var result = await Prober(queue, options)
                .ProbeLocation(new Location { Name = "LAX" }, CancellationToken.None);

            Assert.True(result.IPv4!.Up);
            Assert.False(result.IPv6!.Up);
        }

        [Fact]
        public async Task Probe_AlwaysForcesAnExplicitFamily_NeverEither()
        {
            // The whole design rests on this: an Either probe lets the worker fall back to the other
            // family and a dead IPv6 comes back clean.
            var options = Options(Target("alpha"));
            var queue = new FakeNatsQueue { Handler = (_, _) => Task.FromResult(true) };

            await Prober(queue, options).ProbeLocation(new Location { Name = "LAX" }, CancellationToken.None);

            Assert.NotEmpty(queue.SeenNetTypes);
            Assert.DoesNotContain(NetType.Either, queue.SeenNetTypes);
            Assert.Contains(NetType.IPv4, queue.SeenNetTypes);
            Assert.Contains(NetType.IPv6, queue.SeenNetTypes);
        }

        [Fact]
        public async Task HardNetTypeOverride_ProbesOnlyThatFamily()
        {
            var options = Options(Target("alpha"));
            var queue = new FakeNatsQueue { Handler = (_, _) => Task.FromResult(true) };

            var result = await Prober(queue, options)
                .ProbeLocation(new Location { Name = "HKG", NetType = NetType.IPv4 }, CancellationToken.None);

            Assert.NotNull(result.IPv4);
            Assert.Null(result.IPv6);
            Assert.DoesNotContain(NetType.IPv6, queue.SeenNetTypes);
        }

        [Fact]
        public async Task FamilyWithNoConfiguredUrl_IsReportedDownWithAClearReason()
        {
            var options = Options(new ProbeTarget { Name = "v4only", V4Url = "https://v4.only.test/" });
            var queue = new FakeNatsQueue { Handler = (_, _) => Task.FromResult(true) };

            var result = await Prober(queue, options)
                .ProbeLocation(new Location { Name = "LAX" }, CancellationToken.None);

            Assert.True(result.IPv4!.Up);
            Assert.False(result.IPv6!.Up);
            Assert.Contains("no probe target", result.IPv6.Error!);
        }

        private sealed class FakeNatsQueue() : NATSQueue(new LocalConfig { NATSConnectionURL = "nats://127.0.0.1:1" },
            NullLogger<NATSQueue>.Instance)
        {
            private int _callCount;

            public required Func<NATSHttpRequest, CancellationToken, Task<bool>> Handler { get; init; }

            public ConcurrentBag<NetType> SeenNetTypes { get; } = new();

            public int CallCount => _callCount;

            public bool SawCancellation { get; private set; }

            public override async Task<Result<SerializableHttpResponse>> HTTP(NATSHttpRequest request,
                Location location, CancellationToken token, int secondsTimeout = 30)
            {
                Interlocked.Increment(ref _callCount);
                if (request.NetType is not null)
                    SeenNetTypes.Add(request.NetType.Value);

                try
                {
                    var success = await Handler(request, token);
                    return success
                        ? Result.Ok(new SerializableHttpResponse { WasSuccess = true })
                        : Result.Fail<SerializableHttpResponse>($"probe failed for {request.URL}");
                }
                catch (OperationCanceledException)
                {
                    SawCancellation = true;
                    throw;
                }
            }
        }
    }
}
