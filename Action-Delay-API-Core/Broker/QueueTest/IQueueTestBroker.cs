using FluentResults;

namespace Action_Delay_API_Core.Broker.QueueTest
{
    /// <summary>The Worker in <c>scripts/queue-delay</c>, which sends messages to a Cloudflare queue and notes when they arrive.</summary>
    public interface IQueueTestBroker
    {
        Task<Result<SentQueueMessage>> Send(string endpoint, string apiKey, CancellationToken token);

        Task<Result<ReceivedQueueMessage>> GetReceived(string endpoint, string apiKey, string messageId, CancellationToken token);
    }

    /// <param name="SentAt">Unix milliseconds on the Worker's clock.</param>
    /// <param name="SendMs">How long the queue took to accept the message.</param>
    public record SentQueueMessage(string Id, long SentAt, double SendMs);

    /// <param name="Received">False while the message is on its way; the rest is then empty.</param>
    /// <param name="Attempts">Above 1, <paramref name="ReceivedAt"/> isn't when the message first arrived.</param>
    public record ReceivedQueueMessage(bool Received, long SentAt = 0, long ReceivedAt = 0, int Attempts = 0);
}
