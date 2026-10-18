using System.Text.Json.Serialization;

namespace Action_Delay_API_Core.Models.GoogleCloudAPI.Compute
{
    /// <summary>A globalOperations.list response, trimmed to what the readiness check reads.</summary>
    public class GoogleComputeOperationList : GoogleCloudAPIResponse
    {
        [JsonPropertyName("items")] public List<GoogleComputeOperation>? Items { get; set; }
    }

    public class GoogleComputeOperation
    {
        [JsonPropertyName("name")] public string Name { get; set; }
        [JsonPropertyName("operationType")] public string OperationType { get; set; }
        [JsonPropertyName("status")] public string Status { get; set; }
        [JsonPropertyName("insertTime")] public string InsertTime { get; set; }
    }
}
