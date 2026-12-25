using System.Text.Json.Serialization;

namespace Action_Delay_API_Core.Models.CloudflareAPI.PurgeCache
{
    public partial class PurgeCacheResponse
    {
        [JsonPropertyName("result")]
        public PurgeCacheResponseResult Result { get; set; }

        [JsonPropertyName("success")]
        public bool Success { get; set; }
    }

    public partial class PurgeCacheResponseResult
    {
        [JsonPropertyName("id")]
        public string Id { get; set; }
    }
}
