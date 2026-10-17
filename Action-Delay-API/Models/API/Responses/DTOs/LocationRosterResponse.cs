using System.Text.Json.Serialization;

namespace Action_Delay_API.Models.API.Responses.DTOs
{
    /// <summary>
    /// A location's verdict from the roster health check service on this region's machine. Probe errors
    /// are deliberately left out: this is served publicly and they can carry addresses and hostnames.
    /// </summary>
    public class LocationRosterResponse
    {
        /// <summary>ok, degraded (e.g. one address family down) or down.</summary>
        [JsonPropertyName("health")]
        public string Health { get; set; }

        [JsonPropertyName("disabled")]
        public bool Disabled { get; set; }

        [JsonPropertyName("sinceUtc")]
        public DateTime? SinceUtc { get; set; }

        [JsonPropertyName("ipv4Up")]
        public bool? IPv4Up { get; set; }

        [JsonPropertyName("ipv6Up")]
        public bool? IPv6Up { get; set; }

        /// <summary>The machine whose roster made the verdict.</summary>
        [JsonPropertyName("producer")]
        public string? Producer { get; set; }
    }
}
