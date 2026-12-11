using System;
using System.IO;
using System.Text.Json;

namespace PrimeVideoDesktop;

internal sealed class Settings
{
    public string Engine { get; set; } = "auto";
    public bool AlwaysOnTop { get; set; }
    public bool KeepScreenAwake { get; set; } = true;
    public bool OpenPlayerOnStart { get; set; } = true;
    public bool StartWithWindows { get; set; }
    public bool FirstRun { get; set; } = true;

    public int WindowWidth { get; set; }
    public int WindowHeight { get; set; }
    public int WindowLeft { get; set; } = int.MinValue;
    public int WindowTop { get; set; } = int.MinValue;
    public bool WindowMaximized { get; set; } = true;

    public static Settings Load()
    {
        try
        {
            if (File.Exists(AppPaths.SettingsFile))
            {
                var json = File.ReadAllText(AppPaths.SettingsFile);
                var settings = JsonSerializer.Deserialize<Settings>(json);
                if (settings is not null)
                {
                    return settings;
                }
            }
        }
        catch (Exception ex)
        {
            Log.Warn("Lecture des réglages impossible : " + ex.Message);
        }

        return new Settings();
    }

    public void Save()
    {
        try
        {
            var json = JsonSerializer.Serialize(this, new JsonSerializerOptions { WriteIndented = true });
            var temp = AppPaths.SettingsFile + ".tmp";
            File.WriteAllText(temp, json);
            File.Move(temp, AppPaths.SettingsFile, true);
        }
        catch (Exception ex)
        {
            Log.Error("Écriture des réglages impossible", ex);
        }
    }

    public Settings Clone()
    {
        return new Settings
        {
            Engine = Engine,
            AlwaysOnTop = AlwaysOnTop,
            KeepScreenAwake = KeepScreenAwake,
            OpenPlayerOnStart = OpenPlayerOnStart,
            StartWithWindows = StartWithWindows,
            FirstRun = FirstRun,
            WindowWidth = WindowWidth,
            WindowHeight = WindowHeight,
            WindowLeft = WindowLeft,
            WindowTop = WindowTop,
            WindowMaximized = WindowMaximized,
        };
    }
}
