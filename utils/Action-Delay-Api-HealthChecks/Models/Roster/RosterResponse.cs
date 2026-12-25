using Action_Delay_Api_HealthChecks.Roster;

namespace Action_Delay_Api_HealthChecks.Models.Roster
{
    public static class RosterStatus
    {
        public const string Healthy = "Healthy";
        public const string Degraded = "Degraded";
        public const string BrokenOpen = "BrokenOpen";
        public const string Warming = "Warming";
    }

    public class RosterResponse
    {
        public DateTime GeneratedAtUtc { get; set; }

        public string Producer { get; set; } = string.Empty;

        public int CycleIntervalSeconds { get; set; }

        public string Status { get; set; } = RosterStatus.Warming;

        public string? StatusReason { get; set; }

        public int TotalConfigured { get; set; }

        public int EnabledCount { get; set; }

        public List<RosterLocationEntry> Locations { get; set; } = new();
    }

    /// <summary>
    /// The Location-shaped fields are deliberately flat and PascalCase so Core can deserialize
    /// <c>Locations</c> straight into its own List&lt;Location&gt; with no mapping. Diagnostics rides
    /// along as an extra member Core ignores.
    /// </summary>
    public class RosterLocationEntry
    {
        public string Name { get; set; } = string.Empty;

        public string? NATSName { get; set; }

        public string? URL { get; set; }

        public string? DisplayName { get; set; }

        public bool Disabled { get; set; }

        public NetType? NetType { get; set; }

        public string? DNSResolveOverride { get; set; }

        public bool? Compression { get; set; }

        public RosterDiagnostics? Diagnostics { get; set; }

        public static RosterLocationEntry FromConfig(Location location) => new()
        {
            Name = location.Name,
            NATSName = location.NATSName,
            URL = location.URL,
            DisplayName = location.DisplayName,
            Disabled = location.Disabled,
            NetType = location.NetType,
            DNSResolveOverride = location.DNSResolveOverride,
            Compression = location.Compression
        };
    }

    public class RosterDiagnostics
    {
        public string Policy { get; set; } = nameof(LocationNetPolicy.Auto);

        public NetType? ConfiguredNetType { get; set; }

        public DateTime? SinceUtc { get; set; }

        public RosterFamilyDiagnostics? IPv4 { get; set; }

        public RosterFamilyDiagnostics? IPv6 { get; set; }
    }

    public class RosterFamilyDiagnostics
    {
        public bool Up { get; set; }

        public int ConsecutiveFailures { get; set; }

        public string? WonBy { get; set; }

        public string? LastError { get; set; }
    }
}
