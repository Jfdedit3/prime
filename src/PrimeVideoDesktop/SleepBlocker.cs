using System;
using System.Threading;

namespace PrimeVideoDesktop;

/// <summary>Empêche la mise en veille de l'écran pendant la lecture.</summary>
internal sealed class SleepBlocker : IDisposable
{
    private readonly object _gate = new();
    private readonly AutoResetEvent _wake = new(false);
    private Thread? _thread;
    private volatile bool _active;
    private volatile bool _stopped;

    public void SetActive(bool active)
    {
        _active = active;
        if (active)
        {
            EnsureThread();
        }

        _wake.Set();
    }

    private void EnsureThread()
    {
        lock (_gate)
        {
            if (_thread is not null)
            {
                return;
            }

            _stopped = false;
            _thread = new Thread(Loop)
            {
                IsBackground = true,
                Name = "SleepBlocker",
            };
            _thread.Start();
        }
    }

    private void Loop()
    {
        while (!_stopped)
        {
            try
            {
                if (_active)
                {
                    NativeMethods.SetThreadExecutionState(
                        NativeMethods.EsContinuous | NativeMethods.EsSystemRequired | NativeMethods.EsDisplayRequired);
                }
                else
                {
                    NativeMethods.SetThreadExecutionState(NativeMethods.EsContinuous);
                }
            }
            catch
            {
            }

            _wake.WaitOne(TimeSpan.FromSeconds(20));
        }

        try
        {
            NativeMethods.SetThreadExecutionState(NativeMethods.EsContinuous);
        }
        catch
        {
        }
    }

    public void Dispose()
    {
        _stopped = true;
        _active = false;
        _wake.Set();
        try
        {
            _thread?.Join(1000);
        }
        catch
        {
        }

        _wake.Dispose();
    }
}
