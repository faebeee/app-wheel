//! OS-specific backends. Each backend module exposes the same set of
//! functions; the rest of the app only talks to `platform::*`.
//!
//! - `keys::spawn(tx)`             – watch modifiers/keys system-wide, feed `hold::Input`
//! - `permission()` / `request_permission()` – status of the input-access permission
//! - `overlay::setup(win)`         – one-time window configuration (level, layer shell, …)
//! - `overlay::show(app, win)`     – show on the active screen, return the pointer and screen size
//! - `overlay::hide(win, restore)` – hide, optionally giving focus back to the previous app
//! - `launcher::launch(app)`       – launch or focus an app
//! - `catalog::list()` / `catalog::icon(app)` – installed apps and their icons
//! - `shell::open_windows(items)` – windows on the current monitor (or open apps) and running items
//! - `shell::current_output_names()` – names of the monitor the shell opens on, if the OS can tell
//! - `shell::focus_open(app)`      – bring an open app that isn't on the wheel to the front

use serde::Serialize;

pub(crate) mod desktop;

#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "macos")]
pub use macos::*;

#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "linux")]
pub use linux::*;

/// Centre of the wheel in logical pixels, relative to the overlay window.
#[derive(Debug, Clone, Copy, Serialize)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}

/// Size in logical pixels.
#[derive(Debug, Clone, Copy, Serialize)]
pub struct Size {
    pub width: f64,
    pub height: f64,
}

/// Where the overlay was shown: the pointer position and the window size,
/// when the OS can tell before the window has resized.
#[derive(Debug, Clone, Copy, Default)]
pub struct Placement {
    pub center: Option<Point>,
    pub size: Option<Size>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Permission {
    pub granted: bool,
    /// Short explanation shown in settings when not granted.
    pub message: String,
    /// Whether `request_permission()` can do something useful.
    pub can_request: bool,
}

/// An installed app the user can add to the wheel.
#[derive(Debug, Clone, Serialize)]
pub struct CatalogApp {
    pub name: String,
    /// Path (macOS) or desktop id (Linux), shown as detail text.
    pub detail: String,
    pub app: crate::config::AppRef,
}

#[derive(Debug, Clone, Serialize)]
pub struct PlatformInfo {
    pub os: &'static str,
    /// Human name of the default hotkey, e.g. "⌥ Option + ⌘ Command". The UI
    /// shows the configured one, formatted for this OS.
    pub combo: &'static str,
    /// Extra hints for settings, e.g. compositor autostart lines on Linux.
    pub notes: Vec<String>,
}

/// A window (or, on macOS, an app) listed beside the wheel.
#[derive(Debug, Clone, Serialize)]
pub struct ShellWindow {
    pub app: String,
    /// Empty when the system doesn't share window titles.
    pub title: String,
    /// The wheel item this belongs to, if any.
    pub item_id: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct OpenWindows {
    /// "display": windows on the current monitor; "all": open apps anywhere.
    pub scope: &'static str,
    pub windows: Vec<ShellWindow>,
    /// Ids of wheel items that are running.
    pub running: Vec<String>,
    /// Open apps that aren't on the wheel; the shell puts them on its right half.
    pub apps: Vec<OpenApp>,
}

/// Prefix of the ids of [`OpenApp`]s, so they never clash with wheel items.
pub const OPEN_PREFIX: &str = "open:";

/// An open app that isn't one of the configured wheel items.
#[derive(Debug, Clone, Serialize)]
pub struct OpenApp {
    /// [`OPEN_PREFIX`] + a stable key (bundle id, path or window class).
    pub id: String,
    pub name: String,
    /// Used for the icon, and to bring the app to the front.
    pub app: Option<crate::config::AppRef>,
    /// Compositor window to focus (Linux).
    #[serde(skip)]
    pub window: Option<String>,
}

pub(crate) fn data_url(mime: &str, bytes: &[u8]) -> String {
    use base64::Engine;
    format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes))
}
