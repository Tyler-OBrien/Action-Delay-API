using System.Net.Sockets;
using System.Text;

namespace Action_Delay_API_Core.Helpers
{
    /// <summary>
    /// Tells systemd or Podman that Core is working. An update that never gets this far goes back to the version before.
    /// </summary>
    public static class Ready
    {
        /// <summary>Without NOTIFY_SOCKET nobody asked, and it does nothing.</summary>
        public static void Tell()
        {
            var path = Environment.GetEnvironmentVariable("NOTIFY_SOCKET");
            if (string.IsNullOrEmpty(path)) return;
            if (path[0] == '@') path = "\0" + path[1..]; // an abstract socket
            using var socket = new Socket(AddressFamily.Unix, SocketType.Dgram, ProtocolType.Unspecified);
            socket.SendTo(Encoding.UTF8.GetBytes("READY=1"), new UnixDomainSocketEndPoint(path));
        }
    }
}
