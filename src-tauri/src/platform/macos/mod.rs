pub mod catalog;
pub mod keys;
pub mod launcher;
pub mod overlay;
pub mod shell;

use super::{Permission, PlatformInfo};

pub fn permission() -> Permission {
    let granted = keys::has_listen_access();
    Permission {
        granted,
        message: if granted {
            "Input Monitoring is allowed.".into()
        } else {
            "App Wheel needs Input Monitoring to notice your hotkey. Allow it in System Settings › Privacy & Security › Input Monitoring, then restart App Wheel.".into()
        },
        can_request: !granted,
    }
}

pub fn request_permission() {
    if !keys::request_listen_access() {
        // Already denied once: macOS won't prompt again, so open the pane.
        let _ = std::process::Command::new("/usr/bin/open")
            .arg("x-apple.systempreferences:com.apple.preference.security?Privacy_ListenEvent")
            .status();
    }
}

pub fn info() -> PlatformInfo {
    PlatformInfo { os: "macos", combo: "⌥ Option + ⌘ Command", notes: vec![] }
}
