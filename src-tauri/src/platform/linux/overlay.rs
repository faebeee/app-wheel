//! Full-screen overlay as a wlr-layer-shell surface (Sway, Hyprland).

use super::compositor;
use crate::platform::Placement;
use gtk::prelude::*;
use gtk_layer_shell::{Edge, KeyboardMode, Layer, LayerShell};
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, WebviewWindow};
use webkit2gtk::{HardwareAccelerationPolicy, SettingsExt, WebViewExt};

static LAYER_SHELL: AtomicBool = AtomicBool::new(false);

pub fn setup(win: &WebviewWindow) -> tauri::Result<()> {
    // WebKitGTK only composites on the GPU "on demand" by default; the shell
    // animates full screen and draws its backdrop with WebGL, so always use it.
    let _ = win.with_webview(|webview| {
        if let Some(settings) = WebViewExt::settings(&webview.inner()) {
            settings.set_hardware_acceleration_policy(HardwareAccelerationPolicy::Always);
            settings.set_enable_webgl(true);
        }
    });
    if !gtk_layer_shell::is_supported() {
        log::warn!("compositor has no layer-shell; falling back to a fullscreen window");
        return Ok(());
    }
    let gtk_win = win.gtk_window()?;
    // Layer shell must be set up before the window is mapped for the first time.
    if gtk_win.is_realized() {
        gtk_win.unrealize();
    }
    gtk_win.init_layer_shell();
    gtk_win.set_namespace("app-wheel");
    gtk_win.set_layer(Layer::Overlay);
    for edge in [Edge::Top, Edge::Bottom, Edge::Left, Edge::Right] {
        gtk_win.set_anchor(edge, true);
    }
    gtk_win.set_exclusive_zone(-1);
    gtk_win.set_keyboard_mode(KeyboardMode::Exclusive);
    LAYER_SHELL.store(true, Ordering::Release);
    Ok(())
}

pub fn show(_app: &AppHandle, win: &WebviewWindow) -> Placement {
    // Without a monitor set, the compositor puts the surface on the focused output.
    let center = compositor::cursor_on_focused_monitor();
    if !LAYER_SHELL.load(Ordering::Acquire) {
        let _ = win.set_fullscreen(true);
    }
    let _ = win.show();
    let _ = win.set_focus();
    // The layer surface takes the output's size once mapped; the UI follows its resize event.
    Placement { center, size: None }
}

pub fn hide(win: &WebviewWindow, _restore_focus: bool) {
    // The compositor gives focus back to the previous window when the layer unmaps.
    let _ = win.hide();
}
