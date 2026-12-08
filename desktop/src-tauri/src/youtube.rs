use serde::{Deserialize, Serialize};
use std::{cell::RefCell, rc::Rc, time::{Duration, Instant}};
use tauri::{AppHandle, WebviewWindow};
use windows::Win32::{
    Foundation::{HWND, POINT, RECT},
    Graphics::Gdi::{ClientToScreen, MONITOR_DEFAULTTONULL, MonitorFromPoint},
    UI::{HiDpi::GetDpiForWindow, WindowsAndMessaging::{GetAncestor, GetClientRect, GetForegroundWindow,
        GA_ROOT, IsIconic, IsWindowVisible, KillTimer, SetTimer, SetWindowPos, WindowFromPoint,
        HWND_TOP, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE}},
};
use webview2_com::{CallDevToolsProtocolMethodCompletedHandler,
    LaunchingExternalUriSchemeEventHandler, NavigationCompletedEventHandler, WebMessageReceivedEventHandler, take_pwstr,
    Microsoft::Web::WebView2::Win32::{ICoreWebView2, ICoreWebView2_8, ICoreWebView2_18, ICoreWebView2Controller4,
        ICoreWebView2Environment7, ICoreWebView2NavigationCompletedEventArgs2, ICoreWebView2Settings4}};
use windows_core::{HSTRING, Interface, PCWSTR, PWSTR, w};
use wry::{NewWindowResponse, PermissionResponse, Rect, WebContext, WebView, WebViewBuilder,
    dpi::{PhysicalPosition, PhysicalSize},
    WebViewBuilderExtWindows, WebViewExtWindows};

// This path is reserved for the dedicated three-file page, not the hosted workbench.
// Deployment is a separate authorization. Do not change this to a URL input or fallback.
const ENDPOINT: &str = "https://herman925.github.io/Video-Tagger/desktop-player/v1/";
const MAX_TIME: f64 = 7.0 * 24.0 * 60.0 * 60.0;
const START_TIMEOUT: Duration = Duration::from_secs(30);
const CLOCK_TIMEOUT: Duration = Duration::from_secs(4);
const MIN_CLOCK_INTERVAL: Duration = Duration::from_millis(70);
const FRAME_LEASE: Duration = Duration::from_millis(400);
const PAUSE_GRACE: Duration = Duration::from_secs(2);

#[derive(Clone, Copy, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Frame {
    left: f64,
    top: f64,
    right: f64,
    bottom: f64,
    scale: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Pixels { left: i32, top: i32, right: i32, bottom: i32 }

#[derive(Clone, Copy, PartialEq, Eq)]
struct Client { width: i32, height: i32, dpi: u32 }

impl Client {
    fn read(root: HWND) -> Option<Self> {
        let mut rect = RECT::default();
        unsafe {
            GetClientRect(root, &mut rect).ok()?;
            Some(Self { width: rect.right, height: rect.bottom, dpi: GetDpiForWindow(root) })
        }
    }
}

struct FrameLease { frame: Frame, client: Client, seen: Instant }

impl FrameLease {
    fn valid_bounds(&self, client: Client, now: Instant) -> Option<Pixels> {
        if self.client != client || now.saturating_duration_since(self.seen) > FRAME_LEASE { return None; }
        self.frame.pixels((client.width, client.height), client.dpi)
    }
}

impl Frame {
    fn pixels(self, client: (i32, i32), dpi: u32) -> Option<Pixels> {
        let Self { left, top, right, bottom, scale } = self;
        if ![left, top, right, bottom, scale].into_iter().all(f64::is_finite) ||
            !(0.2..=16.).contains(&scale) || left < 0. || top < 0. || right - left < 240. || bottom - top < 300. || dpi == 0 {
            return None;
        }
        let (left, top, right, bottom) = ((left * scale).ceil(), (top * scale).ceil(),
            (right * scale).floor(), (bottom * scale).floor());
        let native_scale = f64::from(dpi) / 96.;
        if right > f64::from(client.0) || bottom > f64::from(client.1) ||
            right - left < (240. * native_scale).ceil() || bottom - top < (300. * native_scale).ceil() {
            return None;
        }
        Some(Pixels { left: left as i32, top: top as i32, right: right as i32, bottom: bottom as i32 })
    }
}

impl Pixels {
    fn bounds(self) -> Rect {
        Rect { position: PhysicalPosition::new(self.left, self.top).into(),
            size: PhysicalSize::new(self.right - self.left, self.bottom - self.top).into() }
    }

    fn on_screen(self, root: HWND) -> bool {
        // Root comparison accepts either browser controller but never another app
        // or a native dialog (even one owned by this window).
        for x in [self.left + 1, self.left + (self.right - self.left) / 2, self.right - 2] {
            for y in [self.top + 1, self.top + (self.bottom - self.top) / 2, self.bottom - 2] {
                let mut point = POINT { x, y };
                unsafe {
                    if !ClientToScreen(root, &mut point).as_bool() ||
                        MonitorFromPoint(point, MONITOR_DEFAULTTONULL).is_invalid() ||
                        GetAncestor(WindowFromPoint(point), GA_ROOT) != root { return false; }
                }
            }
        }
        true
    }
}

#[derive(Default, Clone, Serialize)]
pub struct Snapshot {
    seconds: f64,
    duration: f64,
    state: i8,
    seek: Option<u32>,
    visible: bool,
    failure: Option<&'static str>,
}

#[derive(Deserialize)]
#[serde(rename_all = "snake_case", deny_unknown_fields, tag = "type")]
enum Incoming {
    Ready { video: String, session: String, seq: u64 },
    Error { video: String, session: String, seq: u64, code: u16 },
    Clock { video: String, session: String, seq: u64, seconds: f64, duration: f64, state: i8, seek: Option<u32> },
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "snake_case", deny_unknown_fields, tag = "type")]
pub enum Action {
    Locale { locale: super::interface_language::Locale },
    Pause,
    Seek { seconds: f64, id: u32 },
}

struct Relay {
    video: String,
    session: String,
    target: String,
    seq: u64,
    ready: bool,
    opened: Instant,
    last_clock: Option<Instant>,
    expected_seek: Option<(u32, f64, Instant)>,
    last_seek_id: u32,
    last_seek: Option<Instant>,
    snapshot: Snapshot,
}

fn valid_video_id(id: &str) -> bool {
    id.len() == 11 && id.bytes().all(|c| c.is_ascii_alphanumeric() || b"_-".contains(&c))
}

fn error_message(code: u16) -> Option<&'static str> {
    Some(match code {
        2 => "The video link is invalid.",
        5 => "YouTube could not play this video here.",
        100 => "The video is unavailable or private.",
        101 | 150 => "The owner does not allow this video to be embedded.",
        153 => "YouTube did not accept the player identity.",
        1000 => "The player could not load. Check your internet connection.",
        1001 => "The player changed to a different video. The session was stopped.",
        _ => return None,
    })
}

impl Relay {
    fn new(video: String, session: String, locale: super::interface_language::Locale) -> Self {
        let suffix = locale.text("", "&locale=zh-Hant", "&locale=zh-Hans");
        let target = format!("{ENDPOINT}#video={video}&session={session}{suffix}");
        Self { video, session, target, seq: 0, ready: false, opened: Instant::now(), last_clock: None,
            expected_seek: None, last_seek_id: 0, last_seek: None, snapshot: Snapshot { state: -1, ..Default::default() } }
    }

    fn accept(&mut self, sender: &str, current: &str, json: &str, now: Instant) -> bool {
        if sender != self.target || current != self.target || json.len() > 512 || self.snapshot.failure.is_some() {
            return false;
        }
        let Ok(msg) = serde_json::from_str::<Incoming>(json) else { return false; };
        let (video, session, seq) = match &msg {
            Incoming::Ready { video, session, seq } | Incoming::Error { video, session, seq, .. } |
            Incoming::Clock { video, session, seq, .. } => (video, session, *seq),
        };
        if video != &self.video || session != &self.session || seq <= self.seq || seq > u32::MAX as u64 { return false; }
        match msg {
            Incoming::Ready { .. } if !self.ready => self.ready = true,
            Incoming::Error { code, .. } => {
                let Some(error) = error_message(code) else { return false; };
                self.snapshot.failure = Some(error);
            }
            Incoming::Clock { seconds, duration, state, seek, .. } if self.ready => {
                if !(0.0..=MAX_TIME).contains(&duration) || duration == 0.0 || !(0.0..=duration).contains(&seconds) ||
                    !matches!(state, -1 | 0 | 1 | 2 | 3 | 5) { return false; }
                let confirms_seek = self.expected_seek.is_some_and(|(id, target, until)|
                    now <= until && seek == Some(id) && (seconds - target).abs() < 0.5);
                if self.last_clock.is_some_and(|then| now.saturating_duration_since(then) < MIN_CLOCK_INTERVAL) && !confirms_seek {
                    return false;
                }
                self.snapshot.seconds = seconds;
                self.snapshot.duration = duration;
                self.snapshot.state = state;
                if let Some((expected, target, until)) = self.expected_seek {
                    if now > until { self.expected_seek = None; }
                    else if seek == Some(expected) && (seconds - target).abs() < 0.5 {
                        self.snapshot.seek = Some(expected);
                        self.expected_seek = None;
                    }
                }
                self.last_clock = Some(now);
            }
            _ => return false,
        }
        self.seq = seq;
        true
    }
}

struct Player {
    // WebView2 is COM-apartment bound; the relay and window only run on the UI thread.
    view: WebView,
    _profile: WebContext,
    _temp: tempfile::TempDir,
    root: HWND,
    audio: ICoreWebView2_8,
    relay: Rc<RefCell<Relay>>,
    visible: bool,
    bounds: Option<Pixels>,
    lease: Option<FrameLease>,
    pausing: Option<Instant>,
    timer: usize,
}

thread_local! {
    // At most one active child plus its paused predecessor during a source change.
    // Only the newest child may receive a frame lease.
    static PLAYERS: RefCell<Vec<Player>> = const { RefCell::new(Vec::new()) };
    static LAST_FAILURE: RefCell<Option<(String, Snapshot)>> = const { RefCell::new(None) };
}

fn fail(why: impl std::fmt::Display) -> String { format!("Could not open the isolated YouTube player: {why}.") }

impl Drop for Player {
    fn drop(&mut self) {
        unsafe { let _ = KillTimer(None, self.timer); }
    }
}

pub fn shutdown() {
    drop(PLAYERS.with_borrow_mut(std::mem::take));
}

unsafe extern "system" fn frame_tick(_: HWND, _: u32, id: usize, _: u32) {
    // A nested Windows message loop (file picker, resize) must not borrow a
    // player already being updated. The next tick will recheck the gate.
    let closing = PLAYERS.with(|slot| {
        let mut current = slot.try_borrow_mut().ok()?;
        let index = current.iter().position(|p| p.timer == id)?;
        let player = &mut current[index];
        player.sync_visibility();
        if player.relay.borrow().snapshot.failure.is_some() {
            let _ = unsafe { player.audio.SetIsMuted(true) };
            let _ = player.view.set_visible(false);
            // Keep the failure available for the next authorized snapshot.
            let session = player.relay.borrow().session.clone();
            let snapshot = player.relay.borrow().snapshot.clone();
            LAST_FAILURE.with_borrow_mut(|last| *last = Some((session, snapshot)));
            return Some(current.remove(index));
        }
        None
    });
    drop(closing);
}

impl Player {
    fn post(&self, mut msg: serde_json::Value) -> Result<(), String> {
        let relay = self.relay.borrow();
        msg["video"] = serde_json::Value::String(relay.video.clone());
        msg["session"] = serde_json::Value::String(relay.session.clone());
        let text = HSTRING::from(msg.to_string());
        unsafe {
            let core = self.view.controller().CoreWebView2().map_err(fail)?;
            if web_source(&core).map_err(fail)? != relay.target { return Err("The YouTube player is not connected yet.".into()); }
            core.PostWebMessageAsJson(PCWSTR(text.as_ptr())).map_err(fail)
        }
    }

    fn allowed_bounds(&self, now: Instant) -> Option<Pixels> {
        let lease = self.lease.as_ref()?;
        unsafe {
            if GetForegroundWindow() != self.root || IsIconic(self.root).as_bool() || !IsWindowVisible(self.root).as_bool() {
                return None;
            }
            let bounds = lease.valid_bounds(Client::read(self.root)?, now)?;
            bounds.on_screen(self.root).then_some(bounds)
        }
    }

    fn sync_visibility(&mut self) {
        let now = Instant::now();
        let bounds = self.allowed_bounds(now);
        let (ready, failed, clock, state) = {
            let relay = self.relay.borrow();
            (relay.ready, relay.snapshot.failure.is_some(), relay.last_clock, relay.snapshot.state)
        };
        if let Some(since) = self.pausing {
            if clock.is_some_and(|sample| sample >= since) && matches!(state, -1 | 0 | 2 | 5) {
                self.pausing = None;
            } else if now.saturating_duration_since(since) > PAUSE_GRACE {
                // Muted and hidden already. Destroy the remote controller from this
                // timer if the page does not acknowledge stopping.
                self.relay.borrow_mut().snapshot.failure = Some("YouTube did not pause safely. Reopen the recording.");
                return;
            }
        }
        if !ready || failed || bounds.is_none() || self.pausing.is_some() {
            if self.visible {
                let mute = unsafe { self.audio.SetIsMuted(true) };
                let pause = self.post(serde_json::json!({"type":"visibility", "visible":false}));
                let hide = self.view.set_visible(false);
                self.visible = false;
                if matches!(state, 1 | 3) { self.pausing = Some(now); }
                if mute.is_err() || pause.is_err() || hide.is_err() {
                    self.relay.borrow_mut().snapshot.failure = Some("The YouTube player could not be hidden safely.");
                }
            }
            return;
        }
        let bounds = bounds.unwrap();
        let result = (|| {
            if self.bounds != Some(bounds) {
                self.view.set_bounds(bounds.bounds()).map_err(fail)?;
                self.bounds = Some(bounds);
            }
            if !self.visible {
                self.post(serde_json::json!({"type":"visibility", "visible":true}))?;
                self.view.set_visible(true).map_err(fail)?;
                unsafe { self.audio.SetIsMuted(false).map_err(fail)?; }
                // Throttling while hidden cannot make a restored player look stalled.
                self.relay.borrow_mut().last_clock = clock.map(|_| now);
                self.visible = true;
            }
            Ok::<(), String>(())
        })();
        if result.is_err() {
            let _ = unsafe { self.audio.SetIsMuted(true) };
            let _ = self.view.set_visible(false);
            self.visible = false;
            self.relay.borrow_mut().snapshot.failure = Some("The YouTube video frame could not be positioned safely.");
        }
    }
}

fn web_source(core: &ICoreWebView2) -> windows_core::Result<String> {
    let mut source = PWSTR::null();
    unsafe { core.Source(&mut source)?; }
    Ok(take_pwstr(source))
}

fn configure(view: &WebView, relay: Rc<RefCell<Relay>>) -> windows_core::Result<()> {
    unsafe {
        let controller = view.controller();
        controller.cast::<ICoreWebView2Controller4>()?.SetAllowExternalDrop(false)?;
        let core = controller.CoreWebView2()?;
        let opts = core.Settings()?;
        opts.SetAreHostObjectsAllowed(false)?;
        opts.SetIsWebMessageEnabled(true)?;
        let opts4 = opts.cast::<ICoreWebView2Settings4>()?;
        opts4.SetIsPasswordAutosaveEnabled(false)?;
        opts4.SetIsGeneralAutofillEnabled(false)?;
        let mut token = 0;
        core.cast::<ICoreWebView2_18>()?.add_LaunchingExternalUriScheme(
            &LaunchingExternalUriSchemeEventHandler::create(Box::new(|_, args| {
                if let Some(args) = args { args.SetCancel(true)?; }
                Ok(())
            })), &mut token)?;
        let relay_url = relay.borrow().target.clone();
        let load_state = relay.clone();
        core.add_NavigationCompleted(&NavigationCompletedEventHandler::create(Box::new(move |_, args| {
            let Some(args) = args else { return Ok(()); };
            let mut status = 0;
            let mut success = windows_core::BOOL::default();
            args.IsSuccess(&mut success)?;
            args.cast::<ICoreWebView2NavigationCompletedEventArgs2>()?.HttpStatusCode(&mut status)?;
            let issue = if status == 404 {
                Some("The dedicated HTTPS player is not deployed (HTTP 404). YouTube is not available in this build yet.")
            } else if !success.as_bool() || status >= 400 {
                Some("The dedicated HTTPS player could not load. Check your connection and try again.")
            } else { None };
            if let Some(issue) = issue { load_state.borrow_mut().snapshot.failure = Some(issue); }
            Ok(())
        })), &mut token)?;
        let start_state = relay.clone();
        core.add_WebMessageReceived(&WebMessageReceivedEventHandler::create(Box::new(move |sender, args| {
            // Top-level WebMessageReceived only, attached to the one dedicated raw Wry controller.
            // No FrameWebMessageReceived or Tauri IPC registrations exist in this WebView.
            let (Some(sender), Some(args)) = (sender, args) else { return Ok(()); };
            let mut from = PWSTR::null();
            args.Source(&mut from)?;
            let source = take_pwstr(from);
            let current = web_source(&sender)?;
            if source != relay.borrow().target || current != source { return Ok(()); }
            let mut json = PWSTR::null();
            args.WebMessageAsJson(&mut json)?;
            relay.borrow_mut().accept(&source, &current, &take_pwstr(json), Instant::now());
            Ok(())
        })), &mut token)?;
        // Interception fails closed: never navigate until WebView2 confirms it is enabled.
        let target = relay_url;
        let navigation = core.clone();
        core.CallDevToolsProtocolMethod(w!("Page.setInterceptFileChooserDialog"), w!(r#"{"enabled":true,"cancel":true}"#),
            &CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |result, _| {
                let target = HSTRING::from(target.as_str());
                if result.and_then(|()| navigation.Navigate(PCWSTR(target.as_ptr()))).is_err() {
                    start_state.borrow_mut().snapshot.failure = Some("Could not start the isolated player with file access blocked.");
                }
                Ok(())
            })))?;
    }
    Ok(())
}

async fn ui<T: Send + 'static>(app: AppHandle, job: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    let (tx, mut rx) = tauri::async_runtime::channel(1);
    app.run_on_main_thread(move || { let _ = tx.try_send(job()); }).map_err(fail)?;
    rx.recv().await.ok_or_else(|| "The player window closed.".to_owned())?
}

#[tauri::command]
pub async fn youtube_open(window: WebviewWindow, app: AppHandle, video: String, locale: Option<super::interface_language::Locale>, replacing: Option<String>) -> Result<String, String> {
    if window.label() != "main" || !valid_video_id(&video) { return Err("Enter a link to one YouTube video.".into()); }
    ui(app, move || {
        if std::env::var_os("WEBVIEW2_USER_DATA_FOLDER").is_some() {
            return Err("YouTube needs its own browser profile and cannot use a global WebView2 profile override.".into());
        }
        let available = PLAYERS.with_borrow(|players| match players.as_slice() {
            [] => true,
            [active] => replacing.as_deref() == Some(active.relay.borrow().session.as_str()),
            _ => false,
        });
        if !available { return Err("Another YouTube video is opening.".into()); }
        let session = tempfile::Builder::new().prefix("vt-").rand_bytes(27).tempdir().map_err(fail)?;
        let id = session.path().file_name().unwrap().to_string_lossy().into_owned();
        let relay = Rc::new(RefCell::new(Relay::new(video, id.clone(), locale.unwrap_or_default())));
        let root = window.hwnd().map_err(fail)?;
        let mut profile = WebContext::new(Some(session.path().to_owned()));
        let target = relay.borrow().target.clone();
        let view = WebViewBuilder::new_with_web_context(&mut profile)
            .with_additional_browser_args("").with_incognito(true).with_autoplay(false)
            .with_visible(false).with_focused(false)
            .with_bounds(Rect { position: PhysicalPosition::new(0, 0).into(), size: PhysicalSize::new(1, 1).into() })
            .with_navigation_handler(move |uri| uri == target)
            .with_new_window_req_handler(|_, _| NewWindowResponse::Deny)
            .with_download_started_handler(|_, _| false).with_permission_handler(|_| PermissionResponse::Deny)
            .with_default_context_menus(false).with_devtools(false).with_hotkeys_zoom(false)
            .with_background_color((18, 21, 27, 255)).build_as_child(&window).map_err(fail)?;
        let controller = view.controller();
        let selected_profile = unsafe {
            let mut folder = PWSTR::null();
            view.environment().cast::<ICoreWebView2Environment7>().and_then(|env| env.UserDataFolder(&mut folder)).map_err(fail)?;
            std::path::PathBuf::from(take_pwstr(folder))
        };
        if selected_profile.canonicalize().map_err(fail)? != session.path().canonicalize().map_err(fail)? {
            return Err("Windows did not give YouTube a separate browser profile.".into());
        }
        let audio = unsafe { controller.CoreWebView2().and_then(|core| core.cast::<ICoreWebView2_8>()) }.map_err(fail)?;
        unsafe {
            audio.SetIsMuted(true).map_err(fail)?;
            let mut child = HWND::default();
            controller.ParentWindow(&mut child).map_err(fail)?;
            SetWindowPos(child, Some(HWND_TOP), 0, 0, 0, 0, SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE).map_err(fail)?;
        }
        configure(&view, relay.clone()).map_err(fail)?;
        let timer = unsafe { SetTimer(None, 0, 65, Some(frame_tick)) };
        if timer == 0 { return Err("Could not monitor the YouTube video frame safely.".into()); }
        PLAYERS.with_borrow_mut(|players| {
            if let Some(old) = players.last_mut() {
                old.lease = None;
                old.sync_visibility();
            }
            players.push(Player { view, _profile: profile, _temp: session, root, audio,
                relay, visible: false, bounds: None, lease: None, pausing: None, timer });
        });
        Ok(id)
    }).await
}

#[tauri::command]
pub async fn youtube_snapshot(app: AppHandle, session: String, frame: Option<Frame>) -> Result<Snapshot, String> {
    ui(app, move || {
        let mut closing = None;
        let snapshot = PLAYERS.with_borrow_mut(|current| {
            let Some(index) = current.iter().position(|p| p.relay.borrow().session == session) else {
                if let Some((_, snapshot)) = LAST_FAILURE.with_borrow_mut(|last| {
                    if last.as_ref().is_some_and(|(id, _)| id == &session) { last.take() } else { None }
                }) { return snapshot; }
                return Snapshot { state: 2, failure: Some("The YouTube player closed."), ..Default::default() };
            };
            let frame = if index + 1 == current.len() { frame } else { None };
            let player = &mut current[index];
            player.lease = frame.and_then(|frame| Some(FrameLease { frame, client: Client::read(player.root)?, seen: Instant::now() }));
            player.sync_visibility();
            let snapshot = {
                let mut relay = player.relay.borrow_mut();
                relay.snapshot.visible = player.visible;
                if !relay.ready && relay.opened.elapsed() > START_TIMEOUT {
                    relay.snapshot.failure = Some("The dedicated HTTPS player did not load. It may not be deployed yet, or the connection is unavailable.");
                }
                if player.visible && relay.last_clock.is_some_and(|t| t.elapsed() > CLOCK_TIMEOUT) {
                    relay.snapshot.failure = Some("The YouTube playback clock stopped responding.");
                }
                relay.snapshot.clone()
            };
            if snapshot.failure.is_some() { closing = Some(current.remove(index)); }
            snapshot
        });
        drop(closing);
        Ok(snapshot)
    }).await
}

#[tauri::command]
pub async fn youtube_control(app: AppHandle, session: String, action: Action) -> Result<(), String> {
    ui(app, move || PLAYERS.with_borrow_mut(|current| {
        let Some(player) = current.last_mut().filter(|p| p.relay.borrow().session == session) else { return Err("The YouTube player closed.".into()); };
        player.sync_visibility();
        if let Action::Seek { seconds, id } = action {
            let mut relay = player.relay.borrow_mut();
            if !player.visible || !relay.ready || !(0.0..=relay.snapshot.duration).contains(&seconds) ||
                !matches!(relay.snapshot.state, 0 | 1 | 2 | 3) || id <= relay.last_seek_id ||
                relay.last_seek.is_some_and(|last| last.elapsed() < Duration::from_millis(150)) {
                return Err("Play the video first, keep it visible, and wait before seeking again.".into());
            }
            relay.last_seek_id = id;
            relay.last_seek = Some(Instant::now());
            relay.expected_seek = Some((id, seconds, Instant::now() + Duration::from_millis(3500)));
        }
        player.post(serde_json::to_value(action).map_err(fail)?)
    })).await
}

#[tauri::command]
pub async fn youtube_close(app: AppHandle, session: String) -> Result<(), String> {
    ui(app, move || {
        let closing = PLAYERS.with_borrow_mut(|players| {
            let index = players.iter().position(|p| p.relay.borrow().session == session)?;
            Some(players.remove(index))
        });
        drop(closing);
        Ok(())
    }).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn child_bounds_round_inwards_and_expire_on_resize_dpi_or_missing_update() {
        let now = Instant::now();
        let frame = Frame { left: 11.2, top: 17.3, right: 500.8, bottom: 350.9, scale: 1.5 };
        let client = Client { width: 1230, height: 780, dpi: 144 };
        let leased = FrameLease { frame, client, seen: now };
        assert_eq!(leased.valid_bounds(client, now), Some(Pixels { left: 17, top: 26, right: 751, bottom: 526 }));
        assert!(leased.valid_bounds(Client { width: 950, ..client }, now).is_none());
        assert!(leased.valid_bounds(Client { dpi: 120, ..client }, now).is_none());
        assert!(leased.valid_bounds(client, now + FRAME_LEASE + Duration::from_millis(1)).is_none());
        assert!(frame.pixels((650, 780), 144).is_none());
        assert!(Frame { scale: 0.4, ..frame }.pixels((1230, 780), 144).is_none());
        assert!(Frame { left: -0.1, ..frame }.pixels((1230, 780), 144).is_none());
        assert!(Frame { bottom: f64::INFINITY, ..frame }.pixels((1230, 780), 144).is_none());
    }

    #[test]
    fn accepts_only_the_current_top_document_and_session() {
        let mut r = Relay::new("M7lc1UVf-VE".into(), "session-one".into(), Default::default());
        let target = r.target.clone();
        let now = Instant::now();
        let ready = r#"{"type":"ready","video":"M7lc1UVf-VE","session":"session-one","seq":1}"#;
        assert!(!r.accept("https://www.youtube-nocookie.com/embed/M7lc1UVf-VE", &target, ready, now));
        assert!(!r.accept(&target, &format!("{target}-different"), ready, now));
        assert!(!r.accept(&target, &target, &ready.replace("session-one", "stale"), now));
        assert!(!r.accept(&target, &target, &ready.replace("M7lc1UVf-VE", "aqz-KE-bpKQ"), now));
        assert!(r.accept(&target, &target, ready, now));
        assert!(!r.accept(&target, &target, ready, now));
    }

    #[test]
    fn rejects_nonclock_commands_and_only_acknowledges_the_requested_seek() {
        let mut r = Relay::new("M7lc1UVf-VE".into(), "session-one".into(), Default::default());
        let now = Instant::now();
        let target = r.target.clone();
        let clock = |seq, seconds, seek: Option<u32>| serde_json::json!({"type":"clock","seq":seq,"video":"M7lc1UVf-VE",
            "session":"session-one","state":2,"duration":20,"seconds":seconds,"seek":seek}).to_string();
        assert!(!r.accept(&target, &target, &clock(1, 2., None), now));
        assert!(r.accept(&target, &target, r#"{"type":"ready","video":"M7lc1UVf-VE","session":"session-one","seq":1}"#, now));
        assert!(!r.accept(&target, &target, &clock(2, 21., None), now));
        assert!(!r.accept(&target, &target, r#"{"type":"export_csv","video":"M7lc1UVf-VE","session":"session-one","seq":2}"#, now));
        assert!(r.accept(&target, &target, &clock(2, 2., None), now));
        assert!(!r.accept(&target, &target, &clock(3, 3., Some(7)), now));
        r.expected_seek = Some((7, 3., now + Duration::from_secs(1)));
        assert!(!r.accept(&target, &target, &clock(3, 6., Some(7)), now));
        assert!(!r.accept(&target, &target, &clock(3, 3., Some(8)), now));
        assert!(r.accept(&target, &target, &clock(3, 3., Some(7)), now));
        assert_eq!(r.snapshot.seek, Some(7));
        assert_eq!(r.snapshot.seconds, 3.);
    }
}
