using System.Collections.Concurrent;
using System.Diagnostics;
using System.Diagnostics.Tracing;
using System.IO.Compression;
using System.Net;
using System.Net.Http.Headers;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using Action_Delay_API_Worker.Models;
using Action_Delay_API_Worker.Models.API.Request;
using Action_Delay_API_Worker.Models.API.Response;
using Action_Delay_API_Worker.Models.Config;
using Action_Delay_API_Worker.Models.Services;
using Microsoft.Extensions.Options;
using Polly;
using Polly.Extensions.Http;
using ZstdSharp;
using ILogger = Microsoft.Extensions.Logging.ILogger;

namespace Action_Delay_API_Worker.Services;
    public class HttpService : IHttpService
    {
        private readonly ILogger _logger;
        private readonly IHttpClientFactory _clientFactory;
        private readonly LocalConfig _localConfig;




    public HttpService(ILogger<HttpService> logger, IHttpClientFactory clientFactory, IOptions<LocalConfig> probeConfiguration)
        {
            _logger = logger;
            _clientFactory = clientFactory;
            _localConfig = probeConfiguration.Value;
        }

        // One long-lived handler per routing: a pooled connection opened for one NetType or DNS
        // override must not serve a request asking for another (an IPv6 probe riding an IPv4
        // connection measures IPv4).
        private static readonly ConcurrentDictionary<(NetType netType, string dnsOverride, string customDns), SocketsHttpHandler> _reuseHandlers = new();

        public HttpClient NewHttpClient(SerializableHttpRequest incomingRequest)
        {
            if (incomingRequest.EnableConnectionReuse ?? false)
            {
                var handler = _reuseHandlers.GetOrAdd(
                    (incomingRequest.NetType ?? NetType.Either, incomingRequest.DNSResolveOverride ?? string.Empty,
                        incomingRequest.CustomDNSServerOverride ?? string.Empty),
                    _ => Program.CreateReuseHandler());
                return new HttpClient(handler, disposeHandler: false)
                {
                    DefaultRequestVersion = HttpVersion.Version20,
                    DefaultVersionPolicy = HttpVersionPolicy.RequestVersionOrLower,
                };
            }
            // A handler of its own, disposed with the client after this attempt, so no connection
            // reuse really means a new TCP connection and TLS session: the factory's shared
            // NonReuseClient pool can hand an HTTP/2 connection on to the next request.
            var client = new HttpClient(Program.CreateNonReuseHandler(), disposeHandler: true)
            {
                DefaultRequestVersion = HttpVersion.Version20,
                DefaultVersionPolicy = HttpVersionPolicy.RequestVersionOrLower,
            };
            client.DefaultRequestHeaders.ConnectionClose = true;
            return client;
        }

        public async Task<SerializableHttpResponse> PerformRequestAsync(SerializableHttpRequest incomingRequest, string source)
        {
            Decompressor? borrowedCompToReturn = null;
            try
            {

                if (incomingRequest.Headers == null)
                {
                    incomingRequest.Headers = new Dictionary<string, string>();
                }

                var url = incomingRequest.URL;
                var headers = incomingRequest.Headers;



                var httpVersion = HttpVersion.Version20;
                if (incomingRequest.HttpType.HasValue)
                {
                    if (incomingRequest.HttpType.Value == 1)
                        httpVersion = HttpVersion.Version11;
                    else if (incomingRequest.HttpType.Value == 2)
                        httpVersion = HttpVersion.Version20;
                    else if (incomingRequest.HttpType.Value == 3)
                        httpVersion = HttpVersion.Version30;
                }

                bool wantsBody = incomingRequest.ReturnBody == null || incomingRequest.ReturnBody.Value;
                bool wantsBodyOnError =
                    incomingRequest.ReturnBodyOnError == null || incomingRequest.ReturnBodyOnError.Value;
                bool wantsBodyHash =
                    incomingRequest.ReturnBodySha256.HasValue && incomingRequest.ReturnBodySha256.Value;

                string perfInfo = string.Empty;
                double responseTimeMs = -1;
                bool couldGetBody = true;
                // TimeoutMs bounds the whole request, retries and backoff included, so an answer
                // reaches Core (which waits 30s) even when every attempt is slow.
                using var overallTimeout = new CancellationTokenSource(incomingRequest.TimeoutMs ?? 10_000);
                var response =
                    await httpRetryPolicy(incomingRequest.RetriesCount ?? 6).ExecuteAsync(async ct =>
                    {
                        HttpMethod method = HttpMethod.Get;
                        if (incomingRequest.Method != null)
                            switch (incomingRequest.Method)
                            {
                                case MethodType.GET:
                                    method = HttpMethod.Get;
                                    break;
                                case MethodType.POST:
                                    method = HttpMethod.Post;
                                    break;
                                case MethodType.PUT:
                                    method = HttpMethod.Put;
                                    break;
                                case MethodType.PATCH:
                                    method = HttpMethod.Patch;
                                    break;
                                case MethodType.DELETE:
                                    method = HttpMethod.Delete;
                                    break;
                                case MethodType.OPTIONS:
                                    method = HttpMethod.Options;
                                    break;
                                case MethodType.HEAD:
                                    method = HttpMethod.Head;
                                    break;
                                default:
                                    method = HttpMethod.Get;
                                    break;
                            }

                        var request = new HttpRequestMessage(method, url);
                        request.Version = httpVersion;
                        // HTTP/3 is asked for exactly: "or lower" quietly measured HTTP/2 instead
                        // (always, on hosts without libmsquic).
                        request.VersionPolicy = httpVersion == HttpVersion.Version30
                            ? HttpVersionPolicy.RequestVersionExact
                            : HttpVersionPolicy.RequestVersionOrLower;
                        if (incomingRequest.EnableConnectionReuse is null or false)
                            request.Headers.ConnectionClose = true;



                        if (incomingRequest.Body != null)
                        {
                            // buffer in and over...
                            var bytes = incomingRequest.Body;
                            request.Content = new ByteArrayContent(bytes);
                            if (MediaTypeHeaderValue.TryParse(incomingRequest.ContentType, out var contentType))
                                request.Content.Headers.ContentType = contentType;
                        }


                        if (String.IsNullOrWhiteSpace(incomingRequest.Base64Body) == false)
                        {
                            var decodedBody = Convert.FromBase64String(incomingRequest.Base64Body);

                            request.Content = new ByteArrayContent(decodedBody);
                            if (MediaTypeHeaderValue.TryParse(incomingRequest.ContentType, out var contentType))
                                request.Content.Headers.ContentType = contentType;
                        }

                        if (incomingRequest.RandomBytesBody.HasValue)
                        {
                            int seed = 0;
                            if (incomingRequest.RandomSeed.HasValue)
                                seed = incomingRequest.RandomSeed.Value;
                            else
                                seed = Guid.NewGuid().GetHashCode();
                            request.Content =
                                new ByteArrayContent(GenerateRandomBytes(incomingRequest.RandomBytesBody.Value, seed));
                            if (MediaTypeHeaderValue.TryParse(incomingRequest.ContentType, out var contentType))
                                request.Content.Headers.ContentType = contentType;
                        }



                        foreach (var header in headers)
                        {
                            if (request.Headers.TryAddWithoutValidation(header.Key, header.Value) == false)
                                request.Content?.Headers.TryAddWithoutValidation(header.Key, header.Value);
                        }

                        if (request.Headers.Contains("X-Action-Delay-API-Worker-Version") == false)
                            request.Headers.Add("X-Action-Delay-API-Worker-Version",
                                Assembly.GetCallingAssembly().GetName().Version.ToString());
                        if (request.Headers.Contains("Worker") == false)
                            request.Headers.Add("Worker", _localConfig.Location.ToUpper());

                        if (incomingRequest.DisableAutomaticResponseDecompression.HasValue == false || incomingRequest.DisableAutomaticResponseDecompression == false)
                        {
                            request.Headers.AcceptEncoding.ParseAdd("gzip, br, zstd");
                        }


                        MemoryStream? content = null;
                        HttpClient? newClient = null;
                        try
                        {
                            newClient = NewHttpClient(incomingRequest);
                            newClient.Timeout = Timeout.InfiniteTimeSpan; // ct carries the overall deadline
                            request.Options.Set(new HttpRequestOptionsKey<NetType>("IPVersion"),
                                incomingRequest.NetType ?? NetType.Either);
                            if (String.IsNullOrWhiteSpace(incomingRequest.DNSResolveOverride) == false)
                                request.Options.Set(new HttpRequestOptionsKey<string>("DNSResolveOverride"),
                                    incomingRequest.DNSResolveOverride);

                            if (String.IsNullOrWhiteSpace(incomingRequest.CustomDNSServerOverride) == false)
                                request.Options.Set(new HttpRequestOptionsKey<string>("CustomDNSServerOverride"),
                                    incomingRequest.CustomDNSServerOverride);
                            // The listener sees every System.Net event in the process, once per live
                            // listener, so only pay for it when the per-phase log line is wanted.
                            using var listener = _localConfig.EnableLogsForAllRequests ? new HttpEventListener() : null;
                            var sendStopwatch = Stopwatch.StartNew();
                            var response = await newClient.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, ct);
                            sendStopwatch.Stop();
                            bool needsBufferedBody = wantsBody || wantsBodyHash ||
                                (wantsBodyOnError && !response.IsSuccessStatusCode);
                            var responseContent = await ReadResponseWithLimit(response, ct, needsBufferedBody);
                            var responseContentHeaders = response.Content?.Headers;

                            double dnsResolveLatency = -1;
                            if (request.Options.TryGetValue(new HttpRequestOptionsKey<double>("DNSResolveLatency"),
                                    out var dnsResolveLatencyRaw)) dnsResolveLatency = dnsResolveLatencyRaw;


                            // This attempt only: SendAsync until headers (connection setup included) plus
                            // the body read, minus DNS. DNS goes through our own resolver in
                            // ConnectCallBackTask, which records its latency when this request opened
                            // a new connection.
                            responseTimeMs = sendStopwatch.Elapsed.TotalMilliseconds + responseContent.latencyMs;
                            if (dnsResolveLatency > 0)
                                responseTimeMs -= dnsResolveLatency;
                            if (listener != null)
                            {
                                var timings = listener.GetTimings();
                                perfInfo =
                                    $"DNS: {dnsResolveLatency}ms, Connect: {timings.SocketConnect?.TotalMilliseconds ?? 0}ms, SSL: {timings.SslHandshake?.TotalMilliseconds ?? 0}ms, Request: {timings.Request?.TotalMilliseconds ?? 0}ms, Response Headers: {timings.ResponseHeaders?.TotalMilliseconds ?? 0}ms, Response Content: {responseContent.latencyMs}ms.";
                            }
                            couldGetBody = responseContent.couldRead;
                            bool deCompressedResponse = false;
                            if (couldGetBody)
                            {
                                if (responseContent.memStream != null)
                                {
                                    if (incomingRequest.DisableAutomaticResponseDecompression.HasValue == false || incomingRequest.DisableAutomaticResponseDecompression == false)
                                    {
                                        var tryDecomp =
                                            ResolveStreamContentAutomaticCompression(responseContent.memStream, response);
                                        response.Content = tryDecomp.content;
                                        borrowedCompToReturn = tryDecomp.borrowDecompressor;
                                        if (String.IsNullOrWhiteSpace(tryDecomp.compressionResolved) == false)
                                            deCompressedResponse = true;
                                    }
                                    else
                                    {
                                        response.Content = new StreamContent(responseContent.memStream);
                                    }
                                }
                                else
                                {
                                    // Body was drained to Stream.Null — caller didn't need it
                                    response.Content = null;
                                }
                            }
                            else
                                response.Content = null;

                            if (response.Content?.Headers != null && responseContentHeaders != null)
                            {
                                foreach (var responseContentHeaderKvp in responseContentHeaders)
                                {
                                    if (deCompressedResponse &&
                                        responseContentHeaderKvp.Key.Equals("content-encoding",
                                            StringComparison.OrdinalIgnoreCase)) // if we decompressed this at edge, special behavior
                                    {
                                        if (responseContentHeaders.ContentEncoding != null &&
                                            responseContentHeaders.ContentEncoding.Count > 0)
                                        {
                                            // Keep only the encodings still applied to the body we return.
                                            var stillApplied = responseContentHeaders.ContentEncoding.SkipLast(1).ToList();
                                            if (stillApplied.Count > 0)
                                                response.Content.Headers.TryAddWithoutValidation(
                                                    responseContentHeaderKvp.Key, stillApplied);
                                            response.Content.Headers.TryAddWithoutValidation(
                                                "x-adp-original-content-encoding", responseContentHeaders.ContentEncoding.Last());
                                        }
                                    }
                                    else if (deCompressedResponse &&
                                        responseContentHeaderKvp.Key.Equals("content-length",
                                            StringComparison
                                                .OrdinalIgnoreCase)) // if we decompressed this at edge, special behavior 
                                    {
                                        // right now, we're just going to hide this..
                                        response.Content.Headers.TryAddWithoutValidation(
                                            "x-adp-original-content-length", responseContentHeaderKvp.Value);
                                    }
                                    else
                                    {
                                        response.Content.Headers.TryAddWithoutValidation(responseContentHeaderKvp.Key,
                                            responseContentHeaderKvp.Value);
                                    }
                                }

                            }

                            return response;
                        }
                        finally
                        {
                            newClient?.Dispose();
                        }
                    }, overallTimeout.Token);


                if (wantsBody == false && wantsBodyOnError && response.IsSuccessStatusCode == false)
                    wantsBody = true;

                if (couldGetBody == false && (wantsBody || wantsBodyHash))
                {
                    if (_localConfig.DisableLogsForErrors == false)
                    _logger.LogWarning(
                        "({source}): Received Query Request for {url}, h: {headers}, t: {timeout}, nt: {netType}, connectionReuse: {connectionReuse}, the return body was too large, Http Status Code: {httpErrorStatus}",
                        source,
                        incomingRequest.URL, incomingRequest.Headers.Count, incomingRequest.TimeoutMs,
                        incomingRequest.NetType, incomingRequest.EnableConnectionReuse, response.StatusCode);
                    return new SerializableHttpResponse
                    {
                        WasSuccess = false,
                        StatusCode = HttpStatusCode.BadGateway,
                        ProxyFailure = true,
                        FailureKind = ProbeFailureKind.BodyTooLarge,
                        Headers = ResolveHeaders(response.Headers, response.Content?.Headers, false, incomingRequest),
                        Body = string.Empty,
                        Info = $"The Response Body was too large",
                        ResponseTimeMs = Math.Round(responseTimeMs, 3),
                    };
                }
                if (_localConfig.EnableLogsForAllRequests)
                _logger.LogInformation(
                    "({source}): {url}, h: {headers}, t: {timeout}, nt: {netType}, dnsoverride {dnsOverride}, cust ns {nameserverOverride}, status {StatusCode}, httpVersion: {httpVersion}, connectionReuse: {connectionReuse}, Timings: {perfInfo}",
                    source, url, incomingRequest.Headers.Count, incomingRequest.TimeoutMs, incomingRequest.NetType,
                    incomingRequest.DNSResolveOverride, incomingRequest.CustomDNSServerOverride,
                    response.StatusCode, response.Version, incomingRequest.EnableConnectionReuse, perfInfo);

                string? output = null;
                string? hash = null;
                if (wantsBody)
                {
                    var bodyBytes = await response.Content.ReadAsByteArrayAsync();
                    // Hash the bytes received, not a re-encoding of the decoded string, so the hash
                    // is the same whether or not the body is returned.
                    if (wantsBodyHash) hash = Convert.ToHexString(SHA256.HashData(bodyBytes));
                    var decodedBody = new ByteArrayContent(bodyBytes);
                    decodedBody.Headers.ContentType = response.Content.Headers.ContentType;
                    output = await decodedBody.ReadAsStringAsync();
                }
                else
                {

                    if (response.Content != null)
                    {
                        var outputStream = await response.Content.ReadAsStreamAsync();
                        if (wantsBodyHash) hash = Convert.ToHexString(await SHA256.HashDataAsync(outputStream));
                        await outputStream.CopyToAsync(Stream.Null);
                    }
                }

                return new SerializableHttpResponse
                {
                    WasSuccess = response.IsSuccessStatusCode,
                    StatusCode = response.StatusCode,
                    Headers = ResolveHeaders(response.Headers, response.Content?.Headers, response.IsSuccessStatusCode, incomingRequest),
                    Body = output,
                    ResponseTimeMs = Math.Round(responseTimeMs, 3),
                    BodySha256 = hash,
                };
            }
            catch (HttpRequestException ex)
            {
                if (_localConfig.DisableLogsForErrors == false)
                _logger.LogWarning(ex,
                    "({source}): Received Query Request for {url}, headers: {headers}, timeout: {timeout}, NetType: {netType}, connectionReuse: {connectionReuse}, we had an HTTP Exception, Http Status Code: {httpErrorStatus}, {HttpRequestError}, {Message}.",
                    source, incomingRequest.URL, incomingRequest.Headers.Count, incomingRequest.TimeoutMs,
                    incomingRequest.NetType, incomingRequest.EnableConnectionReuse, ex.StatusCode, ex.HttpRequestError,
                    ex.Message);
                return new SerializableHttpResponse
                {
                    WasSuccess = false,
                    StatusCode = ex.StatusCode ?? HttpStatusCode.BadGateway,
                    ProxyFailure = ex.StatusCode == null,
                    // A real status code is an answer from the target, so there is no probe failure to
                    // report. Only classify when we never got one.
                    FailureKind = ex.StatusCode == null ? ClassifyRequestError(ex.HttpRequestError) : null,
                    Headers = new Dictionary<string, string>(),
                    Body = string.Empty,
                    Info = $"Http Request Error: {ex.HttpRequestError}, {ex.Message}"
                };
            }
            // The connection failed while reading the body (e.g. reset mid-response). HttpIOException
            // is not an HttpRequestException, so without this it was reported as an internal error.
            catch (HttpIOException ex)
            {
                if (_localConfig.DisableLogsForErrors == false)
                _logger.LogWarning(ex,
                    "({source}): Received Query Request for {url}, headers: {headers}, timeout: {timeout}, NetType: {netType}, connectionReuse: {connectionReuse}, the response body failed, {HttpRequestError}, {Message}.",
                    source, incomingRequest.URL, incomingRequest.Headers.Count, incomingRequest.TimeoutMs,
                    incomingRequest.NetType, incomingRequest.EnableConnectionReuse, ex.HttpRequestError, ex.Message);
                return new SerializableHttpResponse
                {
                    WasSuccess = false,
                    StatusCode = HttpStatusCode.BadGateway,
                    ProxyFailure = true,
                    FailureKind = ClassifyRequestError(ex.HttpRequestError),
                    Headers = new Dictionary<string, string>(),
                    Body = string.Empty,
                    Info = $"Http Request Error: {ex.HttpRequestError}, {ex.Message}"
                };
            }
            catch (Exception ex) when (ex is OperationCanceledException or TaskCanceledException)
            {
                if (_localConfig.DisableLogsForErrors == false)
                _logger.LogWarning(ex,
                    "({source}): Received Query Request for {url}, headers: {headers}, timeout: {timeout}, NetType: {netType}, connectionReuse: {connectionReuse}, we timed out.",
                    source, incomingRequest.URL, incomingRequest.Headers.Count, incomingRequest.TimeoutMs,
                    incomingRequest.NetType, incomingRequest.EnableConnectionReuse);
                return new SerializableHttpResponse
                {
                    WasSuccess = false,
                    // 504 rather than the 502 this used to fabricate: the target did not answer in
                    // time, which is a measurement of the target. ProxyFailure stays false for the
                    // same reason - flagging it lost the timeout entirely, because the Perf jobs
                    // only record an error when ProxyFailure is false.
                    StatusCode = HttpStatusCode.GatewayTimeout,
                    ProxyFailure = false,
                    FailureKind = ProbeFailureKind.Timeout,
                    Headers = new Dictionary<string, string>(),
                    Body = string.Empty,
                    Info = $"Timeout of {incomingRequest.TimeoutMs} :("
                };
            }
            catch (Exception ex)
            {
                _logger.LogError(ex,
                    "({source}): Received Query Request for {url}, headers: {headers}, timeout: {timeout}, NetType: {netType}, connectionReuse: {connectionReuse}, we had an exception.",
                    source, incomingRequest.URL, incomingRequest.Headers.Count, incomingRequest.TimeoutMs,
                    incomingRequest.NetType, incomingRequest.EnableConnectionReuse);
                return new SerializableHttpResponse
                {
                    WasSuccess = false,
                    StatusCode = HttpStatusCode.BadGateway,
                    ProxyFailure = true,
                    FailureKind = ProbeFailureKind.Internal,
                    Headers = new Dictionary<string, string>(),
                    Body = string.Empty,
                    Info = "Unhandled Exception :("
                };
            }
            finally
            {
                if (borrowedCompToReturn != null)
                    ReturnDecompressor(borrowedCompToReturn);
            }

        }

        private static readonly ConcurrentBag<Decompressor> _pool = new ConcurrentBag<Decompressor>();

        public Decompressor GetDecompressor()
        {
            if (_pool.TryTake(out var dctx))
            {
                return dctx;
            }
            else
            {
                var newDecomp = new Decompressor();
                return newDecomp;
            }
        }

        public void ReturnDecompressor(Decompressor dctx)
        {
            _pool.Add(dctx);
        }


      private  (StreamContent content, Decompressor? borrowDecompressor, string? compressionResolved) ResolveStreamContentAutomaticCompression(MemoryStream content, HttpResponseMessage response)
        {
            ICollection<string> contentEncodings = response.Content.Headers.ContentEncoding;
            if (contentEncodings.Count > 0)
            {
                string? last = null;
                foreach (string encoding in contentEncodings)
                {
                    last = encoding;
                }

                if (string.Equals(last, "gzip", StringComparison.OrdinalIgnoreCase))
                {
                    return (new StreamContent(new GZipStream(content, CompressionMode.Decompress)), null, last);
                }
                else if (string.Equals(last, "zstd", StringComparison.OrdinalIgnoreCase))
                {
                    var newComp = GetDecompressor();

                    return (new StreamContent(new ZstdSharp.DecompressionStream(content, newComp)), newComp, last);
                }
                else if (string.Equals(last, "br", StringComparison.OrdinalIgnoreCase))
                {
                    return (new StreamContent(new BrotliStream(content, CompressionMode.Decompress)), null, last);

                }
            }

            return (new StreamContent(content), null, null);
        }

    public static byte[] GenerateRandomBytes(int sizeInBytes, int seed)
        {
            byte[] randomBytes = new byte[sizeInBytes];
            var newRandom = new Random(seed);
            newRandom.NextBytes(randomBytes);
            return randomBytes;
        }
        /// <summary>
        /// Maps an <see cref="HttpRequestError"/> onto a <see cref="ProbeFailureKind"/>, for the case
        /// where the request died before the target gave us a status code.
        /// </summary>
        /// <remarks>
        /// Every branch here still reports a probe failure - Core attributes none of these to the
        /// target. The distinction is kept anyway because it is the difference between "this location
        /// cannot resolve DNS" and "this location cannot open sockets", which is what an operator
        /// actually needs, and because it lets a kind be promoted to upstream evidence later without
        /// having to re-instrument the fleet.
        /// </remarks>
        public static string ClassifyRequestError(HttpRequestError error) => error switch
        {
            HttpRequestError.NameResolutionError => ProbeFailureKind.Dns,
            HttpRequestError.ConnectionError or HttpRequestError.ProxyTunnelError => ProbeFailureKind.Connect,
            HttpRequestError.SecureConnectionError or HttpRequestError.UserAuthenticationError => ProbeFailureKind.Tls,
            HttpRequestError.HttpProtocolError or HttpRequestError.InvalidResponse
                or HttpRequestError.ResponseEnded or HttpRequestError.VersionNegotiationError
                or HttpRequestError.ExtendedConnectNotSupported => ProbeFailureKind.Protocol,
            // ConfigurationLimitExceeded and Unknown are ours until proven otherwise.
            _ => ProbeFailureKind.Internal,
        };

    public Dictionary<string, string> ResolveHeaders(HttpResponseHeaders responseHeaders, HttpContentHeaders? contentHeaders, bool isSuccessCode,
            SerializableHttpRequest req)
    {
        Dictionary<string, string> fullHeadersList = new Dictionary<string, string>(responseHeaders.ToDictionary(x => x.Key, pair => String.Join(",", pair.Value)));

        if (contentHeaders != null)
        {
            foreach (var headerKvp in contentHeaders)
            {
                fullHeadersList[headerKvp.Key] = String.Join(",", headerKvp.Value);
            }
        }


        // if none set, return all
            if (req.NoResponseHeaders.HasValue == false && req.ResponseHeaders == null &&
                req.AlwaysAllResponseHeadersOnNonSuccessStatusCode.HasValue == false)
            {
                return fullHeadersList;
            }

            // if return non-success and non-success
            if (req.AlwaysAllResponseHeadersOnNonSuccessStatusCode.HasValue &&
                req.AlwaysAllResponseHeadersOnNonSuccessStatusCode.Value && isSuccessCode == false)
            {
                return fullHeadersList;
            }
            // if some set, return just what was ordered
            if (req.ResponseHeaders != null && req.ResponseHeaders.Any())
            {
                HashSet<string> allowedHeaders =
                    new HashSet<string>(req.ResponseHeaders.ToList(), StringComparer.OrdinalIgnoreCase);
                return fullHeadersList.Where(header => allowedHeaders.Contains(header.Key))
                    .ToDictionary(x => x.Key, pair => pair.Value);
            }
            // if set to not get any
            if (req.NoResponseHeaders.HasValue && req.NoResponseHeaders.Value)
            {
                return new Dictionary<string, string>();
            }

            // otherwise fallback to giving all
            return fullHeadersList;
        }


    public async Task<(MemoryStream? memStream, bool couldRead, double latencyMs)> ReadResponseWithLimit(HttpResponseMessage msg, CancellationToken token, bool bufferContent = true)
    {
        var stopWatch = Stopwatch.StartNew();

        if (!bufferContent)
        {
            // Drain directly to Stream.Null — no memory allocation, no size cap, connection kept alive
            using var stream = await msg.Content.ReadAsStreamAsync(token);
            await stream.CopyToAsync(Stream.Null, token);
            stopWatch.Stop();
            return (null, true, stopWatch.Elapsed.TotalMilliseconds);
        }

            var byteLimit = 10 * 1024 * 1024; // 10 MB
            var totalBytesRead = 0L;
            var memStream = new MemoryStream();

            using (var stream = await msg.Content.ReadAsStreamAsync(token))
            {
                var buffer = new byte[8192];
                var bytesRead = 0;

                while ((bytesRead = await stream.ReadAsync(buffer, 0, buffer.Length, token)) > 0)
                {
                    totalBytesRead += bytesRead;

                    if (totalBytesRead > byteLimit)
                    {
                        stopWatch.Stop();
                        return (null, false, stopWatch.Elapsed.TotalMilliseconds);
                    }

                    stopWatch.Stop();
                    await memStream.WriteAsync(buffer, 0, bytesRead, token);
                    stopWatch.Start();
                }
            }

            stopWatch.Stop();
            memStream.Position = 0;
            return (memStream, true, stopWatch.Elapsed.TotalMilliseconds);
        }



    private static  IAsyncPolicy<HttpResponseMessage> httpRetryPolicy(int retries) =>
            HttpPolicyExtensions
                .HandleTransientHttpError()
                .Or<HttpIOException>()
                .WaitAndRetryAsync(retries, retryAttempt => TimeSpan.FromMilliseconds(Math.Max(50, retryAttempt * 50)));

  
    }




//https://stackoverflow.com/a/74885933
internal sealed class HttpEventListener : EventListener
    {
        // Constant necessary for attaching ActivityId to the events.
        public const EventKeywords TasksFlowActivityIds = (EventKeywords)0x80;
        private AsyncLocal<HttpRequestTimingDataRaw> _timings = new AsyncLocal<HttpRequestTimingDataRaw>();

        internal HttpEventListener()
        {
            // set variable here
            _timings.Value = new HttpRequestTimingDataRaw();
        }

        protected override void OnEventSourceCreated(EventSource eventSource)
        {
            // List of event source names provided by networking in .NET 5.
            if (eventSource.Name == "System.Net.Http" ||
                eventSource.Name == "System.Net.Sockets" ||
                eventSource.Name == "System.Net.Security" ||
                eventSource.Name == "System.Net.NameResolution")
            {
                EnableEvents(eventSource, EventLevel.LogAlways);
            }
            // Turn on ActivityId.
            else if (eventSource.Name == "System.Threading.Tasks.TplEventSource")
            {
                // Attach ActivityId to the events.
                EnableEvents(eventSource, EventLevel.LogAlways, TasksFlowActivityIds);
            }
        }

        protected override void OnEventWritten(EventWrittenEventArgs eventData)
        {
            var timings = _timings.Value;
            if (timings == null)
                return; // some event which is not related to this scope, ignore it
            var fullName = eventData.EventSource.Name + "." + eventData.EventName;

            switch (fullName)
            {
                case "System.Net.Http.RequestStart":
                    timings.RequestStart = eventData.TimeStamp;
                    break;
                case "System.Net.Http.RequestStop":
                    timings.RequestStop = eventData.TimeStamp;
                    break;
                case "System.Net.NameResolution.ResolutionStart":
                    timings.DnsStart = eventData.TimeStamp;
                    break;
                case "System.Net.NameResolution.ResolutionStop":
                    timings.DnsStop = eventData.TimeStamp;
                    break;
                case "System.Net.Sockets.ConnectStart":
                    timings.SocketConnectStart = eventData.TimeStamp;
                    break;
                case "System.Net.Sockets.ConnectStop":
                    timings.SocketConnectStop = eventData.TimeStamp;
                    break;
                case "System.Net.Security.HandshakeStart":
                    timings.SslHandshakeStart = eventData.TimeStamp;
                    break;
                case "System.Net.Security.HandshakeStop":
                    timings.SslHandshakeStop = eventData.TimeStamp;
                    break;
                case "System.Net.Http.RequestHeadersStart":
                    timings.RequestHeadersStart = eventData.TimeStamp;
                    break;
                case "System.Net.Http.RequestHeadersStop":
                    timings.RequestHeadersStop = eventData.TimeStamp;
                    break;
                case "System.Net.Http.ResponseHeadersStart":
                    timings.ResponseHeadersStart = eventData.TimeStamp;
                    break;
                case "System.Net.Http.ResponseHeadersStop":
                    timings.ResponseHeadersStop = eventData.TimeStamp;
                    break;
                case "System.Net.Http.ResponseContentStart":
                    timings.ResponseContentStart = eventData.TimeStamp;
                    break;
                case "System.Net.Http.ResponseContentStop":
                    timings.ResponseContentStop = eventData.TimeStamp;
                    break;
            }
        }

        public HttpRequestTimings GetTimings()
        {
            var raw = _timings.Value!;
            return new HttpRequestTimings
            {
                Request = raw.RequestStop - raw.RequestStart,
                Dns = raw.DnsStop - raw.DnsStart,
                SslHandshake = raw.SslHandshakeStop - raw.SslHandshakeStart,
                SocketConnect = raw.SocketConnectStop - raw.SocketConnectStart,
                RequestHeaders = raw.RequestHeadersStop - raw.RequestHeadersStart,
                ResponseHeaders = raw.ResponseHeadersStop - raw.ResponseHeadersStart,
                ResponseContent = raw.ResponseContentStop - raw.ResponseContentStart
            };
        }

        public class HttpRequestTimings
        {
            public TimeSpan? Request { get; set; }
            public TimeSpan? Dns { get; set; }
            public TimeSpan? SslHandshake { get; set; }
            public TimeSpan? SocketConnect { get; set; }
            public TimeSpan? RequestHeaders { get; set; }
            public TimeSpan? ResponseHeaders { get; set; }
            public TimeSpan? ResponseContent { get; set; }
        }

        private class HttpRequestTimingDataRaw
        {
            public DateTime? DnsStart { get; set; }
            public DateTime? DnsStop { get; set; }
            public DateTime? RequestStart { get; set; }
            public DateTime? RequestStop { get; set; }
            public DateTime? SocketConnectStart { get; set; }
            public DateTime? SocketConnectStop { get; set; }
            public DateTime? SslHandshakeStart { get; set; }
            public DateTime? SslHandshakeStop { get; set; }
            public DateTime? RequestHeadersStart { get; set; }
            public DateTime? RequestHeadersStop { get; set; }
            public DateTime? ResponseHeadersStart { get; set; }
            public DateTime? ResponseHeadersStop { get; set; }
            public DateTime? ResponseContentStart { get; set; }
            public DateTime? ResponseContentStop { get; set; }
        }
    }