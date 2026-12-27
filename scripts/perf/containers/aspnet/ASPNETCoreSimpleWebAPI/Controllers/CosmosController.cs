using System.Diagnostics;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc;

namespace ASPNETCoreSimpleWebAPI.Controllers
{
    /// <summary>
    /// The Cosmos DB performance test: reads one small item. Only on when COSMOS_ENDPOINT is set, and only for
    /// requests with Core's key. Signs in as the app itself, which may only read this one container.
    /// Asks Cosmos DB's REST API directly: the SDK works in the background, and on a quarter of a CPU that stalled
    /// the "Hello World" of the same app for up to a second.
    /// </summary>
    [ApiController]
    public class CosmosController : ControllerBase
    {
        private static readonly string? Endpoint = Environment.GetEnvironmentVariable("COSMOS_ENDPOINT")?.TrimEnd('/');
        private static readonly byte[] AllowedKey = Convert.FromHexString(Environment.GetEnvironmentVariable("APIKEY_SHA256") ?? "");

        // Keeps its connection open between the runs, which are up to a minute apart
        private static readonly HttpClient Http = new(new SocketsHttpHandler { PooledConnectionIdleTimeout = TimeSpan.FromMinutes(5) }) { Timeout = TimeSpan.FromSeconds(10) };
        private static (string Header, DateTimeOffset RenewAt) _signIn;

        [HttpGet("/cosmos")]
        public async Task<IActionResult> Get(CancellationToken token)
        {
            var key = SHA256.HashData(Encoding.UTF8.GetBytes(Request.Headers["APIKEY"].ToString()));
            if (Endpoint == null || CryptographicOperations.FixedTimeEquals(key, AllowedKey) == false)
                return NotFound();

            var authorization = await SignIn(token);
            using var request = new HttpRequestMessage(HttpMethod.Get, $"{Endpoint}/dbs/perf/colls/read-test/docs/1");
            request.Headers.TryAddWithoutValidation("authorization", authorization);
            request.Headers.Add("x-ms-date", DateTime.UtcNow.ToString("R"));
            request.Headers.Add("x-ms-version", "2018-12-31");
            request.Headers.Add("x-ms-documentdb-partitionkey", "[\"1\"]");

            var timer = Stopwatch.StartNew();
            using var response = await Http.SendAsync(request, token);
            var body = await response.Content.ReadAsStringAsync(token);
            Response.Headers["x-adp-dur"] = timer.ElapsedMilliseconds.ToString();
            return response.StatusCode == HttpStatusCode.OK && body.Contains("\"value\"")
                ? Content(string.Empty)
                : StatusCode(500, $"Error Cosmos DB GET: {(int)response.StatusCode} {response.StatusCode}");
        }

        /// <summary>The app's own token, from the address Azure gives every container app. It lasts for hours.</summary>
        private static async Task<string> SignIn(CancellationToken token)
        {
            var current = _signIn;
            if (current.RenewAt > DateTimeOffset.UtcNow) return current.Header;

            using var request = new HttpRequestMessage(HttpMethod.Get,
                $"{Environment.GetEnvironmentVariable("IDENTITY_ENDPOINT")}?resource={Uri.EscapeDataString(Endpoint!)}&api-version=2019-08-01");
            request.Headers.Add("X-IDENTITY-HEADER", Environment.GetEnvironmentVariable("IDENTITY_HEADER"));
            using var response = await Http.SendAsync(request, token);
            response.EnsureSuccessStatusCode();
            using var answer = JsonDocument.Parse(await response.Content.ReadAsStreamAsync(token));
            var expires = DateTimeOffset.FromUnixTimeSeconds(long.Parse(answer.RootElement.GetProperty("expires_on").ToString()));
            var header = Uri.EscapeDataString($"type=aad&ver=1.0&sig={answer.RootElement.GetProperty("access_token").GetString()}");
            _signIn = (header, expires.AddMinutes(-10));
            return header;
        }
    }
}
