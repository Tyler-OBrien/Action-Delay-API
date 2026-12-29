using System.Net;
using Action_Delay_API_Core.Helpers;
using Microsoft.Extensions.DependencyInjection;

namespace Action_Delay_API_Core_Tests.Helpers
{
    public class StandInHandlerTests
    {
        private class Recorder : HttpMessageHandler
        {
            public HttpRequestMessage? Last;

            protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
            {
                Last = request;
                return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK));
            }
        }

        [Theory]
        [InlineData("https://api.cloudflare.com/client/v4/zones?a=b", "http://standin:8080/client/v4/zones?a=b", "api.cloudflare.com")]
        [InlineData("http://localhost:5199/internal/locations", "http://localhost:5199/internal/locations", null)]
        [InlineData("http://healthchecks:5199/internal/locations", "http://healthchecks:5199/internal/locations", null)]
        [InlineData("http://127.0.0.1:5199/", "http://127.0.0.1:5199/", null)]
        public async Task OnlyRequestsForTheInternetGoToTheStandIn(string asked, string sent, string? meant)
        {
            // The way Program.cs sets it up: as a default, before a client with a base address of its own.
            var recorder = new Recorder();
            var services = new ServiceCollection();
            services.ConfigureHttpClientDefaults(client => client.AddHttpMessageHandler(() => new StandInHandler(new Uri("http://standin:8080"))));
            services.AddHttpClient("provider").ConfigurePrimaryHttpMessageHandler(() => recorder);
            var client = services.BuildServiceProvider().GetRequiredService<IHttpClientFactory>().CreateClient("provider");

            await client.GetAsync(asked);

            Assert.Equal(sent, recorder.Last!.RequestUri!.ToString());
            Assert.Equal(meant, recorder.Last.Headers.TryGetValues("X-Stand-In-For", out var values) ? values.Single() : null);
        }
    }
}
