//! Focus an app's running window, or start it from its desktop entry.

use super::{catalog, compositor};
use crate::config::AppRef;
use crate::platform::desktop::{clean_exec, matches_window};
use std::os::unix::process::CommandExt;
use std::process::{Command, Stdio};

pub fn launch(app: &AppRef) -> Result<(), String> {
    let linux = app.linux.as_ref().ok_or("this item has no Linux app")?;
    let entry = catalog::find(&linux.desktop_id)
        .ok_or_else(|| format!("{} is not installed", linux.desktop_id))?;

    if let Some(window) = compositor::windows().iter().find(|w| matches_window(&entry, &w.classes)) {
        if compositor::focus(window) {
            return Ok(());
        }
    }

    let mut command = clean_exec(&entry.exec);
    if entry.terminal {
        let term = std::env::var("TERMINAL").unwrap_or_else(|_| "xdg-terminal-exec".into());
        command = format!("{term} -e {command}");
    }

    if compositor::exec(&command) {
        return Ok(());
    }
    // No compositor IPC: start it ourselves, detached from App Wheel.
    Command::new("sh")
        .arg("-c")
        .arg(&command)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .process_group(0)
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("could not run `{command}`: {e}"))
}
