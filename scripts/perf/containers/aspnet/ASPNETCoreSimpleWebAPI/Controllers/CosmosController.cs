using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;
using Azure.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Azure.Cosmos;

namespace ASPNETCoreSimpleWebAPI.Controllers
{
    /// <summary>
    /// The Cosmos DB performance test: reads one small item. Only on when COSMOS_ENDPOINT is set, and only for
    /// requests with Core's key. Signs in as the app itself, which may only read this one container.
    /// </summary>
    [ApiController]
    public class CosmosController : ControllerBase
    {
        private static readonly string? Endpoint = Environment.GetEnvironmentVariable("COSMOS_ENDPOINT");
        private static readonly byte[] AllowedKey = Convert.FromHexString(Environment.GetEnvironmentVariable("APIKEY_SHA256") ?? "");

        // One client for the life of the app, as Cosmos DB asks for: it keeps its connections open
        private static readonly Lazy<Container> Items = new(() =>
            new CosmosClient(Endpoint, new ManagedIdentityCredential(ManagedIdentityId.SystemAssigned),
                new CosmosClientOptions { ApplicationRegion = Regions.EastUS2 }).GetContainer("perf", "read-test"));

        public record Item(string id, string value);

        [HttpGet("/cosmos")]
        public async Task<IActionResult> Get()
        {
            var key = SHA256.HashData(Encoding.UTF8.GetBytes(Request.Headers["APIKEY"].ToString()));
            if (Endpoint == null || CryptographicOperations.FixedTimeEquals(key, AllowedKey) == false)
                return NotFound();

            var timer = Stopwatch.StartNew();
            try
            {
                await Items.Value.ReadItemAsync<Item>("1", new PartitionKey("1"));
                Response.Headers["x-adp-dur"] = timer.ElapsedMilliseconds.ToString();
                return Content(string.Empty);
            }
            catch (CosmosException ex)
            {
                Response.Headers["x-adp-dur"] = timer.ElapsedMilliseconds.ToString();
                return StatusCode(500, $"Error Cosmos DB GET: {(int)ex.StatusCode} {ex.StatusCode}");
            }
        }
    }
}
