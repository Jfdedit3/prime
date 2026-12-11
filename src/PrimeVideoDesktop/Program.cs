using System;
using System.Windows.Forms;

namespace PrimeVideoDesktop;

internal static class Program
{
    [STAThread]
    private static void Main(string[] args)
    {
        Application.SetHighDpiMode(HighDpiMode.PerMonitorV2);
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);

        Application.ThreadException += (_, e) => Log.Error("Erreur de l'interface", e.Exception);
        AppDomain.CurrentDomain.UnhandledException += (_, e) => Log.Error("Erreur non gérée", e.ExceptionObject as Exception);
        AppDomain.CurrentDomain.ProcessExit += (_, _) => Log.Info("Arrêt du processus");

        Log.Info($"Démarrage {AppInfo.Name} {AppInfo.Version} sur {Environment.OSVersion}");

        using var instance = new SingleInstance();
        if (!instance.IsPrimary)
        {
            instance.SignalPrimary();
            return;
        }

        using var host = new MainHost(args);
        instance.Activated += host.FocusApp;
        Application.Run(host);
    }
}

internal static class AppInfo
{
    public const string Name = "Prime Video Desktop";
    public const string Tagline = "Client non officiel pour Windows";
    public const string Url = "https://www.primevideo.com/";

    public static string Version =>
        typeof(AppInfo).Assembly.GetName().Version is { } v ? $"{v.Major}.{v.Minor}.{v.Build}" : "1.0.0";

    public static Icon AppIcon
    {
        get
        {
            try
            {
                using var stream = typeof(AppInfo).Assembly.GetManifestResourceStream("PrimeVideoDesktop.app.ico");
                if (stream is not null)
                {
                    return new Icon(stream, new Size(64, 64));
                }
            }
            catch (Exception ex)
            {
                Log.Warn("Icône intégrée illisible : " + ex.Message);
            }

            return SystemIcons.Application;
        }
    }
}
