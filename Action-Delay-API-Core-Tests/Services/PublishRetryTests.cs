using Action_Delay_API_Core.Services;
using Microsoft.Extensions.Logging.Abstractions;

namespace Action_Delay_API_Core_Tests.Services;

public class PublishRetryTests
{
    private static readonly Exception Down = new TimeoutException("no answer");

    [Fact]
    public async Task OnlyRowsThatWereNotStored_AreSentAgain()
    {
        var tries = new List<string>();
        await PublishRetry.UntilStored(["a", "b", "c"], rows =>
        {
            tries.Add(string.Concat(rows));
            return Task.FromResult<(List<string>, Exception?)>(tries.Count == 1 ? (["b"], Down) : ([], null));
        }, NullLogger.Instance, TimeSpan.Zero);
        Assert.Equal(["abc", "b"], tries);
    }

    [Fact]
    public async Task GivesUp_AndSaysHowManyRowsAreLost()
    {
        var error = await Assert.ThrowsAsync<InvalidOperationException>(() => PublishRetry.UntilStored(["a", "b"],
            rows => Task.FromResult<(List<string>, Exception?)>((rows, Down)), NullLogger.Instance, TimeSpan.FromMilliseconds(1), TimeSpan.FromMilliseconds(50)));
        Assert.Contains("2 rows", error.Message);
        Assert.Same(Down, error.InnerException);
    }

    [Fact]
    public async Task NoRows_SendsNothing()
    {
        await PublishRetry.UntilStored(new List<string>(), _ => throw new InvalidOperationException("sent"), NullLogger.Instance);
    }
}
