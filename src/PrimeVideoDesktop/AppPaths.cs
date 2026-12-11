using System;
using System.IO;

namespace PrimeVideoDesktop;

internal static class AppPaths
{
    public static string DataDir { get; } = Ensure(Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "PrimeVideoDesktop"));

    public static string SettingsFile { get; } = Path.Combine(DataDir, "settings.json");
    public static string LogFile { get; } = Path.Combine(DataDir, "desktop.log");

    public static string ExecutablePath =>
        Environment.ProcessPath ?? Path.Combine(AppContext.BaseDirectory, "PrimeVideoDesktop.exe");

    public static string ProfileDir(string engineKind) =>
        Path.Combine(DataDir, "profile-" + engineKind.ToLowerInvariant());

    private static string Ensure(string path)
    {
        try
        {
            Directory.CreateDirectory(path);
        }
        catch
        {
            // Dossier illisible : l'application continuera avec les valeurs par défaut.
        }

        return path;
    }
}
