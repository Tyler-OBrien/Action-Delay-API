using System.Text;
using Action_Delay_Api_HealthChecks.Broker;
using Action_Delay_Api_HealthChecks.Models;
using Action_Delay_Api_HealthChecks.Roster;

namespace Action_Delay_Api_HealthChecks.Alerting
{
    public class RosterAlerter
    {
        private readonly LocalConfig _config;
        private readonly ILogger<RosterAlerter> _logger;
        private readonly SlackWebhookBroker _slack;

        public RosterAlerter(SlackWebhookBroker slack, LocalConfig config, ILogger<RosterAlerter> logger)
        {
            _slack = slack;
            _config = config;
            _logger = logger;
        }

        public async Task Emit(IReadOnlyList<RosterTransition> transitions, CancellationToken token)
        {
            if (transitions.Count == 0)
                return;

            var message = string.Join("\n", transitions.Select(Render));
            _logger.LogWarning($"Roster transitions:\n{message}");

            if (string.IsNullOrWhiteSpace(_config.SLACK_WEBHOOK_URL))
                return;

            try
            {
                // One post per cycle - twenty simultaneous transitions as twenty posts is unreadable
                // and runs straight into Slack's rate limit.
                var result = await _slack.SendWebhook(_config.SLACK_WEBHOOK_URL, message,
                    _config.LocationName ?? "roster");

                if (result.IsFailed)
                    _logger.LogError($"Failed to post roster alert: {result.Errors.FirstOrDefault()?.Message}");
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Failed to post roster alert");
            }
        }

        public static string Render(RosterTransition transition) => transition.Kind switch
        {
            TransitionKind.NodeDown => RenderNodeDown(transition),
            TransitionKind.NodeRecovered =>
                $"🟢 *{transition.Location}* has RECOVERED — back in the roster{Age(transition.Duration)}.",
            TransitionKind.FamilyDown => RenderFamilyDown(transition),
            TransitionKind.FamilyRecovered =>
                $"🟢 *{transition.Location}* {Family(transition.Family)} recovered — dual-stack restored, un-pinning{Age(transition.Duration, " after ")}.",
            TransitionKind.BreakOpen =>
                $"🚨 *BROKEN OPEN on {transition.Location}* — {transition.Detail}. Serving the roster exactly as configured and freezing all state. Investigate this host, not the edge.",
            TransitionKind.BreakOpenCleared =>
                $"✅ *{transition.Location} recovered* — {transition.Affected}/{transition.Total} reachable, resuming normal roster evaluation.",
            TransitionKind.Reminder => RenderReminder(transition),
            _ => $"*{transition.Location}*: {transition.Kind}"
        };

        private static string RenderNodeDown(RosterTransition transition)
        {
            var builder = new StringBuilder($"🔴 *{transition.Location}* is DOWN — ");

            if (transition.ConfigPinned)
                builder.Append(
                    "pinned to a single family by config and that family failed. Not falling back (config override). ");
            else
                builder.Append("every probed family failed. ");

            if (string.IsNullOrWhiteSpace(transition.Detail) == false)
                builder.Append(transition.Detail).Append(". ");

            builder.Append("Removed from the roster.");
            return builder.ToString();
        }

        private static string RenderFamilyDown(RosterTransition transition)
        {
            var down = Family(transition.Family);
            var advertised = Family(transition.AdvertisedNetType);

            var prefix = transition.Policy is LocationNetPolicy.V6PreferredFallback
                or LocationNetPolicy.V4PreferredFallback
                ? $"🟠 *{transition.Location}* fell back to {advertised} — policy {transition.Policy}, {down} failed"
                : $"🟠 *{transition.Location}* {down} is DOWN — now advertising {advertised}-only";

            return string.IsNullOrWhiteSpace(transition.Detail)
                ? prefix + "."
                : $"{prefix}. ({down}: {transition.Detail})";
        }

        private static string RenderReminder(RosterTransition transition)
        {
            var down = transition.DownLocations is { Count: > 0 }
                ? string.Join(", ", transition.DownLocations)
                : "none";
            var pinned = transition.PinnedLocations is { Count: > 0 }
                ? string.Join(", ", transition.PinnedLocations)
                : "none";

            return $"⚠️ Roster still degraded on {transition.Location} — Down: {down}. Single-family: {pinned}.";
        }

        private static string Family(NetType? family) => family switch
        {
            NetType.IPv4 => "IPv4",
            NetType.IPv6 => "IPv6",
            _ => "dual-stack"
        };

        private static string Age(TimeSpan? duration, string prefix = " after ")
        {
            if (duration is null)
                return string.Empty;

            var value = duration.Value;
            return value.TotalHours >= 1
                ? $"{prefix}{value.TotalHours:F0}h{value.Minutes:D2}m"
                : $"{prefix}{Math.Max(1, value.TotalMinutes):F0}m";
        }
    }
}
