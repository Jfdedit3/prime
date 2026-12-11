using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;

namespace PrimeVideoDesktop;

internal sealed class MediaInfo
{
    public bool HasVideo { get; set; }
    public bool Paused { get; set; } = true;
    public double Position { get; set; }
    public double Duration { get; set; }
    public bool Muted { get; set; }
    public bool InPip { get; set; }
    public string Title { get; set; } = string.Empty;

    public bool IsPlaying => HasVideo && !Paused;
}

/// <summary>
/// Petit client du protocole DevTools de Chromium. Il sert uniquement à piloter
/// l'élément vidéo de la page (lecture, son, position) et à lire l'état de lecture.
/// Il ne touche à aucune donnée de compte.
/// </summary>
internal sealed class MediaBridge : IAsyncDisposable
{
    private static readonly HttpClient Http = new() { Timeout = TimeSpan.FromSeconds(3) };
    private static readonly JsonSerializerOptions JsonOptions = new() { PropertyNameCaseInsensitive = true };

    private readonly Uri _targetsUri;
    private readonly SemaphoreSlim _sendGate = new(1, 1);
    private readonly ConcurrentDictionary<int, TaskCompletionSource<JsonDocument>> _pending = new();
    private readonly CancellationTokenSource _cts = new();
    private ClientWebSocket? _socket;
    private Task? _loop;
    private int _nextId;
    private int _consecutiveFailures;
    private bool _disposed;

    public MediaBridge(int debugPort)
    {
        _targetsUri = new Uri($"http://127.0.0.1:{debugPort}/json/list");
    }

    public bool IsConnected { get; private set; }

    public event Action<bool>? ConnectionChanged;

    public void Start()
    {
        _loop ??= Task.Run(ConnectionLoopAsync);
    }

    public async Task<MediaInfo?> GetStateAsync()
    {
        if (!IsConnected)
        {
            return null;
        }

        var value = await EvaluateAsync(JavaScript.ReadState).ConfigureAwait(false);
        if (value is not { ValueKind: JsonValueKind.String })
        {
            return null;
        }

        try
        {
            return JsonSerializer.Deserialize<MediaInfo>(value.Value.GetString() ?? "{}", JsonOptions);
        }
        catch (JsonException ex)
        {
            Log.Warn("État média illisible : " + ex.Message);
            return null;
        }
    }

    public Task<JsonElement?> TogglePlayAsync() => EvaluateAsync(JavaScript.TogglePlay);

    public Task<JsonElement?> SeekAsync(int seconds) => EvaluateAsync(JavaScript.Seek(seconds));

    public Task<JsonElement?> ToggleMuteAsync() => EvaluateAsync(JavaScript.ToggleMute);

    public Task<JsonElement?> TogglePipAsync() => EvaluateAsync(JavaScript.TogglePip);

    public Task<JsonElement?> ToggleFullscreenAsync() => EvaluateAsync(JavaScript.ToggleFullscreen);

    public async Task ReloadAsync()
    {
        try
        {
            using var response = await SendAsync("Page.reload", new { ignoreCache = false }, _cts.Token).ConfigureAwait(false);
        }
        catch (Exception ex)
        {
            Log.Warn("Rechargement via DevTools impossible : " + ex.Message);
            NoteCommandFailure();
        }
    }

    private async Task ConnectionLoopAsync()
    {
        try
        {
            while (!_cts.IsCancellationRequested)
            {
                try
                {
                    await ConnectOnceAsync().ConfigureAwait(false);
                }
                catch (OperationCanceledException)
                {
                    // Annulation volontaire de la socket (reconnexion forcée) : on réessaie.
                    if (_cts.IsCancellationRequested)
                    {
                        break;
                    }
                }
                catch (Exception ex)
                {
                    Log.Warn("Connexion au lecteur interrompue : " + ex.Message);
                }
                finally
                {
                    SetConnected(false);
                }

                if (_cts.IsCancellationRequested)
                {
                    break;
                }

                try
                {
                    await Task.Delay(TimeSpan.FromSeconds(2), _cts.Token).ConfigureAwait(false);
                }
                catch (OperationCanceledException)
                {
                    break;
                }
            }
        }
        finally
        {
            Log.Info("Boucle média arrêtée");
        }
    }

    private async Task ConnectOnceAsync()
    {
        try
        {
            var socketUrl = await FindPageSocketAsync(_cts.Token).ConfigureAwait(false);
            if (socketUrl is null)
            {
                return;
            }

            var socket = new ClientWebSocket();
            _socket = socket;
            try
            {
                await socket.ConnectAsync(new Uri(socketUrl), _cts.Token).ConfigureAwait(false);
                Log.Info("Connecté au lecteur (DevTools)");
                SetConnected(true);
                await ReadLoopAsync(socket, _cts.Token).ConfigureAwait(false);
            }
            finally
            {
                _socket = null;
                socket.Dispose();
            }
        }
        catch (OperationCanceledException)
        {
            throw;
        }
        catch (Exception ex)
        {
            Log.Warn("Connexion au lecteur interrompue : " + ex.Message);
        }
    }

    private async Task<string?> FindPageSocketAsync(CancellationToken token)
    {
        using var response = await Http.GetAsync(_targetsUri, token).ConfigureAwait(false);
        response.EnsureSuccessStatusCode();
        await using var stream = await response.Content.ReadAsStreamAsync(token).ConfigureAwait(false);
        using var document = await JsonDocument.ParseAsync(stream, cancellationToken: token).ConfigureAwait(false);

        if (document.RootElement.ValueKind != JsonValueKind.Array)
        {
            return null;
        }

        foreach (var target in document.RootElement.EnumerateArray())
        {
            if (!target.TryGetProperty("type", out var type) || type.GetString() != "page")
            {
                continue;
            }

            if (!target.TryGetProperty("url", out var urlElement))
            {
                continue;
            }

            var url = urlElement.GetString() ?? string.Empty;
            if (!url.StartsWith("http", StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }

            if (url.Contains("primevideo", StringComparison.OrdinalIgnoreCase) ||
                url.Contains("amazon.", StringComparison.OrdinalIgnoreCase))
            {
                return target.TryGetProperty("webSocketDebuggerUrl", out var ws) ? ws.GetString() : null;
            }
        }

        return null;
    }

    private async Task ReadLoopAsync(ClientWebSocket socket, CancellationToken token)
    {
        var buffer = new byte[64 * 1024];
        using var message = new MemoryStream();

        while (!token.IsCancellationRequested && socket.State == WebSocketState.Open)
        {
            message.SetLength(0);
            WebSocketReceiveResult result;
            do
            {
                result = await socket.ReceiveAsync(buffer, token).ConfigureAwait(false);
                if (result.MessageType == WebSocketMessageType.Close)
                {
                    return;
                }

                message.Write(buffer, 0, result.Count);
            }
            while (!result.EndOfMessage);

            HandleMessage(message.ToArray());
        }
    }

    private void HandleMessage(byte[] payload)
    {
        try
        {
            var document = JsonDocument.Parse(payload);
            if (!document.RootElement.TryGetProperty("id", out var idElement) ||
                !idElement.TryGetInt32(out var id))
            {
                document.Dispose();
                return;
            }

            if (_pending.TryRemove(id, out var pending))
            {
                pending.TrySetResult(document);
            }
            else
            {
                document.Dispose();
            }
        }
        catch (JsonException ex)
        {
            Log.Warn("Message DevTools illisible : " + ex.Message);
        }
    }

    private async Task<JsonDocument> SendAsync(string method, object parameters, CancellationToken token)
    {
        var socket = _socket;
        if (socket is null || socket.State != WebSocketState.Open)
        {
            throw new InvalidOperationException("Le lecteur n'est pas connecté.");
        }

        var id = Interlocked.Increment(ref _nextId);
        var completion = new TaskCompletionSource<JsonDocument>(TaskCreationOptions.RunContinuationsAsynchronously);
        _pending[id] = completion;

        try
        {
            var payload = JsonSerializer.SerializeToUtf8Bytes(new { id, method, @params = parameters });
            await _sendGate.WaitAsync(token).ConfigureAwait(false);
            try
            {
                await socket.SendAsync(payload, WebSocketMessageType.Text, true, token).ConfigureAwait(false);
            }
            finally
            {
                _sendGate.Release();
            }

            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(token);
            timeout.CancelAfter(TimeSpan.FromSeconds(4));
            return await completion.Task.WaitAsync(timeout.Token).ConfigureAwait(false);
        }
        finally
        {
            _pending.TryRemove(id, out _);
        }
    }

    private async Task<JsonElement?> EvaluateAsync(string expression)
    {
        try
        {
            using var response = await SendAsync(
                "Runtime.evaluate",
                new { expression, returnByValue = true, awaitPromise = true, userGesture = true },
                _cts.Token).ConfigureAwait(false);

            if (!response.RootElement.TryGetProperty("result", out var result))
            {
                NoteCommandFailure();
                return null;
            }

            if (result.TryGetProperty("exceptionDetails", out _))
            {
                return null;
            }

            if (result.TryGetProperty("result", out var inner) &&
                inner.TryGetProperty("value", out var value))
            {
                Interlocked.Exchange(ref _consecutiveFailures, 0);
                return value.Clone();
            }
        }
        catch (Exception ex)
        {
            Log.Warn("Commande média refusée : " + ex.Message);
            NoteCommandFailure();
        }

        return null;
    }

    /// <summary>
    /// Les navigateurs ne signalent pas toujours une connexion morte. Après deux
    /// commandes sans réponse, on coupe la socket pour forcer une reconnexion.
    /// </summary>
    private void NoteCommandFailure()
    {
        if (Interlocked.Increment(ref _consecutiveFailures) < 2)
        {
            return;
        }

        Interlocked.Exchange(ref _consecutiveFailures, 0);
        try
        {
            var socket = _socket;
            if (socket is { State: WebSocketState.Open })
            {
                Log.Warn("Le lecteur ne répond plus, reconnexion forcée");
                socket.Abort();
            }
        }
        catch
        {
        }
    }

    private void SetConnected(bool connected)
    {
        if (IsConnected == connected)
        {
            return;
        }

        IsConnected = connected;
        try
        {
            ConnectionChanged?.Invoke(connected);
        }
        catch (Exception ex)
        {
            Log.Error("Notification de connexion en erreur", ex);
        }
    }

    public async ValueTask DisposeAsync()
    {
        if (_disposed)
        {
            return;
        }

        _disposed = true;
        try
        {
            _cts.Cancel();
            var socket = _socket;
            if (socket is { State: WebSocketState.Open })
            {
                using var closeTimeout = new CancellationTokenSource(TimeSpan.FromSeconds(1));
                await socket.CloseOutputAsync(WebSocketCloseStatus.NormalClosure, null, closeTimeout.Token).ConfigureAwait(false);
            }
        }
        catch
        {
        }

        foreach (var pending in _pending.Values)
        {
            pending.TrySetCanceled();
        }

        _pending.Clear();

        try
        {
            if (_loop is not null)
            {
                await _loop.WaitAsync(TimeSpan.FromSeconds(2)).ConfigureAwait(false);
            }
        }
        catch
        {
        }

        _socket?.Dispose();
        _sendGate.Dispose();
        _cts.Dispose();
    }

    private static class JavaScript
    {
        private const string PickVideo =
            "const pick=()=>Array.from(document.querySelectorAll('video'))" +
            ".sort((a,b)=>(b.clientWidth*b.clientHeight)-(a.clientWidth*a.clientHeight))[0]||null;";

        public const string ReadState =
            "(()=>{" + PickVideo +
            "const v=pick();return JSON.stringify({" +
            "hasVideo:!!v,paused:v?v.paused:true," +
            "position:v&&isFinite(v.currentTime)?v.currentTime:0," +
            "duration:v&&isFinite(v.duration)?v.duration:0," +
            "muted:v?v.muted:false," +
            "inPip:!!(v&&document.pictureInPictureElement===v)," +
            "title:document.title||''});})()";

        public const string TogglePlay =
            "(()=>{" + PickVideo +
            "const v=pick();if(!v)return 'none';" +
            "if(v.paused){v.play();return 'play';}v.pause();return 'pause';})()";

        public const string ToggleMute =
            "(()=>{" + PickVideo +
            "const v=pick();if(!v)return 'none';v.muted=!v.muted;return v.muted?'muted':'unmuted';})()";

        public const string TogglePip =
            "(async()=>{" + PickVideo +
            "const v=pick();if(!v)return 'none';" +
            "if(document.pictureInPictureElement){await document.exitPictureInPicture();return 'closed';}" +
            "await v.requestPictureInPicture();return 'opened';})()";

        public const string ToggleFullscreen =
            "(async()=>{if(document.fullscreenElement){await document.exitFullscreen();return 'windowed';}" +
            "await document.documentElement.requestFullscreen();return 'fullscreen';})()";

        public static string Seek(int seconds)
        {
            var value = seconds.ToString(System.Globalization.CultureInfo.InvariantCulture);
            return "(()=>{" + PickVideo +
                   "const v=pick();if(!v)return 'none';" +
                   "const limit=isFinite(v.duration)?v.duration:v.currentTime;" +
                   "v.currentTime=Math.max(0,Math.min(v.currentTime+(" + value + "),limit));" +
                   "return v.currentTime;})()";
        }
    }
}
