//! What the shell shows around the wheel: the open apps and which wheel items
//! are running. macOS only shares window titles and positions with apps that
//! have Screen Recording access, so this lists apps rather than windows.

#![allow(unused_unsafe)]

use super::launcher;
use crate::config::{AppRef, MacApp, WheelItem};
use crate::platform::{OPEN_PREFIX, OpenApp, OpenWindows, ShellWindow};
use objc2_app_kit::{NSApplicationActivationPolicy, NSWorkspace};

/// The current monitor is found from the overlay window itself.
pub fn current_output_names() -> Vec<String> {
    Vec::new()
}

pub fn open_windows(items: &[WheelItem]) -> OpenWindows {
    let mut windows = Vec::new();
    let mut running: Vec<String> = Vec::new();
    let mut open: Vec<OpenApp> = Vec::new();
    let apps = unsafe { NSWorkspace::sharedWorkspace().runningApplications() };
    for app in apps.iter() {
        // Regular apps are the ones in the Dock; skip agents and menu bar extras.
        if unsafe { app.activationPolicy() } != NSApplicationActivationPolicy::Regular {
            continue;
        }
        let name = unsafe { app.localizedName() }.map(|s| s.to_string()).unwrap_or_default();
        let bundle_id = unsafe { app.bundleIdentifier() }.map(|s| s.to_string());
        let path = unsafe { app.bundleURL() }.and_then(|u| u.path()).map(|p| p.to_string());
        let item_id = items
            .iter()
            .find(|item| {
                item.app.as_ref().and_then(|a| a.macos.as_ref()).is_some_and(|m| {
                    (m.bundle_id.is_some() && m.bundle_id == bundle_id) || path.as_deref() == Some(m.path.as_str())
                })
            })
            .map(|item| item.id.clone());
        match &item_id {
            Some(id) => {
                if !running.contains(id) {
                    running.push(id.clone());
                }
            }
            None => {
                if let Some(path) = &path {
                    let id = format!("{OPEN_PREFIX}{}", bundle_id.as_deref().unwrap_or(path));
                    if !open.iter().any(|o| o.id == id) {
                        open.push(OpenApp {
                            id,
                            name: name.clone(),
                            app: Some(AppRef { macos: Some(MacApp { bundle_id: bundle_id.clone(), path: path.clone() }), linux: None }),
                            window: None,
                        });
                    }
                }
            }
        }
        windows.push(ShellWindow { app: name, title: String::new(), item_id });
    }
    OpenWindows { scope: "all", windows, running, apps: open }
}

/// `open -b` brings a running app to the front.
pub fn focus_open(app: &OpenApp) -> Result<(), String> {
    match &app.app {
        Some(a) => launcher::launch(a),
        None => Err(format!("{} can't be brought to the front", app.name)),
    }
}
