using System.Text.Json.Nodes;
using Action_Delay_API_Core.Models.Local;
using FluentResults;

namespace Action_Delay_API_Core.Broker.AWS
{
    /// <param name="ResponseTimeMs">How long the API took to answer.</param>
    public record AWSAPIResponse(string Body, string? ETag, double? ResponseTimeMs);

    public interface IAWSAPIBroker
    {
        /// <summary>Creates or replaces a TXT record in a Route 53 zone.</summary>
        Task<Result<AWSAPIResponse>> UpsertTxtRecord(AWSDelayConfig config, string hostedZoneId, string recordName, string value, CancellationToken token);

        /// <summary>Replaces a small text object in an S3 bucket.</summary>
        Task<Result<AWSAPIResponse>> PutTextObject(AWSDelayConfig config, string bucketName, string key, string text, CancellationToken token);

        /// <summary>Purges one path of a CloudFront distribution. AWS charges for each one after the first 1,000 a month.</summary>
        Task<Result<AWSAPIResponse>> InvalidatePath(AWSDelayConfig config, string distributionId, string path, CancellationToken token);

        /// <summary>Replaces a CloudFront function's code and publishes it to the edge.</summary>
        Task<Result<AWSAPIResponse>> PublishFunction(AWSDelayConfig config, string functionName, string code, CancellationToken token);

        /// <summary>
        /// Adds or replaces the named rule of a CloudFront web ACL, or removes it when <paramref name="rule"/> is null.
        /// Everything else in the ACL is sent back as it was. Nothing is sent if there is nothing to remove.
        /// </summary>
        Task<Result<AWSAPIResponse>> SetWebAclRule(AWSDelayConfig config, string aclName, string aclId, string ruleName, JsonObject? rule, CancellationToken token);
    }
}
