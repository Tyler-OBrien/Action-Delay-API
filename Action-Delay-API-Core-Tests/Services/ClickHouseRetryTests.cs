using System.Net;
using Action_Delay_API_Core.Services;
using Microsoft.Extensions.Logging.Abstractions;

namespace Action_Delay_API_Core_Tests.Services;

public class ClickHouseRetryTests
{
    private static readonly TimeSpan NoPause = TimeSpan.Zero;

    // What the Core on another host logged when the run was lost.
    private static Exception ResponseEnded() =>
        new HttpRequestException("An error occurred while sending the request.",
            new HttpIOException(HttpRequestError.ResponseEnded, "The response ended prematurely."));

    [Fact]
    public async Task ConnectionFailure_IsTriedAgain()
    {
        var calls = 0;
        await ClickHouseRetry.OnConnectionError(() =>
        {
            calls++;
            return calls == 1 ? Task.FromException(ResponseEnded()) : Task.CompletedTask;
        }, NullLogger.Instance, "job_runs_locations", pause: NoPause);
        Assert.Equal(2, calls);
    }

    [Fact]
    public async Task ConnectionFailure_GivesUpAfterTheAttempts()
    {
        var calls = 0;
        await Assert.ThrowsAsync<HttpRequestException>(() => ClickHouseRetry.OnConnectionError(() =>
        {
            calls++;
            return Task.FromException(ResponseEnded());
        }, NullLogger.Instance, "job_runs", attempts: 3, pause: NoPause));
        Assert.Equal(3, calls);
    }

    [Fact]
    public async Task ErrorAnswerFromClickHouse_IsNotTriedAgain()
    {
        var calls = 0;
        await Assert.ThrowsAsync<InvalidOperationException>(() => ClickHouseRetry.OnConnectionError(() =>
        {
            calls++;
            return Task.FromException(new InvalidOperationException("Code: 60. Table default.nope does not exist"));
        }, NullLogger.Instance, "nope", pause: NoPause));
        Assert.Equal(1, calls);
    }

    [Fact]
    public void IsConnectionError_TellsLostConnectionsFromAnswers()
    {
        Assert.True(ClickHouseRetry.IsConnectionError(ResponseEnded()));
        Assert.True(ClickHouseRetry.IsConnectionError(new HttpRequestException("send failed",
            new IOException("Unable to read data from the transport connection: Connection reset by peer."))));
        Assert.False(ClickHouseRetry.IsConnectionError(new HttpRequestException("Bad Request", null, HttpStatusCode.BadRequest)));
        Assert.False(ClickHouseRetry.IsConnectionError(new OperationCanceledException()));
    }
}
