using Action_Delay_API_Core.Broker.Azure;
using Action_Delay_API_Core.Models.NATS;
using Action_Delay_API_Core.Models.NATS.Requests;
using Xunit;

namespace Action_Delay_API_Core_Tests.Jobs.Performance;

public class AzureBlobRequestSignerTests
{
    // Expected values computed separately from Azure's description of Shared Key.
    [Fact]
    public void Upload_SignsTheSizeAndEveryAzureHeader()
    {
        var request = Sign(new() { URL = "https://account.blob.core.windows.net/perf/folder/file", Method = MethodType.PUT, RandomBytesBody = 10_000, Headers = new() { ["User-Agent"] = "test", ["x-ms-blob-type"] = "BlockBlob" } });

        Assert.Equal("SharedKey account:Qp3hzuBN6uma1F3eUEgnrhNlyTzrdTNd6a/dWwLuoLw=", request.Headers["Authorization"]);
        Assert.Equal("Fri, 01 Jan 2027 12:00:00 GMT", request.Headers["x-ms-date"]);
    }

    [Fact]
    public void Download_IsAGetWithoutASize() =>
        Assert.Equal("SharedKey account:81ybP8ju5Rxdg0CdUPpT00Jeffh0e6IFb7/5NZF1NeI=", Sign(new() { URL = "https://account.blob.core.windows.net/perf/10kb", Headers = new() }).Headers["Authorization"]);

    private static NATSHttpRequest Sign(NATSHttpRequest request)
    {
        AzureBlobRequestSigner.Sign(request, Convert.ToBase64String("test key"u8), new DateTime(2027, 1, 1, 12, 0, 0, DateTimeKind.Utc));
        return request;
    }
}
