using System;
using System.Net;
using System.Net.Sockets;

namespace PrimeVideoDesktop;

internal static class PortFinder
{
    /// <summary>Demande au système un port TCP local libre (pour le protocole DevTools).</summary>
    public static int GetFreePort()
    {
        var listener = new TcpListener(IPAddress.Loopback, 0);
        try
        {
            listener.Start();
            return ((IPEndPoint)listener.LocalEndpoint).Port;
        }
        finally
        {
            listener.Stop();
        }
    }
}
