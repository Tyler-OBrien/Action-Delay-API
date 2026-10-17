using System.Text.Json.Serialization;

namespace Action_Delay_API.Models.API.Local
{
    public class APIConfig
    {
        public string SENTRY_DSN { get; set; }

        public string API_ENDPOINT { get; set; }

        public string NATSConnectionURL { get; set; }

        [JsonPropertyName("NATSConnectionURLsForEvents")]
        public List<string> NATSConnectionURLsForEvents { get; set; }


        public string PostgresConnectionString { get; set; }

        public string ClickhouseConnectionString { get; set; }

        public bool SendClickhouseResultsToNATS { get; set; }


        public string ExternalJobAPIKey { get; set; }

        public string CoreName { get; set; }

        // The roster health check service runs on every machine; empty disables roster status on /v2/locations.
        public string LocationRosterURL { get; set; } = "http://127.0.0.1:5199/internal/locations";

    }
}
