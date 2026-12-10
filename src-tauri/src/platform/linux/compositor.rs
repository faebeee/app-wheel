//! Talking to Hyprland (`hyprctl`) and Sway (`swaymsg`): cursor position,
//! listing and focusing windows, and launching apps.

use crate::platform::Point;
use serde_json::Value;
use std::process::{Command, Stdio};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Compositor {
    Hyprland,
    Sway,
    Other,
}

pub fn detect() -> Compositor {
    if std::env::var_os("HYPRLAND_INSTANCE_SIGNATURE").is_some() {
        Compositor::Hyprland
    } else if std::env::var_os("SWAYSOCK").is_some() {
        Compositor::Sway
    } else {
        Compositor::Other
    }
}

#[derive(Debug, Clone)]
pub struct Window {
    /// Hyprland address (`0x…`) or Sway container id.
    pub id: String,
    /// app_id / class / initialClass values reported for the window.
    pub classes: Vec<String>,
}

fn json(cmd: &str, args: &[&str]) -> Option<Value> {
    let out = Command::new(cmd).args(args).stderr(Stdio::null()).output().ok()?;
    if !out.status.success() {
        return None;
    }
    serde_json::from_slice(&out.stdout).ok()
}

fn run(cmd: &str, args: &[&str]) -> bool {
    Command::new(cmd)
        .args(args)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .is_ok_and(|s| s.success())
}

/// The mouse position relative to the focused monitor, in logical pixels.
/// Only Hyprland can tell us this.
pub fn cursor_on_focused_monitor() -> Option<Point> {
    if detect() != Compositor::Hyprland {
        return None;
    }
    let cursor = json("hyprctl", &["-j", "cursorpos"])?;
    let monitors = json("hyprctl", &["-j", "monitors"])?;
    let focused = monitors.as_array()?.iter().find(|m| m["focused"].as_bool() == Some(true))?;
    Some(Point {
        x: cursor["x"].as_f64()? - focused["x"].as_f64()?,
        y: cursor["y"].as_f64()? - focused["y"].as_f64()?,
    })
}

pub fn windows() -> Vec<Window> {
    match detect() {
        Compositor::Hyprland => json("hyprctl", &["-j", "clients"])
            .and_then(|v| v.as_array().cloned())
            .unwrap_or_default()
            .iter()
            .filter_map(|c| {
                Some(Window {
                    id: c["address"].as_str()?.to_string(),
                    classes: ["class", "initialClass"]
                        .iter()
                        .filter_map(|k| c[*k].as_str().map(String::from))
                        .collect(),
                })
            })
            .collect(),
        Compositor::Sway => {
            let mut out = Vec::new();
            if let Some(tree) = json("swaymsg", &["-t", "get_tree", "-r"]) {
                collect_sway(&tree, &mut out);
            }
            out
        }
        Compositor::Other => Vec::new(),
    }
}

fn collect_sway(node: &Value, out: &mut Vec<Window>) {
    let mut classes = Vec::new();
    if let Some(app_id) = node["app_id"].as_str() {
        classes.push(app_id.to_string());
    }
    for key in ["class", "instance"] {
        if let Some(c) = node["window_properties"][key].as_str() {
            classes.push(c.to_string());
        }
    }
    if !classes.is_empty() {
        if let Some(id) = node["id"].as_i64() {
            out.push(Window { id: id.to_string(), classes });
        }
    }
    for key in ["nodes", "floating_nodes"] {
        if let Some(children) = node[key].as_array() {
            for child in children {
                collect_sway(child, out);
            }
        }
    }
}

pub fn focus(window: &Window) -> bool {
    match detect() {
        Compositor::Hyprland => {
            run("hyprctl", &["dispatch", "focuswindow", &format!("address:{}", window.id)])
        }
        Compositor::Sway => run("swaymsg", &[&format!("[con_id={}]", window.id), "focus"]),
        Compositor::Other => false,
    }
}

/// Let the compositor start the command, so it lands on the current workspace
/// and is not a child of App Wheel.
pub fn exec(command: &str) -> bool {
    match detect() {
        Compositor::Hyprland => run("hyprctl", &["dispatch", "exec", command]),
        Compositor::Sway => run("swaymsg", &["exec", command]),
        Compositor::Other => false,
    }
}
