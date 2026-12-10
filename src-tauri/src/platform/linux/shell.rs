//! What the shell shows around the wheel: windows on the current monitor and
//! which wheel items are running, from the compositor.

use super::{catalog, compositor, launcher};
use crate::config::{AppRef, LinuxApp, WheelItem};
use crate::platform::desktop::{DesktopEntry, matches_window};
use crate::platform::{OPEN_PREFIX, OpenApp, OpenWindows, ShellWindow};

/// Names of the monitor the shell opens on (the focused one).
pub fn current_output_names() -> Vec<String> {
    compositor::outputs()
        .into_iter()
        .find(|o| o.focused)
        .map(|o| std::iter::once(o.name).chain(o.aliases).collect())
        .unwrap_or_default()
}

pub fn open_windows(items: &[WheelItem]) -> OpenWindows {
    let installed = catalog::all();
    let entries: Vec<(&str, DesktopEntry)> = items
        .iter()
        .filter_map(|item| {
            let id = &item.app.as_ref()?.linux.as_ref()?.desktop_id;
            Some((item.id.as_str(), installed.iter().find(|e| &e.id == id)?.clone()))
        })
        .collect();
    let focused = compositor::outputs().into_iter().find(|o| o.focused).map(|o| o.name);

    let mut running: Vec<String> = Vec::new();
    let mut windows = Vec::new();
    let mut open: Vec<OpenApp> = Vec::new();
    for w in compositor::windows() {
        let entry = entries.iter().find(|(_, e)| matches_window(e, &w.classes));
        match entry {
            Some((id, _)) => {
                if !running.iter().any(|r| r == id) {
                    running.push(id.to_string());
                }
            }
            None => {
                if let Some(class) = w.classes.iter().find(|c| !c.is_empty()) {
                    let id = format!("{OPEN_PREFIX}{}", class.to_lowercase());
                    let on_screen = w.visible && focused.is_some() && w.output == focused;
                    match open.iter_mut().find(|o| o.id == id) {
                        // Prefer a window on the current display when there are several.
                        Some(existing) if on_screen => existing.window = Some(w.id.clone()),
                        Some(_) => {}
                        None => {
                            let desktop = installed.iter().find(|e| !e.hidden && matches_window(e, &w.classes));
                            open.push(OpenApp {
                                id,
                                name: desktop.map(|e| e.name.clone()).unwrap_or_else(|| class.clone()),
                                app: desktop.map(|e| AppRef { macos: None, linux: Some(LinuxApp { desktop_id: e.id.clone() }) }),
                                window: Some(w.id.clone()),
                            });
                        }
                    }
                }
            }
        }
        if w.visible && focused.is_some() && w.output == focused {
            windows.push(ShellWindow {
                app: entry
                    .map(|(_, e)| e.name.clone())
                    .or_else(|| w.classes.first().cloned())
                    .unwrap_or_default(),
                title: w.title,
                item_id: entry.map(|(id, _)| id.to_string()),
            });
        }
    }
    OpenWindows { scope: "display", windows, running, apps: open }
}

/// Focus the app's window, or start it again if the window has gone.
pub fn focus_open(app: &OpenApp) -> Result<(), String> {
    if let Some(window) = &app.window {
        if compositor::focus_id(window) {
            return Ok(());
        }
    }
    match &app.app {
        Some(a) => launcher::launch(a),
        None => Err(format!("{} is no longer open", app.name)),
    }
}
