//! OS-specific backends. Each backend module exposes the same set of
//! functions; the rest of the app only talks to `platform::*`.
//!
//! - `keys::spawn(tx)`             – watch modifiers/keys system-wide, feed `hold::Input`
//! - `permission()` / `request_permission()` – status of the input-access permission
//! - `overlay::setup(win)`         – one-time window configuration (level, layer shell, …)
//! - `overlay::show(app, win)`     – show on the active screen, return the wheel centre
//! - `overlay::hide(win, restore)` – hide, optionally giving focus back to the previous app
//! - `launcher::launch(app)`       – launch or focus an app
//! - `catalog::list()` / `catalog::icon(app)` – installed apps and their icons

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
    /// Human name of the trigger combo, e.g. "⌥ Option + ⌘ Command".
    pub combo: &'static str,
    /// Extra hints for settings, e.g. compositor autostart lines on Linux.
    pub notes: Vec<String>,
}

pub(crate) fn data_url(mime: &str, bytes: &[u8]) -> String {
    use base64::Engine;
    format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes))
}
