using System.Diagnostics;
using Microsoft.Extensions.Logging;

namespace Action_Delay_API_Core.Services
{
    /// <summary>Sends rows to JetStream again until it has all of them, long enough for NATS to restart.</summary>
    public static class PublishRetry
    {
        /// <summary>How long JetStream has to confirm the rows of one try.</summary>
        public static readonly TimeSpan AnswerWithin = TimeSpan.FromSeconds(5);
        public static readonly TimeSpan GiveUpAfter = TimeSpan.FromSeconds(20);

        /// <param name="publish">Sends rows once and returns those that were not confirmed, and why.</param>
        public static async Task UntilStored<T>(List<T> rows, Func<List<T>, Task<(List<T> Left, Exception? Error)>> publish,
            ILogger logger, TimeSpan? firstPause = null, TimeSpan? giveUpAfter = null)
        {
            var started = Stopwatch.StartNew();
            for (var attempt = 1; rows.Count > 0; attempt++)
            {
                var (left, error) = await publish(rows);
                if (left.Count == 0) return;
                if (started.Elapsed >= (giveUpAfter ?? GiveUpAfter))
                    throw new InvalidOperationException($"{left.Count} rows were not stored in NATS after {attempt} tries", error);
                logger.LogWarning(error, "NATS did not confirm {Left} of {Rows} rows for ClickHouse, try {Attempt}, trying again", left.Count, rows.Count, attempt);
                rows = left;
                await Task.Delay(ClickHouseRetry.PauseAfter(attempt, firstPause ?? ClickHouseRetry.DefaultPause));
            }
        }
    }
}
