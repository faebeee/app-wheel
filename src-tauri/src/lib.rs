mod config;
mod hold;
mod platform;

use config::{Activation, AppRef, Config, Hotkey, ItemKind, SETTINGS_ITEM_ID, WheelItem};
use hold::{Action, HoldMachine, Input};
use serde::Serialize;
use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{
        Mutex,
        atomic::{AtomicBool, AtomicU64, Ordering},
        mpsc::{self, RecvTimeoutError, Sender},
    },
    thread,
    time::{Duration, Instant},
};
use tauri::{
    AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
};

const OVERLAY: &str = "overlay";
const SETTINGS: &str = "settings";

/// Messages for the controller thread that owns the hold state machine.
enum Ctl {
    Input(Input),
    /// The wheel was closed by the UI (click on an item, Esc, background click).
    ClosedExternally,
    /// New hold time, hotkey or activation mode from settings.
    Configure(Duration, Hotkey, Activation),
    /// Forget held keys (after recording a hotkey, when input was paused).
    Reset,
}

struct AppState {
    config: Mutex<Config>,
    config_path: PathBuf,
    /// Item under the mouse, reported by the overlay; launched on release.
    hovered: Mutex<Option<String>>,
    ctl: Sender<Ctl>,
    /// Icon data URLs keyed by the serialized AppRef.
    icons: Mutex<HashMap<String, Option<String>>>,
    /// Bumped every time the wheel opens, so a late hide never closes a newer wheel.
    generation: AtomicU64,
    /// The last generation whose window was actually hidden.
    hidden_generation: AtomicU64,
    /// The last generation that started closing, so a wheel closes (and launches) only once.
    closing_generation: AtomicU64,
    /// Whether hiding should give focus back to the app that was in front.
    restore_focus: AtomicBool,
    /// Settings is recording a new hotkey: key input is not acted on meanwhile.
    recording: AtomicBool,
    /// Open apps shown on the wheel's right half, by id, from the last shell context.
    open_apps: Mutex<HashMap<String, platform::OpenApp>>,
}

/// Longest the wheel's exit animation (160 ms) may take before the window is hidden anyway.
const EXIT_ANIMATION_LIMIT: Duration = Duration::from_millis(260);

#[derive(Clone, Serialize)]
struct OpenPayload {
    center: Option<platform::Point>,
    size: Option<platform::Size>,
}

#[derive(Clone, Serialize)]
struct ClosePayload {
    /// The item being opened, so the shell can play its launch animation.
    launched: Option<String>,
}

// ---------------------------------------------------------------------------
// Wheel control
// ---------------------------------------------------------------------------

fn overlay_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window(OVERLAY)
}

fn open_wheel(app: &AppHandle) {
    let state = app.state::<AppState>();
    *state.hovered.lock().unwrap() = None;
    state.generation.fetch_add(1, Ordering::SeqCst);
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        let Some(win) = overlay_window(&handle) else { return };
        let placed = platform::overlay::show(&handle, &win);
        let _ = handle.emit_to(OVERLAY, "wheel:open", OpenPayload { center: placed.center, size: placed.size });
    });
}

/// How long to wait for the overlay to say what was under the pointer when
/// the combo was released, before going by the last hover it reported.
const RELEASE_ANSWER_LIMIT: Duration = Duration::from_millis(250);

/// Start closing the wheel. The overlay plays its exit animation and then
/// calls `overlay_closed`; if it doesn't, the window is hidden after a limit.
/// Returns false (and does nothing) if this wheel is already closing, so a
/// release and a click can never launch twice.
fn close_wheel(app: &AppHandle, restore_focus: bool, launched: Option<String>) -> bool {
    let state = app.state::<AppState>();
    let generation = state.generation.load(Ordering::SeqCst);
    if state.closing_generation.swap(generation, Ordering::SeqCst) == generation {
        return false;
    }
    state.restore_focus.store(restore_focus, Ordering::SeqCst);
    let _ = app.emit_to(OVERLAY, "wheel:close", ClosePayload { launched });
    let handle = app.clone();
    thread::spawn(move || {
        thread::sleep(EXIT_ANIMATION_LIMIT);
        finish_hide(&handle, generation);
    });
    true
}

fn finish_hide(app: &AppHandle, generation: u64) {
    let state = app.state::<AppState>();
    if state.generation.load(Ordering::SeqCst) != generation {
        return; // the wheel was opened again meanwhile
    }
    if state.hidden_generation.swap(generation, Ordering::SeqCst) == generation {
        return; // already hidden
    }
    let restore = state.restore_focus.load(Ordering::SeqCst);
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(win) = overlay_window(&handle) {
            platform::overlay::hide(&win, restore);
        }
    });
}

/// The combo was released while the wheel was open: open the item under the
/// pointer, exactly as a click would, or close the shell if there is none.
/// The overlay knows best what is under the pointer, so it is asked first and
/// answers with `launch` or `dismiss`; if it doesn't answer in time, the last
/// hover it reported decides.
fn release(app: &AppHandle) {
    let generation = app.state::<AppState>().generation.load(Ordering::SeqCst);
    let _ = app.emit_to(OVERLAY, "wheel:release", ());
    let handle = app.clone();
    thread::spawn(move || {
        thread::sleep(RELEASE_ANSWER_LIMIT);
        let state = handle.state::<AppState>();
        if state.generation.load(Ordering::SeqCst) != generation
            || state.closing_generation.load(Ordering::SeqCst) == generation
        {
            return; // answered, or a newer wheel is open
        }
        let hovered = state.hovered.lock().unwrap().take();
        match hovered {
            Some(id) => {
                if close_wheel(&handle, false, Some(id.clone())) {
                    launch_item(&handle, &id);
                }
            }
            None => {
                close_wheel(&handle, true, None);
            }
        }
    });
}

fn launch_item(app: &AppHandle, id: &str) {
    if id.starts_with(platform::OPEN_PREFIX) {
        let target = app.state::<AppState>().open_apps.lock().unwrap().get(id).cloned();
        match target {
            Some(open) => {
                if let Err(e) = platform::shell::focus_open(&open) {
                    log::error!("could not bring {} to the front: {e}", open.name);
                }
            }
            None => log::warn!("open app {id} is no longer known"),
        }
        return;
    }
    if id == SETTINGS_ITEM_ID {
        show_settings(app);
        return;
    }
    let item = {
        let state = app.state::<AppState>();
        let config = state.config.lock().unwrap();
        config.items.iter().find(|i| i.id == id).cloned()
    };
    let Some(item) = item else { return };

    let result = match item.kind {
        ItemKind::Url => {
            let url = item.url.clone().unwrap_or_default();
            tauri_plugin_opener::open_url(url, None::<&str>).map_err(|e| e.to_string())
        }
        ItemKind::App => match &item.app {
            Some(a) => platform::launcher::launch(a),
            None => Err("item has no app".into()),
        },
        ItemKind::Settings => Ok(()),
    };
    if let Err(e) = result {
        log::error!("could not open {}: {e}", item.name);
        let _ = app.emit_to(SETTINGS, "wheel:error", format!("Could not open {}: {e}", item.name));
    }
}

fn spawn_controller(app: AppHandle, rx: mpsc::Receiver<Ctl>, hold: Duration, hotkey: Hotkey, activation: Activation) {
    thread::Builder::new()
        .name("wheel-controller".into())
        .spawn(move || {
            let mut machine = HoldMachine::new(hold, hotkey, activation);
            loop {
                let msg = match machine.deadline() {
                    Some(deadline) => rx.recv_timeout(deadline.saturating_duration_since(Instant::now())),
                    None => rx.recv().map_err(|_| RecvTimeoutError::Disconnected),
                };
                let was_arming = machine.deadline().is_some();
                let action = match msg {
                    Ok(Ctl::Input(input)) => machine.input(input, Instant::now()),
                    Ok(Ctl::ClosedExternally) => {
                        machine.closed_externally();
                        None
                    }
                    Ok(Ctl::Configure(hold, hotkey, activation)) => {
                        machine.configure(hold, hotkey, activation);
                        None
                    }
                    Ok(Ctl::Reset) => {
                        machine.reset();
                        None
                    }
                    Err(RecvTimeoutError::Timeout) => machine.tick(Instant::now()),
                    Err(RecvTimeoutError::Disconnected) => return,
                };
                // The combo just went down: gather the open apps while the user holds it,
                // so the shell opens complete instead of filling in a moment later.
                if !was_arming && machine.deadline().is_some() {
                    prefetch_context(&app);
                }
                match action {
                    Some(Action::Open) => open_wheel(&app),
                    Some(Action::Release) => release(&app),
                    Some(Action::Dismiss) => {
                        close_wheel(&app, true, None);
                    }
                    None => {}
                }
            }
        })
        .expect("spawn controller thread");
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

#[tauri::command]
fn get_config(state: tauri::State<AppState>) -> Config {
    state.config.lock().unwrap().clone()
}

#[tauri::command]
fn save_config(app: AppHandle, state: tauri::State<AppState>, config: Config) -> Result<Config, String> {
    let config = config.sanitized();
    config.save(&state.config_path).map_err(|e| e.to_string())?;
    let _ = state.ctl.send(Ctl::Configure(
        Duration::from_millis(config.hold_ms),
        config.hotkey.clone(),
        config.activation,
    ));
    *state.config.lock().unwrap() = config.clone();
    let _ = app.emit("config:changed", ());
    Ok(config)
}

/// Items that work on this OS, in wheel order, followed by the built-in
/// settings entry.
#[tauri::command]
fn wheel_items(state: tauri::State<AppState>) -> Vec<WheelItem> {
    let config = state.config.lock().unwrap();
    let mut items: Vec<WheelItem> = config.items.iter().filter(|i| i.available_here()).cloned().collect();
    items.push(WheelItem::settings_entry());
    items
}

/// The overlay finished its exit animation.
#[tauri::command]
fn overlay_closed(app: AppHandle, state: tauri::State<AppState>) {
    finish_hide(&app, state.generation.load(Ordering::SeqCst));
}

fn cached_icon(app: &AppHandle, app_ref: &AppRef) -> Option<String> {
    let key = serde_json::to_string(app_ref).ok()?;
    let state = app.state::<AppState>();
    if let Some(hit) = state.icons.lock().unwrap().get(&key) {
        return hit.clone();
    }
    let icon = platform::catalog::icon(app_ref);
    state.icons.lock().unwrap().insert(key, icon.clone());
    icon
}

#[tauri::command]
async fn app_icon(app: AppHandle, app_ref: AppRef) -> Option<String> {
    cached_icon(&app, &app_ref)
}

#[tauri::command]
async fn list_apps() -> Vec<platform::CatalogApp> {
    platform::catalog::list()
}

#[tauri::command]
fn set_hover(state: tauri::State<AppState>, id: Option<String>) {
    *state.hovered.lock().unwrap() = id;
}

/// Clicked an item on the wheel.
#[tauri::command]
async fn launch(app: AppHandle, id: String) {
    let state = app.state::<AppState>();
    let _ = state.ctl.send(Ctl::ClosedExternally);
    *state.hovered.lock().unwrap() = None;
    if close_wheel(&app, false, Some(id.clone())) {
        launch_item(&app, &id);
    }
}

/// Esc or a click outside the items.
#[tauri::command]
fn dismiss(app: AppHandle, state: tauri::State<AppState>) {
    let _ = state.ctl.send(Ctl::ClosedExternally);
    *state.hovered.lock().unwrap() = None;
    close_wheel(&app, true, None);
}

/// "Test" button in settings.
#[tauri::command]
async fn test_item(app: AppHandle, id: String) {
    launch_item(&app, &id);
}

/// A monitor, in physical pixels of the desktop's global space.
#[derive(Clone, Serialize)]
struct DisplayInfo {
    name: String,
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    scale: f64,
    /// The display the shell is open on.
    current: bool,
}

#[derive(Clone, Serialize)]
struct ShellContext {
    displays: Vec<DisplayInfo>,
    windows_scope: &'static str,
    windows: Vec<platform::ShellWindow>,
    running: Vec<String>,
    open_apps: Vec<platform::OpenApp>,
}

/// Displays, open windows, running items and the other open apps, shown in
/// and around the wheel.
#[tauri::command]
async fn shell_context(app: AppHandle) -> ShellContext {
    compute_context(&app)
}

/// Work out the shell context in the background and send it to the overlay.
fn prefetch_context(app: &AppHandle) {
    let handle = app.clone();
    thread::spawn(move || {
        let ctx = compute_context(&handle);
        let _ = handle.emit_to(OVERLAY, "wheel:context", ctx);
    });
}

fn compute_context(app: &AppHandle) -> ShellContext {
    let (items, show_open_apps): (Vec<WheelItem>, bool) = {
        let state = app.state::<AppState>();
        let config = state.config.lock().unwrap();
        (config.items.iter().filter(|i| i.available_here()).cloned().collect(), config.show_open_apps)
    };
    let monitors = app.available_monitors().unwrap_or_default();
    let names = platform::shell::current_output_names();
    let window_monitor = overlay_window(&app).and_then(|w| w.current_monitor().ok().flatten());
    let current = monitors
        .iter()
        .position(|m| m.name().is_some_and(|n| names.iter().any(|c| c == n)))
        .or_else(|| {
            let wm = window_monitor.as_ref()?;
            monitors.iter().position(|m| m.position() == wm.position() && m.size() == wm.size())
        })
        .or_else(|| (monitors.len() == 1).then_some(0));
    let displays = monitors
        .iter()
        .enumerate()
        .map(|(i, m)| DisplayInfo {
            name: m.name().cloned().unwrap_or_else(|| format!("Display {}", i + 1)),
            x: m.position().x,
            y: m.position().y,
            width: m.size().width,
            height: m.size().height,
            scale: m.scale_factor(),
            current: current == Some(i),
        })
        .collect();
    let mut open = platform::shell::open_windows(&items);
    if !show_open_apps {
        open.apps.clear();
    }
    *app.state::<AppState>().open_apps.lock().unwrap() =
        open.apps.iter().map(|a| (a.id.clone(), a.clone())).collect();
    ShellContext {
        displays,
        windows_scope: open.scope,
        windows: open.windows,
        running: open.running,
        open_apps: open.apps,
    }
}

/// Settings starts or stops recording a new hotkey. While recording, pressing
/// keys (even the current hotkey) must not open the shell.
#[tauri::command]
fn set_recording(state: tauri::State<AppState>, on: bool) {
    state.recording.store(on, Ordering::Release);
    if !on {
        let _ = state.ctl.send(Ctl::Reset);
    }
}

#[tauri::command]
fn permission() -> platform::Permission {
    platform::permission()
}

#[tauri::command]
fn request_permission() {
    platform::request_permission();
}

#[tauri::command]
fn platform_info() -> platform::PlatformInfo {
    platform::info()
}

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

fn show_settings(app: &AppHandle) {
    if let Some(win) = app.get_webview_window(SETTINGS) {
        #[cfg(target_os = "macos")]
        let _ = app.show();
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
    }
}

fn build_overlay(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    let builder = WebviewWindowBuilder::new(app, OVERLAY, WebviewUrl::App("overlay.html".into()))
        .title("App Wheel")
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .resizable(false)
        .skip_taskbar(true)
        .always_on_top(true)
        .visible(false)
        .focused(false);
    #[cfg(target_os = "macos")]
    let builder = builder.accept_first_mouse(true);
    let win = builder.build()?;
    platform::overlay::setup(&win)?;
    Ok(win)
}

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let settings = MenuItem::with_id(app, "settings", "Settings…", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit App Wheel", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&settings, &quit])?;
    let mut tray = TrayIconBuilder::with_id("main")
        .tooltip("App Wheel")
        .menu(&menu)
        .show_menu_on_left_click(true)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "settings" => show_settings(app),
            "quit" => app.exit(0),
            _ => {}
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(
            tauri_plugin_log::Builder::new()
                .level(log::LevelFilter::Info)
                .build(),
        )
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .setup(|app| {
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);

            let config_path = app.path().app_config_dir()?.join("config.json");
            let first_run = !config_path.exists();
            let mut config = Config::load(&config_path);
            if config.migrate() || first_run {
                let _ = config.save(&config_path);
            }
            let hold = Duration::from_millis(config.hold_ms);
            let (hotkey, activation) = (config.hotkey.clone(), config.activation);

            let (ctl_tx, ctl_rx) = mpsc::channel();
            app.manage(AppState {
                config: Mutex::new(config),
                config_path,
                hovered: Mutex::new(None),
                ctl: ctl_tx.clone(),
                icons: Mutex::new(HashMap::new()),
                generation: AtomicU64::new(0),
                hidden_generation: AtomicU64::new(0),
                closing_generation: AtomicU64::new(0),
                restore_focus: AtomicBool::new(false),
                recording: AtomicBool::new(false),
                open_apps: Mutex::new(HashMap::new()),
            });

            build_overlay(app.handle())?;
            build_tray(app.handle())?;
            spawn_controller(app.handle().clone(), ctl_rx, hold, hotkey, activation);

            // Key watcher → controller, except while settings records a hotkey.
            let (key_tx, key_rx) = mpsc::channel();
            platform::keys::spawn(key_tx);
            let handle = app.handle().clone();
            thread::spawn(move || {
                for input in key_rx {
                    if handle.state::<AppState>().recording.load(Ordering::Acquire) {
                        continue;
                    }
                    if ctl_tx.send(Ctl::Input(input)).is_err() {
                        break;
                    }
                }
            });

            if first_run || !platform::permission().granted {
                show_settings(app.handle());
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                // Closing a window only hides it; the app lives in the tray.
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_config,
            save_config,
            wheel_items,
            app_icon,
            list_apps,
            set_hover,
            launch,
            dismiss,
            overlay_closed,
            test_item,
            permission,
            request_permission,
            platform_info,
            shell_context,
            set_recording,
        ])
        .run(tauri::generate_context!())
        .expect("error while running App Wheel");
}
