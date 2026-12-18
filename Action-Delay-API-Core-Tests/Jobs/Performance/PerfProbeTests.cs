using System.Net;
using Action_Delay_API_Core.Jobs.Performance;
using Action_Delay_API_Core.Models.Local;
using Action_Delay_API_Core.Models.NATS.Responses;
using Action_Delay_API_Core.Models.Services;
using FluentResults;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Action_Delay_API_Core_Tests.Jobs.Performance;

public class PerfProbeTests
{
    private static readonly Location Ams = new() { Name = "AMS" };

    [Theory]
    [InlineData(0, 1, false)] // the single-location job that failed used to pass: 0 >= 1 / 2
    [InlineData(1, 1, true)]
    [InlineData(1, 3, false)] // 33% used to pass: 1 >= 3 / 2
    [InlineData(2, 3, true)]
    [InlineData(2, 4, true)]
    [InlineData(2, 5, false)]
    [InlineData(0, 0, false)]
    public void SuccessBarIsHalfWithoutRoundingDown(int successes, int total, bool expected) =>
        Assert.Equal(expected, PerfProbe.MeetsSuccessBar(successes, total));

    private static Task<Result<SerializableHttpResponse>?> Warm(Result<SerializableHttpResponse> warmup) =>
        PerfProbe.Warm(() => Task.FromResult(warmup), NullLogger.Instance, "job", Ams);

    [Fact]
    public async Task AnyAnswerFromTheTargetWarmsTheConnection()
    {
        Assert.Null(await Warm(Result.Ok(new SerializableHttpResponse { WasSuccess = true, StatusCode = HttpStatusCode.OK })));
        Assert.Null(await Warm(Result.Ok(new SerializableHttpResponse { WasSuccess = false, StatusCode = HttpStatusCode.NotFound })));
    }

    [Fact]
    public async Task FailedWarmupBecomesTheLocationsResult()
    {
        var timedOut = Result.Ok(new SerializableHttpResponse
            { StatusCode = HttpStatusCode.GatewayTimeout, FailureKind = ProbeFailureKind.Timeout });
        var connectFailed = Result.Ok(new SerializableHttpResponse
            { ProxyFailure = true, FailureKind = ProbeFailureKind.Connect });
        var noReply = Result.Fail<SerializableHttpResponse>(new QueueError(QueueErrorKind.NoResponders, "offline"));

        Assert.Same(timedOut, await Warm(timedOut));
        Assert.Same(connectFailed, await Warm(connectFailed));
        Assert.Same(noReply, await Warm(noReply));

        var threw = await PerfProbe.Warm(() => throw new InvalidOperationException("boom"), NullLogger.Instance, "job", Ams);
        Assert.True(threw!.IsFailed);
    }

    [Fact]
    public async Task ProbeIsNotSentAfterAFailedWarmup()
    {
        var failure = Result.Fail<SerializableHttpResponse>("warmup failed");
        var probed = false;
        Task<Result<SerializableHttpResponse>> Probe()
        {
            probed = true;
            return Task.FromResult(Result.Ok(new SerializableHttpResponse()));
        }

        var result = await PerfSplay.RunInSlot(DateTime.UtcNow, () => Task.FromResult<Result<SerializableHttpResponse>?>(failure), Probe);
        Assert.Same(failure, result);
        Assert.False(probed);

        result = await PerfSplay.RunInSlot(DateTime.UtcNow, () => Task.FromResult<Result<SerializableHttpResponse>?>(null), Probe);
        Assert.True(result!.IsSuccess);
        Assert.True(probed);
    }

    [Fact]
    public async Task RepeatedRequestsShareAWarmupOnlyOnceItSucceeded()
    {
        var failure = Result.Fail<SerializableHttpResponse>("warmup failed");
        var outcomes = new Queue<Result<SerializableHttpResponse>?>(new[] { failure, null });
        var calls = 0;
        var warm = PerfProbe.WarmOnce(() =>
        {
            calls++;
            return Task.FromResult(outcomes.Dequeue());
        });

        Assert.Same(failure, await warm()); // first request: warmup fails, recorded once
        Assert.Null(await warm());          // second request warms again at its own slot
        Assert.Null(await warm());          // third reuses the warm connection
        Assert.Equal(2, calls);
    }

    [Fact]
    public void WorkerClockIsOnlyUsedInsideTheRun()
    {
        var start = DateTime.UtcNow.AddSeconds(-30);
        var inside = start.AddSeconds(10);

        Assert.Equal(inside, PerfProbe.RunTime(inside, start, NullLogger.Instance, Ams));
        foreach (var skewed in new DateTime?[] { start.AddMinutes(-3), DateTime.UtcNow.AddMinutes(3), null })
        {
            var used = PerfProbe.RunTime(skewed, start, NullLogger.Instance, Ams);
            Assert.InRange(used, start, DateTime.UtcNow);
        }
    }

    [Fact]
    public void WorkerTimeoutIsNotRecordedAsAGatewayTimeoutFromTheTarget()
    {
        var error = PerfProbe.TimeoutError(new SerializableHttpResponse
        {
            StatusCode = HttpStatusCode.GatewayTimeout, FailureKind = ProbeFailureKind.Timeout, Info = "Timeout of 30000 :(",
        }, Ams);

        Assert.Equal("Timeout", error.WorkerStatusCode);
        Assert.Equal("Timeout of 30000 :(", error.SimpleErrorMessage);
        Assert.Equal("AMS", error.LocationName);
    }
}
