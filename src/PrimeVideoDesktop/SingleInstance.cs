using System;
using System.Threading;

namespace PrimeVideoDesktop;

/// <summary>Garantit une seule instance et permet de réactiver la fenêtre existante.</summary>
internal sealed class SingleInstance : IDisposable
{
    private const string MutexName = @"Local\PrimeVideoDesktop.Instance.Mutex";
    private const string EventName = @"Local\PrimeVideoDesktop.Instance.Activate";

    private readonly Mutex _mutex;
    private readonly EventWaitHandle _event;
    private RegisteredWaitHandle? _registration;

    public bool IsPrimary { get; }

    public event Action? Activated;

    public SingleInstance()
    {
        _mutex = new Mutex(initiallyOwned: true, MutexName, out var createdNew);
        IsPrimary = createdNew;
        _event = new EventWaitHandle(false, EventResetMode.AutoReset, EventName);
        _event.Reset();

        if (IsPrimary)
        {
            _registration = ThreadPool.RegisterWaitForSingleObject(
                _event,
                (_, _) => Activated?.Invoke(),
                state: null,
                Timeout.Infinite,
                executeOnlyOnce: false);
        }
    }

    public void SignalPrimary()
    {
        try
        {
            _event.Set();
            Thread.Sleep(150);
        }
        catch (Exception ex)
        {
            Log.Warn("Activation de l'instance existante impossible : " + ex.Message);
        }
    }

    public void Dispose()
    {
        try
        {
            _registration?.Unregister(null);
        }
        catch
        {
        }

        _event.Dispose();
        if (IsPrimary)
        {
            try
            {
                _mutex.ReleaseMutex();
            }
            catch
            {
            }
        }

        _mutex.Dispose();
    }
}
