using System;
using System.IO;

namespace PrimeVideoDesktop;

internal static class Log
{
    private static readonly object Gate = new();

    public static void Info(string message) => Write("INFO", message, null);

    public static void Warn(string message) => Write("WARN", message, null);

    public static void Error(string message, Exception? exception) => Write("ERROR", message, exception);

    private static void Write(string level, string message, Exception? exception)
    {
        try
        {
            lock (Gate)
            {
                Rotate();
                var line = $"{DateTime.Now:yyyy-MM-dd HH:mm:ss} [{level}] {message}";
                if (exception is not null)
                {
                    line += Environment.NewLine + exception;
                }

                File.AppendAllText(AppPaths.LogFile, line + Environment.NewLine);
            }
        }
        catch
        {
            // Un journal ne doit jamais faire planter l'application.
        }
    }

    private static void Rotate()
    {
        try
        {
            var file = new FileInfo(AppPaths.LogFile);
            if (file.Exists && file.Length > 1_500_000)
            {
                file.Delete();
            }
        }
        catch
        {
        }
    }
}
