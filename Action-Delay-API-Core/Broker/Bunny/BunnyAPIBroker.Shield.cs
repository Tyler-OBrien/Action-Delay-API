using System.Net.Http.Headers;
using Action_Delay_API_Core.Extensions;
using Action_Delay_API_Core.Models.BunnyAPI;
using Action_Delay_API_Core.Models.BunnyAPI.Shield;
using FluentResults;

namespace Action_Delay_API_Core.Broker.Bunny
{
    public partial class BunnyAPIBroker
    {
        public async Task<Result<BunnyAPIResponse>> UpdateShieldCustomWafRule(string ruleId, BunnyShieldCustomWafRuleRequest rule, string apiToken, CancellationToken token)
        {
            var request = new HttpRequestMessage(HttpMethod.Patch, $"shield/waf/custom-rule/{ruleId}");
            request.Headers.Add("ACCESSKEY", $"{apiToken}");
            request.Content = new StringContent(System.Text.Json.JsonSerializer.Serialize(rule));
            request.Content.Headers.ContentType = new MediaTypeHeaderValue("application/json");
            var tryPatch = await _httpClient.ProcessHttpRequestAsyncNoResponseBunny(request, "Updating Bunny Shield Custom WAF Rule",
                _logger);
            if (tryPatch.IsFailed) return Result.Fail(tryPatch.Errors);
            return tryPatch.Value!;
        }
    }
}
