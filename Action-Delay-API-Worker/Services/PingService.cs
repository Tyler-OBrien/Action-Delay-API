using System.Diagnostics;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using Action_Delay_API_Worker.Extensions;
using Action_Delay_API_Worker.Models;
using Action_Delay_API_Worker.Models.API.Request;
using Action_Delay_API_Worker.Models.API.Response;
using Action_Delay_API_Worker.Models.Config;
using Action_Delay_API_Worker.Models.Services;
using DnsClient;
using Microsoft.Extensions.Options;
using Polly;

namespace Action_Delay_API_Worker.Services
{
    public class PingService : IPingService
    {

        private readonly ILogger _logger;
        private readonly LocalConfig _localConfig;


        public PingService(ILogger<PingService> logger, IOptions<LocalConfig> probeConfiguration)
        {
            _logger = logger;
            _localConfig = probeConfiguration.Value;
        }



        private static readonly IAsyncPolicy ResolveHostnameRetryPolicy =
            Policy.Handle<DnsResponseException>()
                .Or<TimeoutException>()
                .Or<System.Net.Sockets.SocketException>()
                .Or<OperationCanceledException>()
                .WaitAndRetryAsync(6, retryAttempt => TimeSpan.FromMilliseconds(Math.Max(50, retryAttempt * 50)));

        public async Task<SerializablePingResponse> PerformRequestAsync(SerializablePingRequest request)
        {

            var totalTimeoutMs = request.TimeoutMs ?? 5_000;
            var cancellationTokenSource = new CancellationTokenSource(totalTimeoutMs);
            var elapsedSinceStart = Stopwatch.StartNew();
            var token = cancellationTokenSource.Token;
            IPAddress address = null;
            if (IPAddress.TryParse(request.Hostname, out var parsedIPAddress))
            {
                address = parsedIPAddress;
            }
            else
            {
                IPAddress[] hostnameAddresses = null;
                try
                {
                    hostnameAddresses =
                        await ResolveHostnameRetryPolicy.ExecuteAsync(async ct =>
                        {
                            var getAddresses = await Program.NetTypeSpecificLookup(request.Hostname,
                                request.NetType ?? NetType.Either, ct, nameserverOverride: request.CustomDNSServerOverride);
                            return getAddresses.AddressList;
                        }, token);
                }
                catch (Exception ex) when (ex is SocketException or ArgumentOutOfRangeException or ArgumentException)
                {
                    if (_localConfig.DisableLogsForErrors == false)
                        _logger.LogWarning(ex,
                        "Received Ping Request for {queryName}, NetType {netType} via  {dnsServer}, we had an error when trying to resolve the nameservers.",
                        request.Hostname, request.NetType, request.CustomDNSServerOverride);
                    return new SerializablePingResponse()
                    {

                        ProxyFailure = true,
                        FailureKind = ProbeFailureKind.Connect,
                        Info = $"Internal Error when trying to resolve Hostname into IP: {ex.Message}"
                    };
                }
                catch (Exception ex) when (ex is OperationCanceledException or TaskCanceledException)
                {
                    if (_localConfig.DisableLogsForErrors == false)
                        _logger.LogWarning(ex,
                        "Received Ping Request for {queryName}, NetType {netType} via  {dnsServer}, we had a timeout when trying to resolve the hostname.",
                        request.Hostname, request.NetType, request.CustomDNSServerOverride);
                    return new SerializablePingResponse()
                    {

                        ProxyFailure = true,
                        FailureKind = ProbeFailureKind.Timeout,

                        Info = $"Timeout on resolving Hostname :("
                    };
                }
                catch (Exception ex)
                {
                    _logger.LogError(ex,
                        "Received Ping Request for {queryName}, NetType {netType} via  {dnsServer}, we had an error when trying to resolve the hostname.",
                        request.Hostname, request.NetType, request.CustomDNSServerOverride);
                    return new SerializablePingResponse()
                    {
                        ProxyFailure = true,
                        FailureKind = ProbeFailureKind.Internal,
                        Info = $"Unhandled Internal Error when trying to resolve Hostname into IP :("
                    };
                }

                if (hostnameAddresses.Length == 0)
                {
                    if (_localConfig.DisableLogsForErrors == false)
                        _logger.LogInformation(
                        "Received Ping Request: Unable to resolve hostname: {hostname}, trying to query with override {dnsOverride} for netType {netType}",
                        request.Hostname, request.CustomDNSServerOverride, request.NetType.ToString() ?? "Either");
                    return new SerializablePingResponse()
                    {

                        ProxyFailure = true,
                        FailureKind = ProbeFailureKind.Dns,
                        Info =
                            $"Unable to resolve hostname {request.Hostname}, trying to net type {request.NetType.ToString() ?? "Either"} w/ override {request.CustomDNSServerOverride}"
                    };
                }

                address = hostnameAddresses.First();
            }

            using Ping ping = new Ping();
            string exceptionInfo = null;
            List<double> results = new List<double>(request.PingCount ?? 1);
                for (int i = 0; i < (request.PingCount ?? 1); i++)
                {
                    try
                    {
                        // TimeoutMs bounds the whole request: each ping gets what is left of it.
                        var remainingMs = totalTimeoutMs - (int)elapsedSinceStart.ElapsedMilliseconds;
                        if (cancellationTokenSource.Token.IsCancellationRequested || remainingMs <= 0)
                        {
                            if (exceptionInfo == null)
                                exceptionInfo = "Timeout";
                            break;
                        }

                        Stopwatch stopwatch = Stopwatch.StartNew();
                        var pingResponse = await ping.SendPingAsync(address, remainingMs);
                        stopwatch.Stop();
                        if (pingResponse.Status == IPStatus.Success)
                        {
                            // RoundtripTime is whole milliseconds; the stopwatch is the precise number.
                            results.Add(stopwatch.Elapsed.TotalMilliseconds);
                        }
                        else
                        {
                            exceptionInfo = pingResponse.Status.ToString();
                        }
                    }
                    catch (PingException pingException)
                    {
                        exceptionInfo = pingException.Message.Truncate(50);
                    }
                }

                if (results.Any())
                {
                    var averageMs = results.Average();
                    if (_localConfig.EnableLogsForAllRequests)
                    _logger.LogInformation(
                        "Received Ping Request for {hostname}, pings: {pings}, customns: {customnameserver}, timeout: {timeout}, netType: {netType}, resolved into {address}, average response time: {averageMs}ms and error info: {exceptionInfo}",
                        request.Hostname, request.PingCount ?? 1, request.CustomDNSServerOverride, request.TimeoutMs, request.NetType, address.ToString(), averageMs, exceptionInfo
                        );
                return new SerializablePingResponse()
                    {
                        Info = exceptionInfo != null ? exceptionInfo : null,
                        WasSuccess = true,
                        ResponseTimeMsAvg = Math.Round(averageMs, 4)
                };
                }
                else
                {
                    if (_localConfig.EnableLogsForAllRequests)
                    _logger.LogInformation(
                        "Received Ping Request for {hostname} failed, pings: {pings}, customns: {customnameserver}, timeout: {timeout}, netType: {netType}, resolved into {address}, error info: {exceptionInfo}",
                        request.Hostname, request.PingCount ?? 1, request.CustomDNSServerOverride, request.TimeoutMs, request.NetType, address.ToString(), exceptionInfo
                    );
                return new SerializablePingResponse()
                    {
                        Info = exceptionInfo,
                        WasSuccess = false,
                        // Every ping got a definite negative from the network rather than failing on
                        // our side, so ProxyFailure stays unset. Naming the timeout lets Core count
                        // it against the target instead of against us.
                        FailureKind = exceptionInfo is "Timeout" or nameof(IPStatus.TimedOut)
                            ? ProbeFailureKind.Timeout
                            : null,
                    };
            }
            
        }
    }
}
