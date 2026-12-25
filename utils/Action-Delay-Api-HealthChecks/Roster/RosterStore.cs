using Action_Delay_Api_HealthChecks.Models.Roster;

namespace Action_Delay_Api_HealthChecks.Roster
{
    /// <summary>
    /// Holds the snapshot served on 127.0.0.1. Single reference swap, so readers never see a torn list.
    /// </summary>
    public class RosterStore
    {
        private volatile RosterResponse _current;

        public RosterStore(LocalConfig config, RosterOptions options)
        {
            _current = BuildFromConfig(config, options, RosterStatus.Healthy,
                "Serving the configured roster; health evaluation is not enabled yet.");
        }

        public RosterResponse Current => _current;

        public void Publish(RosterResponse response) => _current = response;

        /// <summary>
        /// The configured roster, untouched. Also what we fall back to when the break-open rail trips.
        /// </summary>
        public static RosterResponse BuildFromConfig(LocalConfig config, RosterOptions options, string status,
            string? statusReason)
        {
            var locations = (config.Locations ?? new List<Location>())
                .Select(RosterLocationEntry.FromConfig)
                .ToList();

            return new RosterResponse
            {
                GeneratedAtUtc = DateTime.UtcNow,
                Producer = config.LocationName ?? string.Empty,
                CycleIntervalSeconds = options.CheckIntervalSeconds,
                Status = status,
                StatusReason = statusReason,
                TotalConfigured = locations.Count,
                EnabledCount = locations.Count(location => location.Disabled == false),
                Locations = locations
            };
        }
    }
}
