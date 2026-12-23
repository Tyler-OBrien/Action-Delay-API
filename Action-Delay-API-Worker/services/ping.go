package services

import (
	"context"
	"fmt"
	"log/slog"
	"math"
	"math/rand/v2"
	"net"
	"time"

	"action-delay-api-worker/config"
	"action-delay-api-worker/metrics"
	"action-delay-api-worker/models"

	"golang.org/x/net/icmp"
	"golang.org/x/net/ipv4"
	"golang.org/x/net/ipv6"
)

type PingService struct {
	cfg    *config.Config
	logger *slog.Logger
}

func NewPingService(cfg *config.Config, logger *slog.Logger) *PingService {
	return &PingService{cfg: cfg, logger: logger.With("service", "ping")}
}

func (s *PingService) PerformPing(ctx context.Context, req *models.PingRequest) *models.PingResponse {
	if req.Public {
		return s.performPublic(ctx, req)
	}
	resp := s.ping(ctx, req)
	metrics.Observe("ping", req.Hostname, resp.FailureKind, resp.WasSuccess, resp.ResponseTimeMsAvg)
	return resp
}

// performPublic pings a host a stranger asked for under the rules in public.go.
func (s *PingService) performPublic(ctx context.Context, req *models.PingRequest) *models.PingResponse {
	resp := func() *models.PingResponse {
		if err := checkTargets(req.Hostname); err != nil || req.Hostname == "" {
			failed := models.FailedPingResponse("the host is not allowed")
			failed.FailureKind = models.FailureRefused
			return failed
		}
		release, ok := acquirePublicSlot()
		if !ok {
			failed := models.FailedPingResponse(publicBusyInfo)
			failed.FailureKind = models.FailureBusy
			return failed
		}
		defer release()
		count := 1
		if req.PingCount != nil {
			count = max(1, min(*req.PingCount, publicMaxPings))
		}
		return s.ping(ctx, &models.PingRequest{
			Hostname: req.Hostname, NetType: req.NetType, PingCount: &count,
			TimeoutMs: publicTimeout(req.TimeoutMs), Public: true, BlockedTargets: req.BlockedTargets,
		})
	}()
	resp.Public = true
	metrics.Observe("public_ping", publicMetricsHost, resp.FailureKind, resp.WasSuccess, resp.ResponseTimeMsAvg)
	return resp
}

// maxPingCount caps a request's PingCount.
const maxPingCount = 100

// minPingWait is the least time one echo waits for its reply.
var minPingWait = time.Second

func (s *PingService) ping(ctx context.Context, req *models.PingRequest) *models.PingResponse {
	if err := checkTargets(req.Hostname, req.CustomDNSServerOverride); err != nil {
		return models.FailedPingResponse(err.Error())
	}

	timeout := requestTimeoutMs(req.TimeoutMs, 5000)
	// TimeoutMs bounds the whole request: resolution and every ping share it.
	ctx, cancel := context.WithTimeout(ctx, time.Duration(timeout)*time.Millisecond)
	defer cancel()

	pingCount := 1
	if req.PingCount != nil && *req.PingCount > 0 {
		// Core sends 10; the cap stops a huge count with failing writes spinning until the deadline
		pingCount = min(*req.PingCount, maxPingCount)
	}

	// Resolve hostname to IP
	var addr net.IP
	if ip := net.ParseIP(req.Hostname); ip != nil {
		addr = ip
	} else {
		ips, failure := s.resolveHostname(ctx, req)
		if failure != nil {
			if req.Public && failure.FailureKind == models.FailureDNS {
				failure.Info = publicNoAddress + " for " + req.Hostname
			}
			return failure
		}
		addr = ips[0]
	}
	if req.Public {
		allowed, err := publicTargets([]net.IP{addr}, req.BlockedTargets)
		if err != nil {
			failed := models.FailedPingResponse(err.Error())
			failed.FailureKind = models.FailureRefused
			return failed
		}
		addr = allowed[0]
	}

	// Perform ICMP ping
	results, sent, errInfo, localFailure := s.doICMPPing(ctx, addr, pingCount)
	if req.Public {
		return publicPingResponse(addr, results, sent, errInfo, localFailure)
	}
	metrics.Ping(req.Hostname, sent, len(results))

	if len(results) > 0 {
		avg := 0.0
		for _, r := range results {
			avg += r
		}
		avg = avg / float64(len(results))
		avg = math.Round(avg*10000) / 10000

		if s.cfg.EnableLogsForAllRequests {
			s.logger.Info("ping completed",
				"hostname", req.Hostname,
				"addr", addr.String(),
				"pingCount", pingCount,
				"avgMs", avg)
		}

		return &models.PingResponse{
			WasSuccess:        true,
			ResponseTimeMsAvg: avg,
			Info:              errInfo,
		}
	}

	// No ping could leave this host (no raw socket, no route), so it is our failure, not the target's.
	if localFailure != "" {
		resp := models.FailedPingResponse(errInfo)
		resp.FailureKind = localFailure
		return resp
	}

	// Every ping got a definite negative from the network rather than failing on our side, so
	// ProxyFailure stays unset; a timeout is named so Core counts it against the target.
	resp := &models.PingResponse{
		WasSuccess: false,
		Info:       errInfo,
	}
	if errInfo == "Timeout" || errInfo == "TimedOut" {
		resp.FailureKind = models.FailureTimeout
	}
	return resp
}

// publicPingResponse reports loss and the spread of the replies, which Core has no use for.
func publicPingResponse(addr net.IP, results []float64, sent int, errInfo, localFailure string) *models.PingResponse {
	resp := &models.PingResponse{RemoteIP: addr.String(), Sent: sent, Received: len(results)}
	if len(results) == 0 {
		resp.FailureKind = models.FailureTimeout
		resp.Info = "no reply"
		if localFailure != "" {
			resp.FailureKind, resp.ProxyFailure = localFailure, true
			resp.Info = "this location could not send the ping"
		}
		return resp
	}
	resp.WasSuccess = true
	resp.ResponseTimeMsMin, resp.ResponseTimeMsMax = results[0], results[0]
	sum := 0.0
	for _, r := range results {
		sum += r
		resp.ResponseTimeMsMin = min(resp.ResponseTimeMsMin, r)
		resp.ResponseTimeMsMax = max(resp.ResponseTimeMsMax, r)
	}
	resp.ResponseTimeMsAvg = math3(sum / float64(len(results)))
	return resp
}

// resolveHostname resolves with the C# worker's retry policy (6 retries on errors) and failure shapes.
func (s *PingService) resolveHostname(ctx context.Context, req *models.PingRequest) ([]net.IP, *models.PingResponse) {
	var ips []net.IP
	var err error
	for attempt := 0; attempt <= 6; attempt++ {
		if attempt > 0 {
			delay := time.Duration(max(50, attempt*50)) * time.Millisecond
			select {
			case <-ctx.Done():
			case <-time.After(delay):
			}
		}
		if ctx.Err() != nil {
			break
		}
		ips, err = ResolveWithNetTypeAndServer(ctx, req.Hostname, req.NetType, req.CustomDNSServerOverride)
		if err == nil || req.Public { // public probes get one try
			break
		}
	}

	failure := func(kind, info string) *models.PingResponse {
		resp := models.FailedPingResponse(info)
		resp.FailureKind = kind
		return resp
	}
	if ctx.Err() != nil && len(ips) == 0 {
		return nil, failure(models.FailureTimeout, "Timeout on resolving Hostname :(")
	}
	if err != nil {
		if !s.cfg.DisableLogsForErrors {
			s.logger.Warn("failed to resolve hostname", "error", err, "hostname", req.Hostname)
		}
		return nil, failure(resolveFailureKind(err), fmt.Sprintf("Internal Error when trying to resolve Hostname into IP: %v", err))
	}
	if len(ips) == 0 {
		netType := "Either"
		if req.NetType != nil {
			netType = map[models.NetType]string{models.NetTypeEither: "Either", models.NetTypeIPv4: "IPv4", models.NetTypeIPv6: "IPv6"}[*req.NetType]
		}
		return nil, failure(models.FailureDNS, fmt.Sprintf("Unable to resolve hostname %s, trying to net type %s w/ override %s",
			req.Hostname, netType, req.CustomDNSServerOverride))
	}
	return ips, nil
}

// doICMPPing sends count echo requests. Each waits its share of ctx's deadline (at least
// minPingWait) for the reply, so one lost echo does not use up the time for the rest, and only a reply carrying our ID and sequence from addr counts - a raw ICMP socket also sees
// replies meant for other pings running in this process. localFailure is set when nothing could be
// sent from this host: FailureInternal without a raw ICMP socket, FailureConnect when every write
// failed (e.g. no route for the address family).
func (s *PingService) doICMPPing(ctx context.Context, addr net.IP, count int) (results []float64, sent int, lastErr string, localFailure string) {
	isIPv6 := addr.To4() == nil

	var network string
	var proto int
	var msgType, replyType icmp.Type

	if isIPv6 {
		network = "ip6:ipv6-icmp"
		proto = 58 // ICMPv6
		msgType, replyType = ipv6.ICMPTypeEchoRequest, ipv6.ICMPTypeEchoReply
	} else {
		network = "ip4:icmp"
		proto = 1 // ICMP
		msgType, replyType = ipv4.ICMPTypeEcho, ipv4.ICMPTypeEchoReply
	}

	conn, err := icmp.ListenPacket(network, "")
	if err != nil {
		return nil, 0, fmt.Sprintf("failed to listen: %v", err), models.FailureInternal
	}
	defer conn.Close()

	writeFailed := false
	id := rand.IntN(0xffff) + 1
	dst := net.Addr(&net.IPAddr{IP: addr})
	reply := make([]byte, 1500)

	deadline, _ := ctx.Deadline()
	perPing := max(time.Until(deadline)/time.Duration(count), minPingWait)

	for i := 0; i < count; i++ {
		if ctx.Err() != nil || !time.Now().Before(deadline) {
			if lastErr == "" {
				lastErr = "Timeout"
			}
			break
		}

		seq := i + 1
		msgBytes, err := (&icmp.Message{
			Type: msgType,
			Code: 0,
			Body: &icmp.Echo{ID: id, Seq: seq, Data: []byte("ACTION-DELAY-PING")},
		}).Marshal(nil)
		if err != nil {
			lastErr = fmt.Sprintf("marshal error: %v", err)
			continue
		}

		start := time.Now()
		pingDeadline := start.Add(perPing)
		if pingDeadline.After(deadline) {
			pingDeadline = deadline
		}
		_ = conn.SetReadDeadline(pingDeadline)
		if _, err := conn.WriteTo(msgBytes, dst); err != nil {
			lastErr = fmt.Sprintf("write error: %v", err)
			writeFailed = true
			continue
		}
		sent++

		for {
			n, peer, err := conn.ReadFrom(reply)
			if err != nil {
				if netErr, ok := err.(net.Error); ok && netErr.Timeout() {
					lastErr = "TimedOut"
				} else {
					lastErr = fmt.Sprintf("read error: %v", err)
				}
				break
			}
			elapsed := time.Since(start)
			if ipAddr, ok := peer.(*net.IPAddr); !ok || !ipAddr.IP.Equal(addr) {
				continue
			}
			rm, err := icmp.ParseMessage(proto, reply[:n])
			if err != nil || rm.Type != replyType {
				continue
			}
			if echo, ok := rm.Body.(*icmp.Echo); !ok || echo.ID != id || echo.Seq != seq {
				continue
			}
			results = append(results, ms(elapsed))
			break
		}
	}

	if sent == 0 && writeFailed {
		return results, sent, lastErr, models.FailureConnect
	}
	return results, sent, lastErr, ""
}
