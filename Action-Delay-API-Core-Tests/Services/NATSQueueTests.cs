using Action_Delay_API_Core.Services;
using ZstdSharp;

namespace Action_Delay_API_Core_Tests.Services
{
    public class NATSQueueTests
    {
        [Theory]
        [InlineData(16 * 1024 * 1024, true)]
        [InlineData(16 * 1024 * 1024 + 1, false)]
        public void AnAnswerUnpacksToAtMost16MB(int size, bool allowed)
        {
            using var compressor = new Compressor();
            using var decompressor = new Decompressor();
            var reply = compressor.Wrap(new byte[size]).ToArray();

            if (allowed) Assert.Equal(size, NATSQueue.UnpackReply(decompressor, reply).Length);
            else Assert.Throws<ZstdException>(() => NATSQueue.UnpackReply(decompressor, reply).Length);
        }
    }
}
