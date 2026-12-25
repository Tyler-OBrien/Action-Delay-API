using System.Text.Json.Serialization;

namespace Action_Delay_API_Core.Models.CloudflareAPI.PurgeCache
{
    public class PurgeCacheRequest
    {
        [JsonPropertyName("files"), JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
        public string[]? Files { get; set; }

        [JsonPropertyName("tags"), JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
        public string[]? Tags { get; set; }
    }
}
