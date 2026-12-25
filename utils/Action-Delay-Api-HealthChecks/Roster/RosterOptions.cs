using Action_Delay_Api_HealthChecks.Models;

namespace Action_Delay_Api_HealthChecks.Roster
{
    public class RosterOptions
    {
        public string ListenAddress { get; set; } = "127.0.0.1";
        public int ListenPort { get; set; } = 5199;

        public int CheckIntervalSeconds { get; set; } = 30;
        public int ProbeTimeoutMs { get; set; } = 8_000;

        public int FailuresToDisable { get; set; } = 4;
        public int SuccessesToEnable { get; set; } = 6;

        public double BreakOpenFraction { get; set; } = 0.80;

        public string? StatePath { get; set; }
        public int StateMaxAgeMinutes { get; set; } = 60;
        public int ReNotifyMinutes { get; set; } = 60;

        public List<ProbeTarget> ProbeTargets { get; set; } = new();

        public string ResolvedStatePath => string.IsNullOrWhiteSpace(StatePath)
            ? Path.Combine(AppContext.BaseDirectory, "state", "roster-state.json")
            : StatePath;
    }

    public class ProbeTarget
    {
        public string Name { get; set; } = string.Empty;

        public string? V4Url { get; set; }

        public string? V6Url { get; set; }

        public string? UrlFor(NetType family) => family == NetType.IPv6 ? V6Url : V4Url;
    }

    /// <summary>
    /// Producer-side only - decides what NetType we advertise, never what we measure.
    /// Never serialized to consumers; they only ever see a plain <see cref="NetType"/>.
    /// </summary>
    public enum LocationNetPolicy
    {
        Auto = 0,
        V6PreferredFallback,
        V4PreferredFallback
    }
}
