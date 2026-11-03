package services

import "strings"

// dotnetKnownHeaders is System.Net.Http.KnownHeaders from the .NET 11 runtime (pulled by reflection).
// The C# worker reports these under their canonical names and every other header the way it arrived,
// which is lower case over HTTP/2. Core looks some up case-sensitively (e.g. "colo").
var dotnetKnownHeaders = func() map[string]string {
	m := make(map[string]string)
	for _, name := range []string{
		"Accept",
		"Accept-Charset",
		"Accept-Encoding",
		"Accept-Language",
		"Accept-Patch",
		"Accept-Ranges",
		"Access-Control-Allow-Credentials",
		"Access-Control-Allow-Headers",
		"Access-Control-Allow-Methods",
		"Access-Control-Allow-Origin",
		"Access-Control-Expose-Headers",
		"Access-Control-Max-Age",
		"Age",
		"Allow",
		"Alt-Svc",
		"Alt-Used",
		"Authorization",
		"Cache-Control",
		"Connection",
		"Content-Disposition",
		"Content-Encoding",
		"Content-Language",
		"Content-Length",
		"Content-Location",
		"Content-MD5",
		"Content-Range",
		"Content-Security-Policy",
		"Content-Type",
		"Cookie",
		"Cookie2",
		"Cross-Origin-Resource-Policy",
		"Date",
		"ETag",
		"Expect",
		"Expect-CT",
		"Expires",
		"From",
		"Host",
		"If-Match",
		"If-Modified-Since",
		"If-None-Match",
		"If-Range",
		"If-Unmodified-Since",
		"Keep-Alive",
		"Last-Modified",
		"Link",
		"Location",
		"Max-Forwards",
		"Origin",
		"P3P",
		"Pragma",
		"Proxy-Authenticate",
		"Proxy-Authorization",
		"Proxy-Connection",
		"Proxy-Support",
		"Public-Key-Pins",
		"Range",
		"Referer",
		"Referrer-Policy",
		"Refresh",
		"Retry-After",
		"Sec-WebSocket-Accept",
		"Sec-WebSocket-Extensions",
		"Sec-WebSocket-Key",
		"Sec-WebSocket-Protocol",
		"Sec-WebSocket-Version",
		"Server",
		"Server-Timing",
		"Set-Cookie",
		"Set-Cookie2",
		"Strict-Transport-Security",
		"TE",
		"TSV",
		"Timing-Allow-Origin",
		"Trailer",
		"Transfer-Encoding",
		"Upgrade",
		"Upgrade-Insecure-Requests",
		"User-Agent",
		"Vary",
		"Via",
		"WWW-Authenticate",
		"Warning",
		"X-AspNet-Version",
		"X-Cache",
		"X-Content-Duration",
		"X-Content-Type-Options",
		"X-Frame-Options",
		"X-MSEdge-Ref",
		"X-Powered-By",
		"X-Request-ID",
		"X-Served-By",
		"X-UA-Compatible",
		"X-XSS-Protection",
		"grpc-encoding",
		"grpc-message",
		"grpc-status",
	} {
		m[strings.ToLower(name)] = name
	}
	return m
}()

// dotnetHeaderName maps a response header name to the casing the C# worker would report. Go's
// client canonicalizes names on read, so for HTTP/1.1 the original casing of unknown headers is
// gone; lower case matches the C# worker over HTTP/2, which is how most targets are reached.
func dotnetHeaderName(name string) string {
	lower := strings.ToLower(name)
	if known, ok := dotnetKnownHeaders[lower]; ok {
		return known
	}
	return lower
}
