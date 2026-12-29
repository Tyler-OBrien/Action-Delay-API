using System.Net;

namespace Action_Delay_API_Core.Helpers
{
    /// <summary>
    /// For tests: sends every request that would leave for the internet to a stand-in, which reads from X-Stand-In-For
    /// who was meant. Addresses without a dot ("localhost", another container's name) and plain IPs are left alone.
    /// </summary>
    public class StandInHandler(Uri standIn) : DelegatingHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            var address = request.RequestUri!;
            if (address.Host.Contains('.') && !IPAddress.TryParse(address.Host, out _))
            {
                request.Headers.TryAddWithoutValidation("X-Stand-In-For", address.Host);
                request.Headers.Host = null;
                request.RequestUri = new UriBuilder(address) { Scheme = standIn.Scheme, Host = standIn.Host, Port = standIn.Port }.Uri;
            }
            return base.SendAsync(request, cancellationToken);
        }
    }
}
