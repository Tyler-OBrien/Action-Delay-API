using Action_Delay_API_Core.Broker.Azure;
using Action_Delay_API_Core.Jobs.PropagationJobs.Azure;
using Action_Delay_API_Core.Models.Database.Postgres;
using Action_Delay_API_Core.Models.Errors;
using Action_Delay_API_Core.Models.Local;
using Action_Delay_API_Core.Models.NATS.Requests;
using Action_Delay_API_Core.Models.NATS.Responses;
using Action_Delay_API_Core.Models.Services;
using FluentResults;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Moq;
using System.Net;
using System.Text.Json.Nodes;

namespace Action_Delay_API_Core_Tests.Jobs.PropogationJobs;

public class AzureDNSDelayJobTests : IDisposable
{
    private readonly ActionDelayDatabaseContext _context = new(new DbContextOptionsBuilder<ActionDelayDatabaseContext>()
        .UseInMemoryDatabase($"AzureDb_{Guid.NewGuid()}").Options);
    private readonly IOptions<LocalConfig> _config = Options.Create(new LocalConfig
    {
        Locations = new List<Location> { new() { Name = "loc1" }, new() { Name = "loc2" } },
        AzureDelay = new AzureDelayConfig
        {
            TenantId = "tenant", ClientId = "client", ClientSecret = "secret", SubscriptionId = "sub", ResourceGroup = "group",
            DNS = new AzureDNSDelayJobConfig { ZoneName = "azure.example.com", RecordName = "probe", NameServer = "ns1.example.net" },
        }
    });
    private readonly Mock<IQueue> _queue = new();
    private readonly Mock<IAzureAPIBroker> _broker = new();

    [Fact]
    public async Task Run_IsDeployedOnceEveryLocationHasTheNewText()
    {
        var published = "the text before";
        _broker.Setup(b => b.SetTxtRecord(It.IsAny<AzureDelayConfig>(), It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .Callback<AzureDelayConfig, string, CancellationToken>((_, value, _) => published = value).ReturnsAsync(Result.Ok(5.0));
        NATSDNSRequest? asked = null;
        _queue.Setup(q => q.DNS(It.IsAny<NATSDNSRequest>(), It.IsAny<Location>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync((NATSDNSRequest request, Location _, CancellationToken _) =>
            {
                asked = request;
                return Result.Ok(new SerializableDNSResponse { ResponseCode = "NoError", ResponseUTC = DateTime.UtcNow, Answers = [new() { Value = $"\"{published}\"" }] });
            });

        await new AzureDNSDelayJob(_broker.Object, _config, Mock.Of<ILogger<AzureDNSDelayJob>>(), _queue.Object, Mock.Of<IClickHouseService>(), _context, StaticLocationProvider.From(_config)).BaseRun();

        Assert.Equal(("probe.azure.example.com", "ns1.example.net"), (asked!.QueryName, asked.DnsServer));
        Assert.Equal(Status.STATUS_DEPLOYED, (await _context.JobData.SingleAsync(j => j.InternalJobName == "azuredns")).CurrentRunStatus);
    }

    [Fact]
    public async Task SetTxtRecord_SignsInThenReplacesTheRecord()
    {
        var handler = new Azure(_ => (HttpStatusCode.OK, """{"access_token":"token-1"}"""));

        Assert.True((await Broker(handler).SetTxtRecord(_config.Value.AzureDelay!, "new text", CancellationToken.None)).IsSuccess);

        Assert.Equal("https://login.microsoftonline.com/tenant/oauth2/v2.0/token", handler.Requests[0].Url);
        var (url, authorization, body) = handler.Requests[1];
        Assert.Equal("https://management.azure.com/subscriptions/sub/resourceGroups/group/providers/Microsoft.Network/dnsZones/azure.example.com/TXT/probe?api-version=2018-05-01", url);
        Assert.Equal("Bearer token-1", authorization);
        Assert.Equal("new text", (string?)JsonNode.Parse(body)!["properties"]!["TXTRecords"]![0]!["value"]![0]);
    }

    // Both shapes hold IDs of the account, and errors end up on the site.
    [Theory]
    [InlineData(true, """{"error":"invalid_client","error_description":"AADSTS7000215: Invalid client secret for app '0f8fad5b-d9cb-469f-a165-70867728950e'."}""", "invalid_client: AADSTS7000215: Invalid client secret for app '<id>'.")]
    [InlineData(false, """{"error":{"code":"AuthorizationFailed","message":"The client '0f8fad5b-d9cb-469f-a165-70867728950e' has no access."}}""", "AuthorizationFailed: The client '<id>' has no access.")]
    public async Task SetTxtRecord_SaysWhyItFailed_WithoutIds(bool atSignIn, string answer, string expected)
    {
        var handler = new Azure(url => atSignIn || url.Contains("management") ? (HttpStatusCode.Forbidden, answer) : (HttpStatusCode.OK, """{"access_token":"t"}"""));

        var result = await Broker(handler).SetTxtRecord(_config.Value.AzureDelay!, "new text", CancellationToken.None);

        Assert.Equal($"Error: {expected}", Assert.IsType<CustomAPIError>(result.Errors.Single()).SimpleErrorMessage);
    }

    private static AzureAPIBroker Broker(HttpMessageHandler handler) => new(new HttpClient(handler), Mock.Of<ILogger<AzureAPIBroker>>());

    private class Azure(Func<string, (HttpStatusCode, string)> answer) : HttpMessageHandler
    {
        public List<(string Url, string? Authorization, string Body)> Requests { get; } = [];

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token)
        {
            var url = request.RequestUri!.ToString();
            Requests.Add((url, request.Headers.Authorization?.ToString(), await request.Content!.ReadAsStringAsync(token)));
            var (status, body) = answer(url);
            return new HttpResponseMessage(status) { Content = new StringContent(body) };
        }
    }

    public void Dispose() => _context.Dispose();
}
