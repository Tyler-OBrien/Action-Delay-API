using FluentResults;

namespace Action_Delay_API_Core.Broker.QueueTest
{
    /// <summary>Sends what the queue and log tests wait for. Its arrival is reported to our REST API, not here.</summary>
    public interface IQueueTestBroker
    {
        /// <summary>Has the Worker in <c>scripts/queue-delay</c>, or the Lambda function in <c>scripts/queue-delay-aws</c>, put a message on its queue.</summary>
        Task<Result<SentQueueMessage>> SendMessage(string endpoint, string apiKey, string id, int attempt, CancellationToken token);

        /// <summary>Asks the Fastly service in <c>scripts/fastly-log-delay</c> for a page, so that it writes a log line.</summary>
        Task<Result<SentQueueMessage>> RequestPage(string endpoint, string apiKey, string id, int attempt, CancellationToken token);
    }

    /// <param name="SentAt">Unix milliseconds, on the clock that also notes the arrival.</param>
    /// <param name="SendMs">How long it took to be accepted.</param>
    public record SentQueueMessage(long SentAt, double SendMs);
}
