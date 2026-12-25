using Action_Delay_Api_HealthChecks.Models;

namespace Action_Delay_Api_HealthChecks.Roster
{
    public static class CanonicalState
    {
        public const string Ok = "ok";
        public const string Down = "down";
        public const string V4Only = "v4only";
        public const string V6Only = "v6only";

        public static string For(bool disabled, NetType? advertised)
        {
            if (disabled)
                return Down;

            return advertised switch
            {
                NetType.IPv4 => V4Only,
                NetType.IPv6 => V6Only,
                _ => Ok
            };
        }
    }

    public class FamilyState
    {
        /// <summary>Debounced verdict, not the last raw probe.</summary>
        public bool Up { get; set; } = true;

        public int ConsecutiveFailures { get; set; }

        public int ConsecutiveSuccesses { get; set; }

        public string? LastError { get; set; }

        public string? WonBy { get; set; }

        public DateTime? LastSuccessUtc { get; set; }

        public FamilyState Clone() => (FamilyState)MemberwiseClone();
    }

    public class LocationState
    {
        public bool Disabled { get; set; }

        public NetType? AdvertisedNetType { get; set; }

        public DateTime? SinceUtc { get; set; }

        public FamilyState IPv4 { get; set; } = new();

        public FamilyState IPv6 { get; set; } = new();

        /// <summary>Last state we told Slack about. Persisted so a restart doesn't re-alert everything.</summary>
        public string? AlertedState { get; set; }

        public LocationState Clone() => new()
        {
            Disabled = Disabled,
            AdvertisedNetType = AdvertisedNetType,
            SinceUtc = SinceUtc,
            IPv4 = IPv4.Clone(),
            IPv6 = IPv6.Clone(),
            AlertedState = AlertedState
        };
    }

    public class RosterState
    {
        public DateTime SavedAtUtc { get; set; }

        public Dictionary<string, LocationState> Locations { get; set; } = new(StringComparer.OrdinalIgnoreCase);

        public DateTime? LastReminderUtc { get; set; }

        public DateTime? LastBreakOpenAlertUtc { get; set; }

        public bool BreakOpenActive { get; set; }

        public RosterState Clone() => new()
        {
            SavedAtUtc = SavedAtUtc,
            LastReminderUtc = LastReminderUtc,
            LastBreakOpenAlertUtc = LastBreakOpenAlertUtc,
            BreakOpenActive = BreakOpenActive,
            Locations = Locations.ToDictionary(pair => pair.Key, pair => pair.Value.Clone(),
                StringComparer.OrdinalIgnoreCase)
        };
    }
}
