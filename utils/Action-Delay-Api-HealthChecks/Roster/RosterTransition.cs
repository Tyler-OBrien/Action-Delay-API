using Action_Delay_Api_HealthChecks.Models;

namespace Action_Delay_Api_HealthChecks.Roster
{
    public enum TransitionKind
    {
        NodeDown,
        NodeRecovered,
        FamilyDown,
        FamilyRecovered,
        BreakOpen,
        BreakOpenCleared,
        Reminder
    }

    public class RosterTransition
    {
        public TransitionKind Kind { get; init; }

        public string Location { get; init; } = string.Empty;

        /// <summary>The family that changed, for Family* kinds.</summary>
        public NetType? Family { get; init; }

        public NetType? AdvertisedNetType { get; init; }

        /// <summary>Joined probe errors.</summary>
        public string? Detail { get; init; }

        public TimeSpan? Duration { get; init; }

        /// <summary>Set when the location's family was pinned by config rather than by health.</summary>
        public bool ConfigPinned { get; init; }

        public LocationNetPolicy Policy { get; init; } = LocationNetPolicy.Auto;

        public int Affected { get; init; }

        public int Total { get; init; }

        /// <summary>Reminder only - current roster shape.</summary>
        public IReadOnlyList<string>? DownLocations { get; init; }

        public IReadOnlyList<string>? PinnedLocations { get; init; }
    }
}
