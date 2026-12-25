using Action_Delay_API_Core.Broker.Vultr;
using Action_Delay_API_Core.Models.Errors;
using Action_Delay_API_Core.Models.Local;
using Microsoft.Extensions.Logging;
using Moq;
using System.Net;
using System.Text.Json.Nodes;

namespace Action_Delay_API_Core_Tests.Jobs.PropogationJobs;

public class VultrDNSDelayJobTests
{
    private readonly VultrDelayConfig _config = new() { ApiKey = "key", DNS = new VultrDNSDelayJobConfig { ZoneName = "example.xyz", RecordName = "probe", RecordId = "record-1", NameServer = "ns1.example.net" } };

    [Fact]
    public async Task SetTxtRecord_SendsTheTextInQuotes()
    {
        var handler = new Vultr(HttpStatusCode.NoContent, "");

        Assert.True((await Broker(handler).SetTxtRecord(_config, "new text", CancellationToken.None)).IsSuccess);

        Assert.Equal(("PATCH https://api.vultr.com/v2/domains/example.xyz/records/record-1", "Bearer key"), (handler.Asked, handler.Authorization));
        Assert.Equal("\"new text\"", (string?)JsonNode.Parse(handler.Body)!["data"]);
    }

    // Vultr's own words name the server's address, and errors end up on the site.
    [Theory]
    [InlineData("""{"error":"Unauthorized IP address: 192.0.2.17","status":401}""", "Unauthorized IP address: <hidden>")]
    [InlineData("""{"error":"Unauthorized IP address: 2001:db8:1f0:8bd7::1","status":401}""", "Unauthorized IP address: <hidden>")]
    [InlineData("""{"error":"Invalid record 0f8fad5b-d9cb-469f-a165-70867728950e at 20:43","status":404}""", "Invalid record <hidden> at 20:43")]
    [InlineData("<html>", "unreadable answer")]
    public async Task SetTxtRecord_SaysWhyItFailed_WithoutAddresses(string answer, string expected)
    {
        var result = await Broker(new Vultr(HttpStatusCode.Unauthorized, answer)).SetTxtRecord(_config, "new text", CancellationToken.None);

        Assert.Equal($"Error: {expected}", Assert.IsType<CustomAPIError>(result.Errors.Single()).SimpleErrorMessage);
    }

    private static VultrAPIBroker Broker(HttpMessageHandler handler) => new(new HttpClient(handler), Mock.Of<ILogger<VultrAPIBroker>>());

    private class Vultr(HttpStatusCode status, string answer) : HttpMessageHandler
    {
        public string Asked = "", Body = "";
        public string? Authorization;

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token)
        {
            (Asked, Authorization, Body) = ($"{request.Method} {request.RequestUri}", request.Headers.Authorization?.ToString(), await request.Content!.ReadAsStringAsync(token));
            return new HttpResponseMessage(status) { Content = new StringContent(answer) };
        }
    }
}
