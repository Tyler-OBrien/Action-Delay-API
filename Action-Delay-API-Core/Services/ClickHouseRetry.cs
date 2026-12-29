using Microsoft.Extensions.Logging;

namespace Action_Delay_API_Core.Services
{
    /// <summary>
    /// Repeats a ClickHouse call that failed on the connection, not on the query.
    ///
    /// Only for calls that are safe to send twice. The bulk copy's InitAsync is one: it opens the
    /// connection and reads the column types, and writes nothing. It is also where a write from a
    /// Core on another host fails: ClickHouse closes an idle HTTP connection after 10 seconds
    /// (keep_alive_timeout), and a request sent on that connection just as it closes dies with
    /// "The response ended prematurely". Before this, such a failure dropped the whole run from
    /// this ClickHouse while the copy sent over NATS went through.
    ///
    /// The pauses double and add up to about 20 seconds, so that a run which ends while ClickHouse
    /// restarts is stored too: on the US server that took 15 seconds, and seven runs were lost.
    ///
    /// Do not wrap WriteToServerAsync in this: an insert whose answer was lost may have been
    /// applied, and sending it again would duplicate the rows.
    /// </summary>
    public static class ClickHouseRetry
    {
        public const int DefaultAttempts = 8;
        public static readonly TimeSpan DefaultPause = TimeSpan.FromMilliseconds(250);
        public static readonly TimeSpan LongestPause = TimeSpan.FromSeconds(6);

        /// <summary>The pause after a failed attempt, counted from 1.</summary>
        public static TimeSpan PauseAfter(int attempt, TimeSpan first) =>
            TimeSpan.FromMilliseconds(Math.Min(first.TotalMilliseconds * Math.Pow(2, attempt - 1), LongestPause.TotalMilliseconds));

        public static async Task OnConnectionError(Func<Task> action, ILogger logger, string what,
            int attempts = DefaultAttempts, TimeSpan? pause = null)
        {
            for (var attempt = 1; ; attempt++)
            {
                try
                {
                    await action();
                    return;
                }
                catch (Exception ex) when (attempt < attempts && IsConnectionError(ex))
                {
                    logger.LogWarning(ex, "ClickHouse connection failed for {What}, attempt {Attempt} of {Attempts}, trying again", what, attempt, attempts);
                    await Task.Delay(PauseAfter(attempt, pause ?? DefaultPause));
                }
            }
        }

        /// <summary>True when the request never got an answer. A ClickHouse error answer is not one.</summary>
        public static bool IsConnectionError(Exception ex)
        {
            for (Exception? e = ex; e != null; e = e.InnerException)
            {
                // StatusCode is set when the server answered with an error: that is not a connection failure.
                if (e is HttpRequestException { StatusCode: null } || e is IOException || e is System.Net.Sockets.SocketException)
                    return true;
            }
            return false;
        }
    }
}
