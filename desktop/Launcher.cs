using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("Ember Budget")]
[assembly: AssemblyProduct("Ember Budget")]
[assembly: AssemblyCompany("Ember Budget")]
[assembly: AssemblyVersion("2.3.0.0")]
[assembly: AssemblyFileVersion("2.3.0.0")]
[assembly: AssemblyInformationalVersion("2.3.0")]

internal static class Launcher
{
    private const int Port = 17843;
    private const string Origin = "http://127.0.0.1:17843/";
    private const string Marker = "EmberBudgetDesktop/1";
    private static readonly Dictionary<string, string> Assets = BuildAssetMap();
    private static readonly Dictionary<string, string> Types = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase) {
        { ".woff2", "font/woff2" }, { ".html", "text/html; charset=utf-8" }, { ".mjs", "text/javascript; charset=utf-8" },
        { ".css", "text/css; charset=utf-8" }, { ".json", "application/json; charset=utf-8" },
        { ".webmanifest", "application/manifest+json" }, { ".png", "image/png" }, { ".txt", "text/plain; charset=utf-8" }
    };

    [STAThread]
    private static void Main(string[] args)
    {
        bool created;
        using (Mutex mutex = new Mutex(true, "Local\\EmberBudgetDesktop", out created))
        {
            if (!created) { if (IsOurs()) OpenApp(); return; }
            var listener = new TcpListener(IPAddress.Loopback, Port);
            try {
                listener.Server.ExclusiveAddressUse = true;
                listener.Start(16);
            } catch (SocketException) {
                if (Array.IndexOf(args, "--verify") >= 0) { Environment.ExitCode = 1; return; }
                MessageBox.Show("The local budget address is in use. Quit the other Ember instance and retry.", "Ember Budget");
                return;
            }
            if (Array.IndexOf(args, "--verify") < 0) OpenApp();
            var tray = new NotifyIcon { Icon = System.Drawing.Icon.ExtractAssociatedIcon(Application.ExecutablePath), Text = "Ember Budget", Visible = true };
            var menu = new ContextMenuStrip();
            menu.Items.Add("Open Ember Budget", null, delegate { OpenApp(); });
            menu.Items.Add("Quit Ember Budget", null, delegate { listener.Stop(); tray.Visible = false; Application.ExitThread(); });
            tray.ContextMenuStrip = menu;
            tray.DoubleClick += delegate { OpenApp(); };
            ThreadPool.QueueUserWorkItem(delegate {
                while (true) {
                    TcpClient client;
                    try { client = listener.AcceptTcpClient(); }
                    catch (SocketException) { break; }
                    catch (ObjectDisposedException) { break; }
                    ThreadPool.QueueUserWorkItem(delegate {
                        using (client) {
                            try { Serve(client); }
                            catch (IOException) { }
                            catch (SocketException) { }
                        }
                    });
                }
            });
            Application.Run();
            tray.Dispose();
            listener.Stop();
        }
    }

    private static Dictionary<string, string> BuildAssetMap()
    {
        Dictionary<string, string> map = new Dictionary<string, string>(StringComparer.Ordinal);
        const string prefix = "EmberBudget.assets/";
        foreach (string name in Assembly.GetExecutingAssembly().GetManifestResourceNames())
            if (name.StartsWith(prefix, StringComparison.Ordinal)) map["/" + name.Substring(prefix.Length)] = name;
        map["/"] = map["/index.html"];
        return map;
    }

    private static bool IsOurs()
    {
        try
        {
            HttpWebRequest request = (HttpWebRequest)WebRequest.Create(Origin + "__ember_desktop_health");
            request.Timeout = 900;
            using (HttpWebResponse response = (HttpWebResponse)request.GetResponse()) return response.Headers["X-Ember-Budget"] == Marker;
        }
        catch { return false; }
    }

    private static void OpenApp()
    {
        string[] candidates = {
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Microsoft\\Edge\\Application\\msedge.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "Microsoft\\Edge\\Application\\msedge.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Microsoft\\Edge\\Application\\msedge.exe")
        };
        foreach (string edge in candidates) if (File.Exists(edge))
        {
            Process.Start(new ProcessStartInfo { FileName = edge, Arguments = "--app=" + Origin, UseShellExecute = false });
            return;
        }
        Process.Start(new ProcessStartInfo { FileName = Origin, UseShellExecute = true });
    }

    private static void Serve(TcpClient client)
    {
        client.ReceiveTimeout = 3000;
        client.SendTimeout = 5000;
        using (NetworkStream stream = client.GetStream()) {
            var bytes = new List<byte>();
            int value;
            while (bytes.Count < 16384 && (value = stream.ReadByte()) >= 0) {
                bytes.Add((byte)value);
                int n = bytes.Count;
                if (n >= 4 && bytes[n-4] == 13 && bytes[n-3] == 10 && bytes[n-2] == 13 && bytes[n-1] == 10) break;
            }
            string[] lines = Encoding.ASCII.GetString(bytes.ToArray()).Split(new string[] { "\r\n" }, StringSplitOptions.None);
            string[] request = lines[0].Split(' ');
            if (request.Length != 3 || bytes.Count >= 16384) return;
            string path = request[1].Split('?')[0];
            bool head = request[0] == "HEAD";
            if (!Array.Exists(lines, line => string.Equals(line.Trim(), "Host: 127.0.0.1:17843", StringComparison.OrdinalIgnoreCase))) return;
            string status = "200 OK", type = "text/plain; charset=utf-8";
            byte[] body = new byte[0];
            string resource;
            if (!head && request[0] != "GET") status = "405 Method Not Allowed";
            else if (path == "/__ember_desktop_health") body = Encoding.UTF8.GetBytes(Marker);
            else if (!Assets.TryGetValue(path, out resource)) status = "404 Not Found";
            else {
                using (Stream file = Assembly.GetExecutingAssembly().GetManifestResourceStream(resource))
                using (MemoryStream buffer = new MemoryStream()) {
                    file.CopyTo(buffer);
                    body = buffer.ToArray();
                }
                string ext = Path.GetExtension(path == "/" ? "index.html" : path);
                if (!Types.TryGetValue(ext, out type)) type = "application/octet-stream";
            }
            string header = "HTTP/1.1 " + status + "\r\nContent-Type: " + type + "\r\nContent-Length: " + body.Length
                + "\r\nReferrer-Policy: no-referrer\r\nPermissions-Policy: camera=(), microphone=(), geolocation=()"
                + "\r\nContent-Security-Policy: default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self' https://ember-budget.pages.dev/sync; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
                + "\r\nX-Content-Type-Options: nosniff\r\nCache-Control: no-store\r\nX-Ember-Budget: " + Marker + "\r\nConnection: close\r\n\r\n";
            byte[] headerBytes = Encoding.ASCII.GetBytes(header);
            stream.Write(headerBytes, 0, headerBytes.Length);
            if (!head) stream.Write(body, 0, body.Length);
        }
    }
}
