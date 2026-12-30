using System;
using System.Drawing;
using System.IO;
using System.Threading.Tasks;
using System.Windows;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;
using RemmI.Data;

namespace RemmI;

internal static class WebViewHostService
{
    private const string HostName = "app.local";
    private static readonly object EnvLock = new();
    private static Task<CoreWebView2Environment>? _environmentTask;

    public static async Task InitializeAsync(
        IWebView2 browser,
        string windowMode,
        EventHandler<CoreWebView2WebMessageReceivedEventArgs> onMessage)
    {
        var webUiFolder = Path.Combine(AppContext.BaseDirectory, "WebUI");
        var pagePath = Path.Combine(webUiFolder, "index.html");
        if (!File.Exists(pagePath))
            throw new FileNotFoundException($"Web UI tidak ditemukan: {pagePath}", pagePath);

        browser.DefaultBackgroundColor = windowMode is "mascot" or "panel"
            ? Color.FromArgb(0, 0, 0, 0)
            : Color.FromArgb(255, 19, 26, 33);
        await browser.EnsureCoreWebView2Async(await GetEnvironmentAsync());

        var core = browser.CoreWebView2;
        core.SetVirtualHostNameToFolderMapping(HostName, webUiFolder, CoreWebView2HostResourceAccessKind.DenyCors);
        var poseFolder = RemmDataService.PosesFolder;
        Directory.CreateDirectory(poseFolder);
        core.SetVirtualHostNameToFolderMapping("pose.local", poseFolder, CoreWebView2HostResourceAccessKind.DenyCors);
        var audioFolder = RemmDataService.AudioFolder;
        Directory.CreateDirectory(audioFolder);
        core.SetVirtualHostNameToFolderMapping("audio.local", audioFolder, CoreWebView2HostResourceAccessKind.DenyCors);
        core.Settings.AreDevToolsEnabled = false;
        core.Settings.AreDefaultContextMenusEnabled = false;
        core.Settings.IsStatusBarEnabled = false;
        core.Settings.IsZoomControlEnabled = false;
        core.PermissionRequested += (_, args) =>
        {
            if (args.PermissionKind == CoreWebView2PermissionKind.Notifications)
                args.State = CoreWebView2PermissionState.Allow;
        };
        core.WebMessageReceived += onMessage;
        core.NavigationStarting += (_, args) =>
        {
            if (!Uri.TryCreate(args.Uri, UriKind.Absolute, out var uri)
                || !string.Equals(uri.Scheme, Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase)
                || !string.Equals(uri.Host, HostName, StringComparison.OrdinalIgnoreCase))
            {
                args.Cancel = true;
            }
        };
        core.ProcessFailed += (_, args) =>
        {
            if (args.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited)
            {
                Application.Current.Dispatcher.BeginInvoke(() => MessageBox.Show(
                    "Komponen WebView2 berhenti. Tutup lalu buka kembali REMM(!)E.",
                    "REMM(!)E",
                    MessageBoxButton.OK,
                    MessageBoxImage.Error));
            }
        };

        browser.Source = new Uri($"https://{HostName}/index.html?window={Uri.EscapeDataString(windowMode)}");
    }

    public static bool IsTrustedSource(string source)
    {
        return Uri.TryCreate(source, UriKind.Absolute, out var uri)
            && string.Equals(uri.Scheme, Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase)
            && string.Equals(uri.Host, HostName, StringComparison.OrdinalIgnoreCase)
            && uri.AbsolutePath.EndsWith("/index.html", StringComparison.OrdinalIgnoreCase);
    }

    private static Task<CoreWebView2Environment> GetEnvironmentAsync()
    {
        lock (EnvLock)
        {
            if (_environmentTask is null || _environmentTask.IsFaulted || _environmentTask.IsCanceled)
                _environmentTask = CreateEnvironmentAsync();
            return _environmentTask;
        }
    }

    private static Task<CoreWebView2Environment> CreateEnvironmentAsync()
    {
        var userDataFolder = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "REMM-i",
            "WebView2");
        Directory.CreateDirectory(userDataFolder);
        return CoreWebView2Environment.CreateAsync(userDataFolder: userDataFolder);
    }
}
