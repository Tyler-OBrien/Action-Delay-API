using Action_Delay_API_Core.Models.Database.Postgres;
using Action_Delay_API_Core.Models.Local;
using Action_Delay_API_Core.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Moq;
using System.Net;

namespace Action_Delay_API_Core_Tests.Services;

public class PurgeTextTests : IDisposable
{
    private readonly DbContextOptions<ActionDelayDatabaseContext> _database = new DbContextOptionsBuilder<ActionDelayDatabaseContext>()
        .UseInMemoryDatabase($"PurgeTextDb_{Guid.NewGuid()}").Options;
    private readonly ActionDelayDatabaseContext _context;

    public PurgeTextTests() => _context = new ActionDelayDatabaseContext(_database);

    private string Saved()
    {
        using var context = new ActionDelayDatabaseContext(_database);
        return context.GenericJobData.AsNoTracking().Single(d => d.JobName == "purge").Value;
    }

    /// <summary>Two servers with copies: ams always has the newest text, sin answers what the test says.</summary>
    private PurgeText Create(Func<HttpResponseMessage> sin) => new(new HttpClient(new Servers(request =>
        {
            Assert.StartsWith("https://api.example.com/purge-text/purge?force-", request.RequestUri!.AbsoluteUri);
            return request.RequestUri.Query == "?force-ams" ? Answer("ams", Saved()) : sin();
        })), _context,
        Options.Create(new LocalConfig { PurgeText = new PurgeTextConfig { Url = "https://api.example.com/purge-text", Copies = ["ams", "sin"] } }),
        Mock.Of<ILogger<PurgeText>>()) { CopyTimeout = TimeSpan.FromMilliseconds(400) };

    private static HttpResponseMessage Answer(string server, string text) =>
        new(HttpStatusCode.OK) { Content = new StringContent(text), Headers = { { "X-Location-Header", server } } };

    [Fact]
    public async Task ReturnsOnlyOnceEveryServerHasTheNewText()
    {
        var asked = 0;
        var text = await Create(() => Answer("sin", Interlocked.Increment(ref asked) < 3 ? "old" : Saved())).Replace("purge", CancellationToken.None);

        Assert.Equal(3, asked);
        Assert.Equal(text, Saved());
    }

    [Fact]
    public async Task ACopyThatStaysBehind_StopsThePurge() =>
        Assert.Contains("sin", (await Assert.ThrowsAsync<TimeoutException>(() => Create(() => Answer("sin", "old")).Replace("purge", CancellationToken.None))).Message);

    [Fact]
    public async Task AServerThatIsDown_IsNotWaitedFor()
    {
        var asked = 0;
        await Create(() => { asked++; return Answer("pdx", "old"); }).Replace("purge", CancellationToken.None);
        Assert.Equal(1, asked); // the load balancer already sends its visitors to another server

        await Create(() => throw new HttpRequestException("refused")).Replace("purge", CancellationToken.None);
        await Create(() => new HttpResponseMessage(HttpStatusCode.BadGateway)).Replace("purge", CancellationToken.None);
    }

    public void Dispose() => _context.Dispose();

    private sealed class Servers(Func<HttpRequestMessage, HttpResponseMessage> answer) : HttpMessageHandler
    {
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token)
        {
            await Task.Yield();
            return answer(request);
        }
    }
}
