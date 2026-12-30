using System;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using RemmI.Data;

namespace RemmI;

public partial class App : Application
{
    private const long MaxCrashLogBytes = 1024 * 1024;
    private const string SingleInstanceMutexName = @"Local\REMM-E-Desktop-SingleInstance-Mutex";
    private const string ActivateEventName = @"Local\REMM-E-Desktop-Activate-Event";

    private Mutex? _singleInstanceMutex;
    private bool _ownsMutex;
    private EventWaitHandle? _activateEvent;
    private RegisteredWaitHandle? _activateWaitHandle;
    private MascotWindow? _mascotWindow;
    private int _fatalDialogShown;

    public App()
    {
        DispatcherUnhandledException += (_, e) =>
        {
            WriteCrashLog("WPF dispatcher", e.Exception);
            ShowFatalErrorDialog(e.Exception);
        };
        AppDomain.CurrentDomain.UnhandledException += (_, e) =>
            WriteCrashLog("AppDomain", e.ExceptionObject as Exception ?? new Exception(e.ExceptionObject?.ToString()));
        TaskScheduler.UnobservedTaskException += (_, e) =>
        {
            WriteCrashLog("TaskScheduler", e.Exception);
            e.SetObserved();
        };
    }

    protected override void OnStartup(StartupEventArgs e)
    {
        base.OnStartup(e);

        _singleInstanceMutex = new Mutex(true, SingleInstanceMutexName, out var createdNew);
        if (!createdNew)
        {
            try
            {
                if (EventWaitHandle.TryOpenExisting(ActivateEventName, out var activateEvent))
                {
                    using (activateEvent)
                        activateEvent.Set();
                }
            }
            catch
            {
            }

            _singleInstanceMutex.Dispose();
            _singleInstanceMutex = null;
            Shutdown(0);
            return;
        }

        _ownsMutex = true;
        _activateEvent = new EventWaitHandle(false, EventResetMode.AutoReset, ActivateEventName);
        _activateWaitHandle = ThreadPool.RegisterWaitForSingleObject(
            _activateEvent,
            (_, _) => Dispatcher.BeginInvoke(() => _mascotWindow?.ActivateFromExternalLaunch()),
            null,
            Timeout.Infinite,
            false);

        _mascotWindow = new MascotWindow();
        MainWindow = _mascotWindow;
        _mascotWindow.Show();
    }

    protected override void OnExit(ExitEventArgs e)
    {
        try
        {
            _activateWaitHandle?.Unregister(null);
            _activateWaitHandle = null;
        }
        catch { }

        _activateEvent?.Dispose();
        _activateEvent = null;

        if (_singleInstanceMutex is not null)
        {
            if (_ownsMutex)
            {
                try { _singleInstanceMutex.ReleaseMutex(); }
                catch { }
            }
            _singleInstanceMutex.Dispose();
            _singleInstanceMutex = null;
        }

        base.OnExit(e);
    }

    private void ShowFatalErrorDialog(Exception exception)
    {
        if (Interlocked.Exchange(ref _fatalDialogShown, 1) != 0)
            return;

        try
        {
            var logPath = Path.Combine(RemmDataService.DataFolder, "crash.log");
            MessageBox.Show(
                $"REMM(!)E mengalami error dan harus ditutup.{Environment.NewLine}{Environment.NewLine}{exception.Message}{Environment.NewLine}{Environment.NewLine}Detail tercatat di:{Environment.NewLine}{logPath}",
                "REMM(!)E",
                MessageBoxButton.OK,
                MessageBoxImage.Error);
        }
        catch { }
    }

    private static void WriteCrashLog(string source, Exception exception)
    {
        try
        {
            var folder = RemmDataService.DataFolder;
            Directory.CreateDirectory(folder);
            var logPath = Path.Combine(folder, "crash.log");
            if (File.Exists(logPath) && new FileInfo(logPath).Length > MaxCrashLogBytes)
            {
                var archivePath = Path.Combine(folder, "crash.log.old");
                File.Move(logPath, archivePath, overwrite: true);
            }
            File.AppendAllText(logPath, $"{DateTime.Now:O} {source}: {exception}{Environment.NewLine}");
        }
        catch { }
    }
}
