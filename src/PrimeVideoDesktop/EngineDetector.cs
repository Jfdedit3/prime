using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using Microsoft.Win32;

namespace PrimeVideoDesktop;

internal sealed record EngineInfo(string Kind, string DisplayName, string ExePath, string Version)
{
    public string VersionOrUnknown => string.IsNullOrWhiteSpace(Version) ? "version inconnue" : Version;

    public string Summary => $"{DisplayName} {VersionOrUnknown}";
}

internal static class EngineDetector
{
    public const string EdgeKind = "edge";
    public const string ChromeKind = "chrome";

    public static EngineInfo? FindEdge() => Find(EdgeKind, "Microsoft Edge", "msedge.exe");

    public static EngineInfo? FindChrome() => Find(ChromeKind, "Google Chrome", "chrome.exe");

    public static List<EngineInfo> Available()
    {
        var list = new List<EngineInfo>();
        if (FindEdge() is { } edge)
        {
            list.Add(edge);
        }

        if (FindChrome() is { } chrome)
        {
            list.Add(chrome);
        }

        return list;
    }

    /// <summary>Résout le moteur de lecture. "auto" préfère Edge (DRM largevine officiel Microsoft).</summary>
    public static EngineInfo? Resolve(string preference)
    {
        var edge = FindEdge();
        var chrome = FindChrome();

        return preference switch
        {
            EdgeKind => edge ?? chrome,
            ChromeKind => chrome ?? edge,
            _ => edge ?? chrome,
        };
    }

    private static EngineInfo? Find(string kind, string displayName, string exeName)
    {
        try
        {
            foreach (var candidate in Candidates(kind, exeName))
            {
                if (File.Exists(candidate))
                {
                    return new EngineInfo(kind, displayName, candidate, VersionOf(candidate));
                }
            }

            var registered = FromRegistry(exeName);
            if (!string.IsNullOrWhiteSpace(registered) && File.Exists(registered))
            {
                return new EngineInfo(kind, displayName, registered, VersionOf(registered));
            }
        }
        catch (Exception ex)
        {
            Log.Warn($"Détection de {displayName} impossible : {ex.Message}");
        }

        return null;
    }

    private static IEnumerable<string> Candidates(string kind, string exeName)
    {
        var programFiles = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
        var programFilesX86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
        var localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);

        if (kind == EdgeKind)
        {
            yield return Path.Combine(programFilesX86, "Microsoft", "Edge", "Application", exeName);
            yield return Path.Combine(programFiles, "Microsoft", "Edge", "Application", exeName);
            yield return Path.Combine(localAppData, "Microsoft", "Edge", "Application", exeName);
        }
        else
        {
            yield return Path.Combine(programFiles, "Google", "Chrome", "Application", exeName);
            yield return Path.Combine(programFilesX86, "Google", "Chrome", "Application", exeName);
            yield return Path.Combine(localAppData, "Google", "Chrome", "Application", exeName);
        }
    }

    private static string? FromRegistry(string exeName)
    {
        foreach (var hive in new[] { Registry.LocalMachine, Registry.CurrentUser })
        {
            try
            {
                using var key = hive.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\" + exeName);
                if (key?.GetValue(null) is string path && !string.IsNullOrWhiteSpace(path))
                {
                    return path.Trim('"');
                }
            }
            catch
            {
            }
        }

        return null;
    }

    private static string VersionOf(string path)
    {
        try
        {
            var version = FileVersionInfo.GetVersionInfo(path);
            var text = version.ProductVersion;
            if (string.IsNullOrWhiteSpace(text))
            {
                text = version.FileVersion;
            }

            return (text ?? string.Empty).Split(' ')[0].Trim();
        }
        catch
        {
            return string.Empty;
        }
    }
}
