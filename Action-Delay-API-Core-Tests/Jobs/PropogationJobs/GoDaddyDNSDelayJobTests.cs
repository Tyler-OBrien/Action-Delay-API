using Action_Delay_API_Core.Broker.GoDaddy;
using Action_Delay_API_Core.Models.Errors;
using Action_Delay_API_Core.Models.Local;
using Microsoft.Extensions.Logging;
using Moq;
using System.Net;
using System.Text.Json.Nodes;

namespace Action_Delay_API_Core_Tests.Jobs.PropogationJobs;

public class GoDaddyDNSDelayJobTests
{
    private readonly GoDaddyDelayConfig _config = new() { ApiToken = "token", DNS = new GoDaddyDNSDelayJobConfig { ZoneName = "example.xyz", RecordName = "probe", RecordId = "record-1", NameServer = "ns1.example.net" } };

    // The call replaces the whole record, so a missing field would be refused or lost.
    [Fact]
    public async Task SetTxtRecord_SendsTheWholeRecord()
    {
        var handler = new GoDaddy(HttpStatusCode.OK, "{}");

        Assert.True((await Broker(handler).SetTxtRecord(_config, "new text", CancellationToken.None)).IsSuccess);

        Assert.Equal(("PUT https://api.godaddy.com/v3/domains/zones/example.xyz/dns-records/record-1", "Bearer token"), (handler.Asked, handler.Authorization));
        Assert.True(JsonNode.DeepEquals(JsonNode.Parse("""{"name":"probe","type":"TXT","data":"new text","ttl":600}"""), JsonNode.Parse(handler.Body)));
    }

    [Theory]
    [InlineData("""{"code":"UNABLE_TO_AUTHENTICATE","message":"Shopper 12345 may not do this"}""", "UNABLE_TO_AUTHENTICATE")]
    [InlineData("""{"code":"see shopper 12345"}""", "unreadable answer")]
    [InlineData("<html>", "unreadable answer")]
    public async Task SetTxtRecord_SaysWhyItFailed_WithoutAccountDetails(string answer, string expected)
    {
        var result = await Broker(new GoDaddy(HttpStatusCode.Forbidden, answer)).SetTxtRecord(_config, "new text", CancellationToken.None);

        Assert.Equal($"Error: {expected}", Assert.IsType<CustomAPIError>(result.Errors.Single()).SimpleErrorMessage);
    }

    private static GoDaddyAPIBroker Broker(HttpMessageHandler handler) => new(new HttpClient(handler), Mock.Of<ILogger<GoDaddyAPIBroker>>());

    private class GoDaddy(HttpStatusCode status, string answer) : HttpMessageHandler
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
