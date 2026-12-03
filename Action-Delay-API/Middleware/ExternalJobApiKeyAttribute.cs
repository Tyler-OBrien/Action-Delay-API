using System.Security.Cryptography;
using System.Text;
using Action_Delay_API.Models.API.Local;
using Action_Delay_API.Models.API.Responses;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.Extensions.Options;

namespace Action_Delay_API.Middleware;

// Authorization filters run before model binding, so an unauthenticated caller never gets its body parsed
[AttributeUsage(AttributeTargets.Class | AttributeTargets.Method)]
public class ExternalJobApiKeyAttribute : Attribute, IAuthorizationFilter
{
    public void OnAuthorization(AuthorizationFilterContext context)
    {
        var apiConfig = context.HttpContext.RequestServices.GetRequiredService<IOptions<APIConfig>>().Value;

        if (context.HttpContext.Request.Headers.TryGetValue("APIKEY", out var apiKeyValue) == false)
        {
            context.Result = Unauthorized(new ErrorResponse(401, $"No APIKEY Header", "no_apikey_header"));
            return;
        }

        if (String.IsNullOrWhiteSpace(apiKeyValue) || String.IsNullOrWhiteSpace(apiConfig.ExternalJobAPIKey) ||
            CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(apiKeyValue.ToString()),
                Encoding.UTF8.GetBytes(apiConfig.ExternalJobAPIKey)) == false)
        {
            context.Result = Unauthorized(new ErrorResponse(401, $"Invalid API Key.", "invalid_api_key"));
        }
    }

    private static ObjectResult Unauthorized(ErrorResponse errorResponse) => new(errorResponse) { StatusCode = 401 };
}
