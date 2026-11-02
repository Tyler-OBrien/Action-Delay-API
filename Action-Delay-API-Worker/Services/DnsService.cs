using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using Action_Delay_API_Worker.Models;
using Action_Delay_API_Worker.Models.API.Request;
using Action_Delay_API_Worker.Models.API.Response;
using Action_Delay_API_Worker.Models.Config;
using Action_Delay_API_Worker.Models.Services;
using DnsClient;
using DnsClient.Protocol;
// .NET 11 adds System.Net DNS record types with the same names.
using AddressRecord = DnsClient.Protocol.AddressRecord;
using CNameRecord = DnsClient.Protocol.CNameRecord;
using TxtRecord = DnsClient.Protocol.TxtRecord;
using SrvRecord = DnsClient.Protocol.SrvRecord;
using NsRecord = DnsClient.Protocol.NsRecord;
using PtrRecord = DnsClient.Protocol.PtrRecord;
using MxRecord = DnsClient.Protocol.MxRecord;
using DnsClient.Protocol.Options;
using DnsClient.Protocol.Options.OptOptions;
using Microsoft.Extensions.Options;
using Polly;

namespace Action_Delay_API_Worker.Services
{
    public class DnsService : IDnsService
    {
        private readonly ILogger _logger;
        private readonly LocalConfig _localConfig;


        public DnsService(ILogger<DnsService> logger, IOptions<LocalConfig> probeConfiguration)
        {
            _logger = logger;
            _localConfig = probeConfiguration.Value;
        }


        private static readonly IAsyncPolicy nameServerqueryRetryPolicy =
  Policy.Handle<DnsResponseException>()
                .Or<TimeoutException>()
                .Or<System.Net.Sockets.SocketException>()
                .Or<OperationCanceledException>()
                .WaitAndRetryAsync(6, retryAttempt => TimeSpan.FromMilliseconds(Math.Max(50, retryAttempt * 50)));

        private static readonly IAsyncPolicy<IDnsQueryResponse> dnsRetryPolicy =
            Policy.Handle<DnsResponseException>()
                .Or<TimeoutException>()
                .Or<System.Net.Sockets.SocketException>()
                .Or<OperationCanceledException>()
                .OrResult<IDnsQueryResponse>(r => r.HasError)
                .WaitAndRetryAsync(6, retryAttempt => TimeSpan.FromMilliseconds(Math.Max(50, retryAttempt * 50)));

        public async Task<SerializableDNSResponse> PerformDnsLookupAsync(SerializableDNSRequest request, string source)
        {
            var cancellationTokenSource = new CancellationTokenSource(request.TimeoutMs ?? 5_000);
            var token = cancellationTokenSource.Token;
            var queryType = request.QueryType;
            var queryName = request.QueryName;
            var dnsServer = request.DnsServer;
            try
            {
                if (!Enum.TryParse(queryType, true, out QueryType parsedQueryType))
                {
                    _logger.LogInformation(
                        "Invalid QueryType: {queryType}, trying to query {queryName} via {dnsServer}", queryType,
                        queryName, dnsServer);
                    return new SerializableDNSResponse()
                    {
                        QueryName = queryName,
                        QueryType = queryType,
                        ResponseCode = DnsHeaderResponseCode.Refused.ToString(),
                        ProxyFailure = true,
                        FailureKind = ProbeFailureKind.Internal,
                        Answers = new List<SerializableDnsAnswer>(),
                        Info = $"Invalid QueryType: {queryType}, trying to query {queryName} via {dnsServer}"
                    };
                }

                IPAddress[] dnsServerAddresses = null;
                try
                {
                    if (IPAddress.TryParse(dnsServer, out var parsedDnsIp))
                    {
                        dnsServerAddresses = new IPAddress[] { parsedDnsIp };
                    }
                    else
                    {
                        dnsServerAddresses =
                            await nameServerqueryRetryPolicy.ExecuteAsync(async ct =>
                            {
                                var getAddresses = await Program.NetTypeSpecificLookup(dnsServer,
                                    request.NetType ?? NetType.Either, ct);
                                return getAddresses.AddressList;
                            }, token);
                    }
                }
                catch (Exception ex) when (ex is SocketException or ArgumentOutOfRangeException or ArgumentException)
                {
                    if (_localConfig.DisableLogsForErrors == false)
                        _logger.LogWarning(ex,
                        "({source}): Received Query Request for {queryName}, type {queryType} via  {dnsServer}, we had an error when trying to resolve the nameservers.",
                        source, queryName, queryType, dnsServer);
                    return new SerializableDNSResponse()
                    {
                        QueryName = queryName,
                        QueryType = queryType,
                        ProxyFailure = true,
                        FailureKind = ProbeFailureKind.Connect,
                        ResponseCode = DnsHeaderResponseCode.ServerFailure.ToString(),
                        Answers = new List<SerializableDnsAnswer>(),
                        Info = $"Internal Error when trying to resolve DnsServer into IP: {ex.Message}"
                    };
                }
                catch (Exception ex) when (ex is OperationCanceledException or TaskCanceledException)
                {
                    if (_localConfig.DisableLogsForErrors == false)
                        _logger.LogWarning(ex,
                        "({source}): Received Query Request for {queryName}, type {queryType} via  {dnsServer}, but it timed out on resolving dnsServer",
                       source, queryName, queryType, dnsServer);
                    return new SerializableDNSResponse()
                    {
                        QueryName = queryName,
                        QueryType = queryType,
                        ProxyFailure = true,
                        FailureKind = ProbeFailureKind.Timeout,
                        ResponseCode = DnsHeaderResponseCode.ServerFailure.ToString(),
                        Answers = new List<SerializableDnsAnswer>(),
                        Info = $"Timeout on resolving DnsServer :("
                    };
                }
                catch (Exception ex)
                {
                    _logger.LogError(ex,
                        "({source}): Received Query Request for {queryName}, type {queryType} via  {dnsServer}, we had an error when trying to resolve the nameservers.",
                        source, queryName, queryType, dnsServer);
                    return new SerializableDNSResponse()
                    {
                        QueryName = queryName,
                        QueryType = queryType,
                        ProxyFailure = true,
                        FailureKind = ProbeFailureKind.Internal,
                        ResponseCode = DnsHeaderResponseCode.ServerFailure.ToString(),
                        Answers = new List<SerializableDnsAnswer>(),
                        Info = $"Unhandled Internal Error when trying to resolve DnsServer into IP :("
                    };
                }

                if (dnsServerAddresses.Length == 0)
                {
                    if (_localConfig.EnableLogsForAllRequests)
                    _logger.LogInformation(
                        "({source}): Unable to resolve DNS server: {dnsServer}, trying to query {queryType} of {queryName}",
                        source, dnsServer, queryType, queryName);
                    return new SerializableDNSResponse()
                    {
                        QueryName = queryName,
                        QueryType = queryType,
                        ProxyFailure = true,
                        FailureKind = ProbeFailureKind.Dns,
                        ResponseCode = DnsHeaderResponseCode.ServerFailure.ToString(),
                        Answers = new List<SerializableDnsAnswer>(),
                        Info = $"Unable to resolve DNS server: {dnsServer}, trying to query {queryType} of {queryName}"
                    };
                }

                var lookupClientOptions = new LookupClientOptions(dnsServerAddresses);
                lookupClientOptions.UseCache = false;
                // Each name server gets its share of TimeoutMs, tried in order, so an unreachable one
                // (e.g. an IPv6 address where IPv6 UDP is dropped) cannot use up the whole deadline.
                // A try waits at most 2s: answers come back fast or not at all, so a lost packet is
                // retried (Polly) within TimeoutMs instead of using it all up.
                lookupClientOptions.UseRandomNameServer = false;
                lookupClientOptions.Retries = 0;
                lookupClientOptions.Timeout = TimeSpan.FromMilliseconds(
                    Math.Clamp((request.TimeoutMs ?? 5_000) / dnsServerAddresses.Length, 50, 2_000));
                lookupClientOptions.RequestNSID = request.RequestNSID ?? true;
                var lookupClient = new LookupClient(lookupClientOptions);
                double latencyMs = -1;
                // Passing the token lets Polly stop retrying once TimeoutMs is up.
                var response =
                    await dnsRetryPolicy.ExecuteAsync(async ct =>
                    {
                        var newStopWatch = new Stopwatch();
                        newStopWatch.Start();
                        var response = await lookupClient.QueryAsync(queryName, parsedQueryType, cancellationToken: ct);
                        newStopWatch.Stop();
                        latencyMs = newStopWatch.Elapsed.TotalMilliseconds;
                        return response;
                    }, token);

                
                var dnsResponse = new SerializableDNSResponse()
                {
                    QueryName = queryName,
                    QueryType = queryType,
                    ResponseCode = response.Header.ResponseCode.ToString(),
                    Answers = new List<SerializableDnsAnswer>(),
                    ResponseTimeMs = Math.Round(latencyMs, 3),
                };

                foreach (var answer in response.Answers)
                {
                    var dnsAnswer = new SerializableDnsAnswer()
                    {
                        DomainName = answer.DomainName.ToString(),
                        TTL = answer.InitialTimeToLive,
                        RecordType = answer.RecordType.ToString(),
                        RecordClass = answer.RecordClass.ToString()
                    };

                    switch (answer)
                    {
                        case ARecord a:
                            dnsAnswer.Value = a.Address.ToString();
                            break;
                        case AaaaRecord aaaa:
                            dnsAnswer.Value = aaaa.Address.ToString();
                            break;
                        case CNameRecord cname:
                            dnsAnswer.Value = cname.CanonicalName.ToString();
                            break;
                        case TxtRecord txt:
                            dnsAnswer.Value = string.Join("; ", txt.Text);
                            break;
                        case CaaRecord txt:
                            dnsAnswer.Value = txt.Value;
                            break;
                        case SrvRecord srv:
                            dnsAnswer.Value = srv.Target;
                            break;
                        case NsRecord ns:
                            dnsAnswer.Value = ns.NSDName.ToString();
                            break;
                        case UriRecord uri:
                            dnsAnswer.Value = uri.Target;
                            break;
                        case PtrRecord ptr:
                            dnsAnswer.Value = ptr.PtrDomainName.ToString();
                            break;
                        case MxRecord mx:
                            dnsAnswer.Value = mx.Exchange;
                            break;
                        default:
                            dnsAnswer.Value = "Unknown record type";
                            break;
                    }

                    dnsResponse.Answers.Add(dnsAnswer);
                }

                foreach (var additional in response.Additionals)
                {
                    if (additional is OptRecord optRecord)
                    {
                        foreach (var option in optRecord.Options)
                        {
                            if (option is NSIDOption nsidOption && nsidOption.UTF8Data != null)
                            {
                                dnsResponse.NSID = nsidOption.UTF8Data;
                            }
                            else if (option is EDEOption edeOption)
                            {
                                dnsResponse.Info = edeOption.ToString();
                            }
                        }
                    }
                }


                if (_localConfig.EnableLogsForAllRequests)
                    _logger.LogInformation(
                    "({source}): Received Query Request for {queryName}, type {queryType} via  {dnsServer}, we got back {ResponseCode}, and {Count} answers, first Answer: {firstAnswer}, error message: {error}, latency: {latencyMs}, NSID: {nsid}",
                    source, queryName, queryType, dnsServer, response.Header.ResponseCode, response.Answers.Count, response.Answers.Any() ? response.Answers.FirstOrDefault() : "", response.ErrorMessage, latencyMs, dnsResponse.NSID);
                return dnsResponse;
            }
            // DnsClient reports a cancelled query as a DnsResponseException ("timed out or is a
            // transient error"), not as a cancellation; once our deadline has passed it is a timeout.
            catch (DnsClient.DnsResponseException) when (token.IsCancellationRequested)
            {
                if (_localConfig.DisableLogsForErrors == false)
                    _logger.LogWarning(
                    "({source}): Received Query Request for {queryName}, type {queryType} via  {dnsServer}, but it timed out",
                    source, queryName, queryType, dnsServer);
                return new SerializableDNSResponse()
                {
                    QueryName = queryName,
                    QueryType = queryType,
                    ProxyFailure = true,
                    FailureKind = ProbeFailureKind.Timeout,
                    ResponseCode = DnsHeaderResponseCode.ServerFailure.ToString(),
                    Answers = new List<SerializableDnsAnswer>(),
                    Info = $"Timeout :("
                };
            }
            catch (DnsClient.DnsResponseException dnsResponseException)
            {
                if (_localConfig.DisableLogsForErrors == false)
                    _logger.LogWarning(dnsResponseException,
                    "({source}): Received Query Request for {queryName}, type {queryType} via  {dnsServer}, but we had a dnsError {dnsError}, {dnsMessage}",
                    source, queryName, queryType, dnsServer, dnsResponseException.Code, dnsResponseException.Message);
                return new SerializableDNSResponse()
                {
                    QueryName = queryName,
                    QueryType = queryType,
                    ResponseCode = dnsResponseException.Code.ToString(),
                    Answers = new List<SerializableDnsAnswer>(),
                    Info = $"Dns Error, Code: {dnsResponseException.Code}, Message: {dnsResponseException.Message}"
                };
            }
            catch (Exception ex) when (ex is OperationCanceledException or TaskCanceledException)
            {
                if (_localConfig.DisableLogsForErrors == false)
                    _logger.LogWarning(ex,
                    "({source}): Received Query Request for {queryName}, type {queryType} via  {dnsServer}, but it timed out",
                    source,queryName, queryType, dnsServer);
                return new SerializableDNSResponse()
                {
                    QueryName = queryName,
                    QueryType = queryType,
                    ProxyFailure = true,
                    FailureKind = ProbeFailureKind.Timeout,
                    ResponseCode = DnsHeaderResponseCode.ServerFailure.ToString(),
                    Answers = new List<SerializableDnsAnswer>(),
                    Info = $"Timeout :("
                };
            }
            catch (Exception ex)
            {
                _logger.LogError(ex,
                    "({source}): Received Query Request for {queryName}, type {queryType} via  {dnsServer}, we had an error.",
                    source,queryName, queryType, dnsServer);
                return new SerializableDNSResponse()
                {
                    QueryName = queryName,
                    QueryType = queryType,
                    ProxyFailure = true,
                    FailureKind = ProbeFailureKind.Internal,
                    ResponseCode = DnsHeaderResponseCode.ServerFailure.ToString(),
                    Answers = new List<SerializableDnsAnswer>(),
                    Info = $"Unhandled Internal Error :("
                };
            }
        }
    }
}
