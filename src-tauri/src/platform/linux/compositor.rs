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
    pub title: String,
    /// Name of the output (monitor) the window is on, e.g. `DP-1`.
    pub output: Option<String>,
    /// Whether it is on the workspace its output is showing.
    pub visible: bool,
}

/// A monitor as the compositor reports it.
#[derive(Debug, Clone)]
pub struct Output {
    /// Connector name, e.g. `DP-1`.
    pub name: String,
    /// Other names the monitor goes by (model, description), for matching
    /// against what the windowing toolkit calls it.
    pub aliases: Vec<String>,
    pub focused: bool,
    /// Hyprland monitor id; windows refer to their monitor by it.
    id: Option<i64>,
    /// Id (Hyprland) or name (Sway) of the workspace it is showing.
    active_workspace: Option<String>,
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

fn strings(v: &Value, keys: &[&str]) -> Vec<String> {
    keys.iter()
        .filter_map(|k| v[*k].as_str())
        .filter(|s| !s.is_empty())
        .map(String::from)
        .collect()
}

pub fn outputs() -> Vec<Output> {
    let list = match detect() {
        Compositor::Hyprland => json("hyprctl", &["-j", "monitors"]),
        Compositor::Sway => json("swaymsg", &["-t", "get_outputs", "-r"]),
        Compositor::Other => None,
    };
    list.and_then(|v| v.as_array().cloned())
        .unwrap_or_default()
        .iter()
        .filter_map(|m| {
            let name = m["name"].as_str()?.to_string();
            let active_workspace = match m["activeWorkspace"]["id"].as_i64() {
                Some(id) => Some(id.to_string()),
                None => m["current_workspace"].as_str().map(String::from),
            };
            Some(Output {
                name,
                aliases: strings(m, &["model", "description"]),
                focused: m["focused"].as_bool() == Some(true),
                id: m["id"].as_i64(),
                active_workspace,
            })
        })
        .collect()
}

pub fn windows() -> Vec<Window> {
    match detect() {
        Compositor::Hyprland => {
            let outputs = outputs();
            json("hyprctl", &["-j", "clients"])
                .and_then(|v| v.as_array().cloned())
                .unwrap_or_default()
                .iter()
                .filter(|c| c["mapped"].as_bool() != Some(false) && c["hidden"].as_bool() != Some(true))
                .filter_map(|c| {
                    let output = c["monitor"].as_i64().and_then(|id| outputs.iter().find(|o| o.id == Some(id)));
                    let workspace = c["workspace"]["id"].as_i64().map(|id| id.to_string());
                    Some(Window {
                        id: c["address"].as_str()?.to_string(),
                        classes: strings(c, &["class", "initialClass"]),
                        title: c["title"].as_str().unwrap_or_default().to_string(),
                        output: output.map(|o| o.name.clone()),
                        visible: output.is_some_and(|o| o.active_workspace.is_some() && o.active_workspace == workspace),
                    })
                })
                .collect()
        }
        Compositor::Sway => {
            let outputs = outputs();
            let mut out = Vec::new();
            if let Some(tree) = json("swaymsg", &["-t", "get_tree", "-r"]) {
                collect_sway(&tree, &SwayPlace::default(), &outputs, &mut out);
            }
            out
        }
        Compositor::Other => Vec::new(),
    }
}

/// Where in the Sway tree a node sits.
#[derive(Default, Clone)]
struct SwayPlace {
    output: Option<String>,
    workspace: Option<String>,
}

fn collect_sway(node: &Value, place: &SwayPlace, outputs: &[Output], out: &mut Vec<Window>) {
    let mut place = place.clone();
    match node["type"].as_str() {
        Some("output") => place.output = node["name"].as_str().map(String::from),
        Some("workspace") => place.workspace = node["name"].as_str().map(String::from),
        _ => {}
    }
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
            let visible = outputs.iter().any(|o| {
                Some(&o.name) == place.output.as_ref() && o.active_workspace.is_some() && o.active_workspace == place.workspace
            });
            out.push(Window {
                id: id.to_string(),
                classes,
                title: node["name"].as_str().unwrap_or_default().to_string(),
                // `__i3` holds the scratchpad, which isn't a real monitor.
                output: place.output.clone().filter(|o| o != "__i3"),
                visible,
            });
        }
    }
    for key in ["nodes", "floating_nodes"] {
        if let Some(children) = node[key].as_array() {
            for child in children {
                collect_sway(child, &place, outputs, out);
            }
        }
    }
}

pub fn focus(window: &Window) -> bool {
    focus_id(&window.id)
}

/// Focus a window by its Hyprland address or Sway container id.
pub fn focus_id(id: &str) -> bool {
    match detect() {
        Compositor::Hyprland => run("hyprctl", &["dispatch", "focuswindow", &format!("address:{id}")]),
        Compositor::Sway => run("swaymsg", &[&format!("[con_id={id}]"), "focus"]),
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
