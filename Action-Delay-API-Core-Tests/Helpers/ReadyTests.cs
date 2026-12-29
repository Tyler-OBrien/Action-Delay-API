using System.Net.Sockets;
using System.Text;
using Action_Delay_API_Core.Helpers;

namespace Action_Delay_API_Core_Tests.Helpers
{
    public class ReadyTests
    {
        [Fact]
        public void TellsTheSocketFromTheEnvironment()
        {
            var path = $"/tmp/ready-{Guid.NewGuid():N}";
            using var socket = new Socket(AddressFamily.Unix, SocketType.Dgram, ProtocolType.Unspecified) { ReceiveTimeout = 2000 };
            socket.Bind(new UnixDomainSocketEndPoint(path));
            try
            {
                Environment.SetEnvironmentVariable("NOTIFY_SOCKET", path);
                Ready.Tell();
                var buffer = new byte[64];
                Assert.Equal("READY=1", Encoding.UTF8.GetString(buffer, 0, socket.Receive(buffer)));
            }
            finally
            {
                Environment.SetEnvironmentVariable("NOTIFY_SOCKET", null);
                File.Delete(path);
            }
            Ready.Tell(); // nobody asked
        }
    }
}
