// Guest-only OS input. The window must belong to the exact launched package.
using System;
using System.Diagnostics;
using System.Drawing;
using System.Management;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Automation;
using System.Windows.Forms;

class GuestInput {
    [StructLayout(LayoutKind.Sequential)] struct Rect { public int Left, Top, Right, Bottom; }
    delegate bool WindowEnumerator(IntPtr handle, IntPtr context);
    [DllImport("user32.dll")] static extern bool EnumWindows(WindowEnumerator callback, IntPtr context);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr handle);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern int GetClassName(IntPtr handle, System.Text.StringBuilder text, int capacity);
    [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr handle);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr handle, out Rect rect);
    [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr handle, out Rect rect);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr handle, uint flag);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr handle);
    [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr handle, ref Point pt);
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point pt);
    [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] static extern void mouse_event(uint flags, uint x, uint y, uint data, UIntPtr extra);
    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] static extern IntPtr OpenInputDesktop(uint flags, bool inherit, uint access);
    [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr desktop);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr handle, IntPtr after, int x, int y, int w, int h, uint flags);
    [DllImport("kernel32.dll")] static extern uint WTSGetActiveConsoleSessionId();
    [DllImport("winmm.dll")] static extern uint waveOutGetNumDevs();

    static void Require(bool ok) { if (!ok) throw new InvalidOperationException(); }

    static bool Belongs(IntPtr main, IntPtr handle) {
        return handle != IntPtr.Zero && GetAncestor(handle, 3 /* GA_ROOTOWNER */) == main;
    }

    static void Foreground(IntPtr main) {
        if (GetForegroundWindow() != main) {
            SetForegroundWindow(main);
            Thread.Sleep(100);
        }
        Require(GetForegroundWindow() == main);
    }

    static AutomationElement FindFileDialog(IntPtr main) {
        IntPtr dialog = IntPtr.Zero;
        EnumWindows((handle, context) => {
            if (handle == main || !Belongs(main, handle) || !IsWindowVisible(handle)) return true;
            var name = new System.Text.StringBuilder(32);
            GetClassName(handle, name, name.Capacity);
            if (name.ToString() != "#32770") return true;
            dialog = handle;
            return false;
        }, IntPtr.Zero);
        if (dialog != IntPtr.Zero) return AutomationElement.FromHandle(dialog);
        // Some Chromium-hosted dialogs are accessible under the app provider
        // without appearing as independent desktop-root UI Automation nodes.
        return AutomationElement.FromHandle(main).FindFirst(TreeScope.Descendants,
            new PropertyCondition(AutomationElement.ClassNameProperty, "#32770"));
    }

    // Locate the app-owned standard Win32 Open or Save dialog. No keystrokes
    // are sent to a guessed foreground window, and no file preference is seeded.
    static void FileDialog(IntPtr main, string file) {
        string stage = "findDialog";
        bool ownedDialog = false, fileField = false;
        try {
            for (int i = 0; i < 40; i++) {
                var win = FindFileDialog(main);
                if (win == null) {
                    Thread.Sleep(150);
                    continue;
                }
                ownedDialog = true;
                stage = "findControls";
                var filename = win.FindFirst(TreeScope.Descendants, new OrCondition(
                    new PropertyCondition(AutomationElement.AutomationIdProperty, "1148"),
                    new PropertyCondition(AutomationElement.AutomationIdProperty, "1152"),
                    new PropertyCondition(AutomationElement.AutomationIdProperty, "FileNameControlHost")));
                var ok = win.FindFirst(TreeScope.Descendants,
                    new PropertyCondition(AutomationElement.AutomationIdProperty, "1"));
                var edit = filename == null ? null : filename.FindFirst(TreeScope.Subtree,
                    new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Edit));
                if (edit == null) edit = win.FindFirst(TreeScope.Descendants, new AndCondition(
                    new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Edit),
                    new PropertyCondition(AutomationElement.NameProperty, "File name:")));
                object value;
                var field = edit ?? filename;
                if (field != null && field.TryGetCurrentPattern(ValuePattern.Pattern, out value)) {
                    fileField = true;
                    object invoke;
                    if (ok != null && ok.TryGetCurrentPattern(InvokePattern.Pattern, out invoke)) {
                        stage = "setPath";
                        ((ValuePattern)value).SetValue(file);
                        stage = "confirm";
                        ((InvokePattern)invoke).Invoke();
                        return;
                    }
                }
                Thread.Sleep(150);
            }
            throw new TimeoutException();
        } finally {
            Console.WriteLine("ownedDialog={0} pathField={1} stage={2}", ownedDialog, fileField, stage);
        }
    }

    static void OpenLocalMedia(IntPtr main) {
        var root = AutomationElement.FromHandle(main);
        for (int i = 0; i < 40; i++) {
            foreach (AutomationElement button in root.FindAll(TreeScope.Descendants, Condition.TrueCondition)) {
                string name = button.Current.Name ?? "";
                if (!button.Current.IsEnabled ||
                    !(button.Current.AutomationId == "local-video-input" || name == "Open local media" ||
                      name.StartsWith("Choose File", StringComparison.OrdinalIgnoreCase) ||
                      name.StartsWith("Choose a file", StringComparison.OrdinalIgnoreCase))) continue;
                // The browser file control needs user activation. Prefer an
                // actual click at its verified screen point.
                System.Windows.Point target;
                if (button.TryGetClickablePoint(out target)) {
                    var point = new Point((int)target.X, (int)target.Y);
                    Foreground(main);
                    if (Belongs(main, WindowFromPoint(point)) && SetCursorPos(point.X, point.Y)) {
                        mouse_event(2, 0, 0, 0, UIntPtr.Zero);
                        mouse_event(4, 0, 0, 0, UIntPtr.Zero);
                        return;
                    }
                }
                object action;
                if (button.TryGetCurrentPattern(InvokePattern.Pattern, out action)) {
                    ((InvokePattern)action).Invoke();
                    return;
                }
            }
            Thread.Sleep(150);
        }
        throw new TimeoutException();
    }

    [STAThread]
    static int Main(string[] args) {
        try {
            Require(Environment.GetEnvironmentVariable("RUNNER_ENVIRONMENT") == "github-hosted"
                && Environment.GetEnvironmentVariable("GITHUB_REF") == "refs/heads/integrate/feedback-5-16");
            SetThreadDpiAwarenessContext(new IntPtr(-4));
            var proc = Process.GetProcessById(int.Parse(args[0]));
            Require(String.Equals(proc.MainModule.FileName, Environment.GetEnvironmentVariable("VT_EXE"), StringComparison.OrdinalIgnoreCase));
            var main = proc.MainWindowHandle;
            Require(main != IntPtr.Zero);
            switch (args[1]) {
                case "window":
                    // Restrict diagnostics to classifications. Never print window/UI content.
                    var root = AutomationElement.FromHandle(main);
                    bool workbench = root.Current.Name == "Video Tagger";
                    bool dialog = root.Current.ClassName == "#32770";
                    bool document = root.FindFirst(TreeScope.Descendants, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Document)) != null;
                    var content = root.FindAll(TreeScope.Descendants, Condition.TrueCondition);
                    int controls = 0;
                    bool landing = false, mediaInput = false, networkError = false, youtubeInput = false;
                    foreach (AutomationElement el in content) {
                        var n = el.Current.Name ?? "";
                        var id = el.Current.AutomationId;
                        if (el.Current.ControlType == ControlType.Button) controls++;
                        landing |= n.StartsWith("Open a local video or audio file") || n == "Open local media";
                        mediaInput |= id == "local-video-input" || n.StartsWith("Choose File", StringComparison.OrdinalIgnoreCase);
                        youtubeInput |= id == "desktop-youtube-url" || n == "YouTube link";
                        networkError |= n.Contains("ERR_") || n.Contains("reach this page") || n.Contains("page isn’t working");
                    }
                    int children = 0; bool portArg = false;
                    using (var query = new ManagementObjectSearcher("SELECT CommandLine FROM Win32_Process WHERE Name='msedgewebview2.exe' AND ParentProcessId=" + proc.Id)) {
                        foreach (ManagementObject child in query.Get()) {
                            children++;
                            portArg |= args.Length >= 3 && Convert.ToString(child["CommandLine"]).Contains("--remote-debugging-port=" + args[2]);
                        }
                    }
                    Console.WriteLine("workbenchTitle={0} nativeDialog={1} document={2} elements={3} buttons={4} landing={5} fileInput={6} youtubeInput={7} errorContent={8} directWebViewProcesses={9} debugArgument={10}",
                        workbench, dialog, document, content.Count, controls, landing, mediaInput, youtubeInput, networkError, children, portArg);
                    break;
                case "session":
                    var desktop = OpenInputDesktop(0, false, 1);
                    Console.WriteLine("session={0} consoleSession={1} interactive={2} inputDesktop={3} foreground={4} audioOutputDevices={5} desktop={6}x{7}",
                        proc.SessionId, WTSGetActiveConsoleSessionId(), Environment.UserInteractive,
                        desktop != IntPtr.Zero, GetForegroundWindow() == main, waveOutGetNumDevs(),
                        Screen.PrimaryScreen.Bounds.Width, Screen.PrimaryScreen.Bounds.Height);
                    if (desktop != IntPtr.Zero) CloseDesktop(desktop);
                    break;
                case "file": FileDialog(main, args[2]); break;
                case "open-local": OpenLocalMedia(main); break;
                case "open-youtube":
                    var top = AutomationElement.FromHandle(main);
                    AutomationElement url = null;
                    for (int i = 0; i < 30 && url == null; i++) {
                        url = top.FindFirst(TreeScope.Descendants, new AndCondition(
                            new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Edit),
                            new OrCondition(new PropertyCondition(AutomationElement.AutomationIdProperty, "desktop-youtube-url"),
                                new PropertyCondition(AutomationElement.NameProperty, "YouTube link"))));
                        if (url == null) Thread.Sleep(150);
                    }
                    Require(url != null);
                    Foreground(main);
                    url.SetFocus();
                    Require(GetForegroundWindow() == main && url.Current.HasKeyboardFocus);
                    SendKeys.SendWait("https://www.youtube.com/watch?v=M7lc1UVf-VE");
                    Require(GetForegroundWindow() == main && url.Current.HasKeyboardFocus);
                    SendKeys.SendWait("{ENTER}");
                    break;
                case "youtube-status":
                    var localRoot = AutomationElement.FromHandle(main);
                    var statusNodes = localRoot.FindAll(TreeScope.Descendants, new OrCondition(
                        new PropertyCondition(AutomationElement.AutomationIdProperty, "desktop-youtube-status"),
                        new PropertyCondition(AutomationElement.AutomationIdProperty, "desktop-youtube-open-status")));
                    string message = "";
                    foreach (AutomationElement status in statusNodes) {
                        message += " " + status.Current.Name;
                        foreach (AutomationElement s in status.FindAll(TreeScope.Descendants, Condition.TrueCondition)) message += " " + s.Current.Name;
                    }
                    string reason = "pending";
                    if (message.Contains("identity")) reason = "identity rejected";
                    else if (message.Contains("connection") || message.Contains("did not load") || message.Contains("could not open")) reason = "hosted player or provider unavailable";
                    else if (message.Contains("embedded") || message.Contains("private")) reason = "embedding or viewing restricted";
                    else if (message.Contains("Play or pause")) reason = "workbench requested the inline player";
                    Console.WriteLine(reason);
                    break;
                case "read-media":
                    var appRoot = AutomationElement.FromHandle(main);
                    bool namedSource = appRoot.FindFirst(TreeScope.Descendants,
                        new PropertyCondition(AutomationElement.NameProperty, "fixture.mp4")) != null;
                    var startButton = appRoot.FindFirst(TreeScope.Descendants, new AndCondition(
                        new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Button),
                        new PropertyCondition(AutomationElement.NameProperty, "Mark Start")));
                    Console.WriteLine("source={0} markingEnabled={1}", namedSource,
                        startButton != null && startButton.Current.IsEnabled && !startButton.Current.IsOffscreen);
                    break;
                case "resize":
                    Rect window, client;
                    Require(GetWindowRect(main, out window));
                    Require(GetClientRect(main, out client));
                    double scale = GetDpiForWindow(main) / 96.0;
                    int w = (int)Math.Round(int.Parse(args[2]) * scale) + window.Right - window.Left - client.Right;
                    int h = (int)Math.Round(int.Parse(args[3]) * scale) + window.Bottom - window.Top - client.Bottom;
                    Require(SetWindowPos(main, IntPtr.Zero, 0, 0, w, h, 0x14));
                    break;
                case "click":
                    Foreground(main);
                    var point = new Point(int.Parse(args[2]), int.Parse(args[3]));
                    Require(ClientToScreen(main, ref point) && Belongs(main, WindowFromPoint(point)));
                    Require(SetCursorPos(point.X, point.Y));
                    mouse_event(2, 0, 0, 0, UIntPtr.Zero);
                    mouse_event(4, 0, 0, 0, UIntPtr.Zero);
                    break;
                case "key":
                    // Preserve existing renderer focus. Never pull focus back from another window.
                    Require(GetForegroundWindow() == main);
                    Require(Array.IndexOf(new[] {"i","o","k"," ","{RIGHT}","{TAB}","+{TAB}","{ENTER}"}, args[2]) >= 0);
                    SendKeys.SendWait(args[2]);
                    break;
                case "focus":
                    Require(GetForegroundWindow() == main);
                    var focused = AutomationElement.FocusedElement;
                    Console.WriteLine(focused == null ? "unknown" : focused.Current.ControlType.ProgrammaticName);
                    break;
                default: return 2;
            }
            return 0;
        } catch { return 1; }
    }
}
