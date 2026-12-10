//! Launch an app, or bring it to the front if it is already running.
//! `open -b` / `open <path>` go through Launch Services, which does exactly that.

use crate::config::AppRef;
use std::process::Command;

pub fn launch(app: &AppRef) -> Result<(), String> {
    let mac = app.macos.as_ref().ok_or("this item has no macOS app")?;

    // Prefer the bundle id so the app is found even if it moved.
    if let Some(id) = &mac.bundle_id {
        if open(&["-b", id]) {
            return Ok(());
        }
    }
    if open(&[&mac.path]) {
        return Ok(());
    }
    Err(format!("could not open {}", mac.path))
}

fn open(args: &[&str]) -> bool {
    Command::new("/usr/bin/open").args(args).status().is_ok_and(|s| s.success())
}
