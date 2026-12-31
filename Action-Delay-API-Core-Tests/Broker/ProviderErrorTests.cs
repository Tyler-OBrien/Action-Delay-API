using System.Net;
using System.Security.Cryptography;
using System.Text.Json;
using Action_Delay_API_Core.Broker.Google;
using Action_Delay_API_Core.Extensions;
using Action_Delay_API_Core.Models.Errors;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;

namespace Action_Delay_API_Core_Tests.Broker
{
    /// <summary>Errors are shown to everyone, so they say what went wrong without the provider's whole answer.</summary>
    public class ProviderErrorTests
    {
        private class Answers(HttpStatusCode status, string body) : HttpMessageHandler
        {
            protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
                Task.FromResult(new HttpResponseMessage(status) { Content = new StringContent(body) });
        }

        [Theory]
        [InlineData(400, """{"error":"invalid_grant","error_description":"Invalid JWT Signature.","more":"secret"}""", "Google token exchange failed: HTTP 400 - invalid_grant: Invalid JWT Signature.")]
        [InlineData(403, """{"error":{"message":"secret"}}""", "Google token exchange failed: HTTP 403")]
        [InlineData(502, "<html>secret</html>", "Google token exchange failed: HTTP 502")]
        [InlineData(200, """{"access_token":"secret","expires_in":"soon"}""", "Could not parse Google token response: ")]
        [InlineData(200, """{"id_token":"secret"}""", "Google token exchange returned no access_token")]
        public async Task GoogleSignIn(int status, string body, string expected)
        {
            using var rsa = RSA.Create(2048);
            var account = JsonSerializer.Serialize(new { client_email = "a@b.example", private_key = rsa.ExportPkcs8PrivateKeyPem() });
            var factory = new Mock<IHttpClientFactory>();
            factory.Setup(f => f.CreateClient(It.IsAny<string>())).Returns(new HttpClient(new Answers((HttpStatusCode)status, body)));
            var provider = new GoogleServiceAccountTokenProvider(factory.Object, NullLogger<GoogleServiceAccountTokenProvider>.Instance);

            var error = await Assert.ThrowsAsync<CustomAPIError>(() => provider.GetAccessTokenAsync(account, "scope", CancellationToken.None));

            if (expected.EndsWith(": ")) Assert.StartsWith(expected, error.Message);
            else Assert.Equal(expected, error.Message);
            Assert.DoesNotContain("secret", error.Message);
        }

        [Fact]
        public async Task CloudflareFailureWithoutErrors()
        {
            HttpClient Client() => new(new Answers(HttpStatusCode.InternalServerError, """{"success":false,"errors":[],"messages":[],"more":"secret"}"""));
            HttpRequestMessage Request() => new(HttpMethod.Get, "https://api.example/");

            var errors = new[]
            {
                (await Client().ProcessHttpRequestAsync<object>(Request(), "a", NullLogger.Instance)).Errors,
                (await Client().ProcessHttpRequestPaginatedAsync<object>(Request(), "a", NullLogger.Instance)).Errors,
                (await Client().ProcessHttpRequestAsyncNoResponse(Request(), "a", NullLogger.Instance)).Errors,
            };

            Assert.All(errors, list =>
            {
                var error = Assert.IsType<CustomAPIError>(Assert.Single(list));
                Assert.Equal("Non-Success with no errors, HTTP 500", error.SimpleErrorMessage);
                Assert.Equal(500, error.StatusCode);
                Assert.DoesNotContain("secret", error.Message);
            });
        }
    }
}
