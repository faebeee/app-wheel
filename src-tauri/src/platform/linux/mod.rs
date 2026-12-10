pub mod catalog;
pub mod compositor;
pub mod keys;
pub mod launcher;
pub mod overlay;

use super::{Permission, PlatformInfo};

pub fn permission() -> Permission {
    match keys::keyboard_access() {
        keys::Access::Ok(n) => Permission {
            granted: true,
            message: format!("Reading {n} keyboard device(s)."),
            can_request: false,
        },
        keys::Access::Denied => Permission {
            granted: false,
            message: "App Wheel reads the keyboard from /dev/input to notice when you hold Alt+Super. \
                      Add yourself to the input group with `sudo usermod -aG input $USER`, then log out and back in."
                .into(),
            can_request: false,
        },
        keys::Access::NoKeyboards => Permission {
            granted: false,
            message: "No keyboard devices were found under /dev/input.".into(),
            can_request: false,
        },
    }
}

pub fn request_permission() {}

pub fn info() -> PlatformInfo {
    let mut notes = Vec::new();
    match compositor::detect() {
        compositor::Compositor::Hyprland => {
            notes.push("To start App Wheel at login, add `exec-once = app-wheel` to hyprland.conf.".into())
        }
        compositor::Compositor::Sway => {
            notes.push("To start App Wheel at login, add `exec app-wheel` to your Sway config.".into());
            notes.push("Sway doesn't report the mouse position, so the wheel opens in the middle of the screen and moves to the pointer when you first move the mouse.".into());
        }
        compositor::Compositor::Other => notes.push(
            "App Wheel is built for Sway and Hyprland; on other desktops switching to running apps may not work.".into(),
        ),
    }
    PlatformInfo { os: "linux", combo: "Alt + Super", notes }
}
