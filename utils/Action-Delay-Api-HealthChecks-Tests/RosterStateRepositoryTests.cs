using Action_Delay_Api_HealthChecks.Models;
using Action_Delay_Api_HealthChecks.Roster;
using Microsoft.Extensions.Logging.Abstractions;

namespace Action_Delay_Api_HealthChecks_Tests
{
    public class RosterStateRepositoryTests : IDisposable
    {
        private readonly string _directory =
            Path.Combine(Path.GetTempPath(), $"roster-state-{Guid.NewGuid():N}");

        public void Dispose()
        {
            if (Directory.Exists(_directory))
                Directory.Delete(_directory, true);
        }

        private RosterStateRepository Repository(int maxAgeMinutes = 60) => new(new RosterOptions
        {
            StatePath = Path.Combine(_directory, "roster-state.json"),
            StateMaxAgeMinutes = maxAgeMinutes
        }, NullLogger<RosterStateRepository>.Instance);

        [Fact]
        public void RoundTrips_TheFullState()
        {
            var repository = Repository();
            var state = new RosterState
            {
                SavedAtUtc = DateTime.UtcNow,
                BreakOpenActive = true,
                LastReminderUtc = DateTime.UtcNow.AddMinutes(-5),
                Locations =
                {
                    ["LAX"] = new LocationState
                    {
                        Disabled = true,
                        AdvertisedNetType = NetType.IPv6,
                        AlertedState = CanonicalState.Down,
                        SinceUtc = DateTime.UtcNow.AddMinutes(-9),
                        IPv4 = new FamilyState { Up = false, ConsecutiveFailures = 7, LastError = "boom" },
                        IPv6 = new FamilyState { Up = true, ConsecutiveSuccesses = 3, WonBy = "tyler" }
                    }
                }
            };

            repository.Save(state);
            var loaded = repository.Load();

            Assert.NotNull(loaded);
            Assert.True(loaded!.BreakOpenActive);

            var location = loaded.Locations["LAX"];
            Assert.True(location.Disabled);
            Assert.Equal(NetType.IPv6, location.AdvertisedNetType);
            Assert.Equal(CanonicalState.Down, location.AlertedState);
            Assert.Equal(7, location.IPv4.ConsecutiveFailures);
            Assert.Equal("boom", location.IPv4.LastError);
            Assert.Equal("tyler", location.IPv6.WonBy);
        }

        [Fact]
        public void Load_ReturnsNullWhenThereIsNoSnapshot()
        {
            Assert.Null(Repository().Load());
        }

        [Fact]
        public void Load_RejectsAStaleSnapshotSoWeDoNotServeAnOldRoster()
        {
            var repository = Repository();
            repository.Save(new RosterState { SavedAtUtc = DateTime.UtcNow.AddHours(-3) });

            Assert.Null(repository.Load());
        }

        [Fact]
        public void Load_RecoversFromACorruptSnapshotInsteadOfThrowing()
        {
            var repository = Repository();
            Directory.CreateDirectory(_directory);
            File.WriteAllText(repository.Path, "{ this is not json");

            Assert.Null(repository.Load());
        }

        [Fact]
        public void Save_CreatesTheDirectoryAndLeavesNoTempFileBehind()
        {
            var repository = Repository();
            repository.Save(new RosterState { SavedAtUtc = DateTime.UtcNow });

            Assert.True(File.Exists(repository.Path));
            Assert.False(File.Exists(repository.Path + ".tmp"));
        }

        [Fact]
        public void Save_OverwritesAnExistingSnapshot()
        {
            var repository = Repository();
            repository.Save(new RosterState { SavedAtUtc = DateTime.UtcNow, BreakOpenActive = true });
            repository.Save(new RosterState { SavedAtUtc = DateTime.UtcNow, BreakOpenActive = false });

            Assert.False(repository.Load()!.BreakOpenActive);
        }
    }
}
