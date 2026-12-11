//! Wheel items and settings, stored as JSON in the app config directory.

use serde::{Deserialize, Serialize};
use std::{fs, io, path::Path};

pub const MAX_ITEMS: usize = 12;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Config {
    #[serde(default)]
    pub items: Vec<WheelItem>,
    #[serde(default = "default_hold_ms")]
    pub hold_ms: u64,
    /// Wheel theme id, e.g. "orbital". Unknown ids fall back in the UI.
    #[serde(default = "default_theme")]
    pub theme: String,
    /// How much the shell dims the screen behind it, 0–100 %. None: the theme's own level.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub background_opacity: Option<u8>,
    /// The keys that open the shell.
    #[serde(default)]
    pub hotkey: Hotkey,
    /// Hold the hotkey (release opens the hovered item) or press it to toggle.
    #[serde(default)]
    pub activation: Activation,
    /// Show other open apps on the right half of the wheel. Off: only the
    /// configured apps, around the whole wheel.
    #[serde(default = "default_true")]
    pub show_open_apps: bool,
    /// Full-screen wheel, or a half circle rising from the bottom of the screen.
    #[serde(default)]
    pub wheel_shape: WheelShape,
    /// Format version, for one-time upgrades of older files (missing = 0).
    #[serde(default)]
    pub version: u32,
}

/// The hotkey: modifiers (left and right alike) plus, optionally, one key.
/// `meta` is ⌘ Command on macOS and Super on Linux; `alt` is ⌥ Option / Alt.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Hotkey {
    #[serde(default)]
    pub ctrl: bool,
    #[serde(default)]
    pub alt: bool,
    #[serde(default)]
    pub shift: bool,
    #[serde(default)]
    pub meta: bool,
    /// A key name from [`KEY_NAMES`]; none for a modifier-only hotkey.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub key: Option<String>,
}

impl Default for Hotkey {
    /// ⌥ Option + ⌘ Command on macOS, Alt + Super on Linux.
    fn default() -> Self {
        Hotkey { ctrl: false, alt: true, shift: false, meta: true, key: None }
    }
}

impl Hotkey {
    pub fn mods(&self) -> crate::hold::Mods {
        crate::hold::Mods { ctrl: self.ctrl, alt: self.alt, shift: self.shift, meta: self.meta }
    }

    fn modifier_count(&self) -> usize {
        [self.ctrl, self.alt, self.shift, self.meta].iter().filter(|m| **m).count()
    }

    /// Usable as a global hotkey: at least one modifier (function keys may
    /// stand alone), a known key, and never Escape (it closes the shell).
    pub fn is_valid(&self) -> bool {
        match &self.key {
            None => self.modifier_count() >= 1,
            Some(k) if k == crate::hold::ESCAPE => false,
            Some(k) if !KEY_NAMES.contains(&k.as_str()) => false,
            Some(k) => self.modifier_count() >= 1 || (k.starts_with('F') && k.len() > 1),
        }
    }
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Activation {
    /// Hold the hotkey to show the shell; letting go opens what the pointer is on.
    #[default]
    Hold,
    /// Press the hotkey to open the shell; click an item, or press the hotkey
    /// again or Esc to close it.
    Toggle,
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum WheelShape {
    /// Items all around the ring: configured apps left, open apps right.
    #[default]
    Wheel,
    /// A half circle rising from the bottom edge, settings at its top; the
    /// desktop above stays in view.
    Arc,
}

/// Names of the keys a hotkey can use. Key watchers report keys by these
/// names (physical positions on a US layout), so a config works on both OSes.
pub const KEY_NAMES: &[&str] = &[
    "A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L", "M", "N", "O", "P", "Q", "R", "S", "T", "U", "V",
    "W", "X", "Y", "Z", "0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "Space", "Tab", "Return", "Escape",
    "Backspace", "F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10", "F11", "F12", "F13", "F14", "F15",
    "Left", "Right", "Up", "Down", "Grave", "Minus", "Equal", "LeftBracket", "RightBracket", "Backslash",
    "Semicolon", "Quote", "Comma", "Period", "Slash",
];

/// 1: hold time default lowered from 1000 ms to 400 ms.
pub const CONFIG_VERSION: u32 = 1;

/// The hold time that older versions wrote as their default.
const OLD_DEFAULT_HOLD_MS: u64 = 1000;

/// Long enough that an ordinary ⌥⌘ shortcut never opens the shell, short enough to feel instant.
fn default_hold_ms() -> u64 {
    400
}

fn default_true() -> bool {
    true
}

fn default_theme() -> String {
    "orbital".into()
}

/// Id of the built-in entry that opens App Wheel's settings. It is always on
/// the wheel and never stored in the config file.
pub const SETTINGS_ITEM_ID: &str = "__settings__";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct WheelItem {
    pub id: String,
    pub name: String,
    pub kind: ItemKind,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub app: Option<AppRef>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ItemKind {
    App,
    Url,
    /// The built-in "open settings" entry.
    Settings,
}

/// One app, as known on each OS. A config file can carry both entries.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct AppRef {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub macos: Option<MacApp>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub linux: Option<LinuxApp>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct MacApp {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bundle_id: Option<String>,
    pub path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct LinuxApp {
    /// Desktop file id, e.g. `org.mozilla.firefox.desktop`.
    pub desktop_id: String,
}

impl WheelItem {
    /// Whether this item can be used on the OS we are running on.
    pub fn available_here(&self) -> bool {
        match self.kind {
            ItemKind::Settings => true,
            ItemKind::Url => self.url.is_some(),
            ItemKind::App => self.app.as_ref().is_some_and(|a| {
                if cfg!(target_os = "macos") {
                    a.macos.is_some()
                } else {
                    a.linux.is_some()
                }
            }),
        }
    }
}

impl Default for Config {
    fn default() -> Self {
        let mut items = Vec::new();
        #[cfg(target_os = "macos")]
        {
            let apps = [
                ("Finder", "com.apple.finder", "/System/Library/CoreServices/Finder.app"),
                ("Safari", "com.apple.Safari", "/Applications/Safari.app"),
                ("Terminal", "com.apple.Terminal", "/System/Applications/Utilities/Terminal.app"),
            ];
            for (i, (name, bundle_id, path)) in apps.into_iter().enumerate() {
                items.push(WheelItem {
                    id: format!("default-{i}"),
                    name: name.into(),
                    kind: ItemKind::App,
                    url: None,
                    app: Some(AppRef {
                        macos: Some(MacApp { bundle_id: Some(bundle_id.into()), path: path.into() }),
                        linux: None,
                    }),
                });
            }
        }
        items.push(WheelItem {
            id: "default-url".into(),
            name: "GitHub".into(),
            kind: ItemKind::Url,
            url: Some("https://github.com".into()),
            app: None,
        });
        Self {
            items,
            hold_ms: default_hold_ms(),
            theme: default_theme(),
            background_opacity: None,
            hotkey: Hotkey::default(),
            activation: Activation::Hold,
            show_open_apps: true,
            wheel_shape: WheelShape::Wheel,
            version: CONFIG_VERSION,
        }
    }
}

impl WheelItem {
    pub fn settings_entry() -> Self {
        WheelItem {
            id: SETTINGS_ITEM_ID.into(),
            name: "App Wheel Settings".into(),
            kind: ItemKind::Settings,
            url: None,
            app: None,
        }
    }
}

impl Config {
    pub fn load(path: &Path) -> Self {
        match fs::read_to_string(path) {
            Ok(text) => serde_json::from_str(&text).unwrap_or_else(|e| {
                log::error!("config at {} is invalid ({e}); using defaults", path.display());
                Self::default()
            }),
            Err(_) => Self::default(),
        }
    }

    pub fn save(&self, path: &Path) -> io::Result<()> {
        if let Some(dir) = path.parent() {
            fs::create_dir_all(dir)?;
        }
        let text = serde_json::to_string_pretty(self).map_err(io::Error::other)?;
        // Write atomically so a crash never leaves a half-written file.
        let tmp = path.with_extension("json.tmp");
        fs::write(&tmp, text)?;
        fs::rename(tmp, path)
    }

    /// Upgrade a config written by an older version. Returns whether anything
    /// changed, so the caller can save it.
    pub fn migrate(&mut self) -> bool {
        if self.version >= CONFIG_VERSION {
            return false;
        }
        // Older versions saved their 1 s default on first run; move those
        // configs to the faster default. A different hold time was chosen on
        // purpose and stays.
        if self.hold_ms == OLD_DEFAULT_HOLD_MS {
            self.hold_ms = default_hold_ms();
        }
        self.version = CONFIG_VERSION;
        true
    }

    /// Clamp values coming from the UI.
    pub fn sanitized(mut self) -> Self {
        self.version = CONFIG_VERSION;
        // The settings entry is added by the app, never stored.
        self.items.retain(|i| i.kind != ItemKind::Settings && i.id != SETTINGS_ITEM_ID);
        self.items.truncate(MAX_ITEMS);
        self.hold_ms = self.hold_ms.clamp(200, 3000);
        self.background_opacity = self.background_opacity.map(|o| o.min(100));
        if !self.hotkey.is_valid() {
            self.hotkey = Hotkey::default();
        }
        if self.theme.is_empty() || self.theme.len() > 32 {
            self.theme = default_theme();
        }
        self
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trip() {
        let dir = std::env::temp_dir().join(format!("app-wheel-test-{}", std::process::id()));
        let path = dir.join("config.json");
        let mut cfg = Config::default();
        cfg.hold_ms = 750;
        cfg.items.push(WheelItem {
            id: "x".into(),
            name: "Firefox".into(),
            kind: ItemKind::App,
            url: None,
            app: Some(AppRef {
                macos: None,
                linux: Some(LinuxApp { desktop_id: "firefox.desktop".into() }),
            }),
        });
        cfg.save(&path).unwrap();
        assert_eq!(Config::load(&path), cfg);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn old_default_hold_time_is_upgraded_once() {
        let mut old: Config = serde_json::from_str(r#"{"items": [], "hold_ms": 1000}"#).unwrap();
        assert_eq!(old.version, 0);
        assert!(old.migrate());
        assert_eq!(old.hold_ms, 400);
        assert_eq!(old.version, CONFIG_VERSION);
        // Choosing 1 s again afterwards sticks.
        old.hold_ms = 1000;
        assert!(!old.migrate());
        assert_eq!(old.hold_ms, 1000);

        let mut chosen: Config = serde_json::from_str(r#"{"items": [], "hold_ms": 650}"#).unwrap();
        assert!(chosen.migrate());
        assert_eq!(chosen.hold_ms, 650);
    }

    #[test]
    fn missing_fields_use_defaults() {
        let cfg: Config = serde_json::from_str(r#"{"items": []}"#).unwrap();
        assert_eq!(cfg.hold_ms, 400);
        assert!(cfg.show_open_apps, "open apps are shown unless turned off");
        assert_eq!(cfg.hotkey, Hotkey::default());
        assert_eq!(cfg.activation, Activation::Hold);
        assert_eq!(cfg.wheel_shape, WheelShape::Wheel);
        let arc: Config = serde_json::from_str(r#"{"items": [], "wheel_shape": "arc"}"#).unwrap();
        assert_eq!(arc.wheel_shape, WheelShape::Arc);
    }

    #[test]
    fn hotkey_validation() {
        let with = |ctrl, alt, key: Option<&str>| Hotkey { ctrl, alt, shift: false, meta: false, key: key.map(String::from) };
        assert!(with(false, true, Some("Space")).is_valid());
        assert!(with(false, false, Some("F13")).is_valid(), "function keys may stand alone");
        assert!(!with(false, false, Some("A")).is_valid(), "a bare letter would fire while typing");
        assert!(!with(true, false, Some("Escape")).is_valid());
        assert!(!with(true, false, Some("Nonsense")).is_valid());
        assert!(!with(false, false, None).is_valid());
        let json = r#"{"items": [], "hotkey": {"ctrl": true, "key": "Space"}, "activation": "toggle"}"#;
        let cfg: Config = serde_json::from_str(json).unwrap();
        assert_eq!(cfg.hotkey, with(true, false, Some("Space")));
        assert_eq!(cfg.activation, Activation::Toggle);
    }

    #[test]
    fn sanitize_clamps() {
        let cfg = Config {
            items: vec![WheelItem::settings_entry()],
            hold_ms: 10,
            theme: String::new(),
            background_opacity: Some(250),
            hotkey: Hotkey { ctrl: false, alt: false, shift: false, meta: false, key: Some("Escape".into()) },
            activation: Activation::Toggle,
            show_open_apps: true,
            wheel_shape: WheelShape::Arc,
            version: 0,
        }
            .sanitized();
        assert_eq!(cfg.hold_ms, 200);
        assert_eq!(cfg.background_opacity, Some(100));
        assert_eq!(cfg.hotkey, Hotkey::default(), "an unusable hotkey falls back to the default");
        assert_eq!(cfg.activation, Activation::Toggle);
        assert_eq!(cfg.theme, "orbital");
        assert!(cfg.items.is_empty(), "the settings entry is never stored");
    }

    #[test]
    fn availability_per_os() {
        let url = WheelItem {
            id: "u".into(),
            name: "u".into(),
            kind: ItemKind::Url,
            url: Some("https://example.com".into()),
            app: None,
        };
        assert!(url.available_here());
        let linux_only = WheelItem {
            id: "l".into(),
            name: "l".into(),
            kind: ItemKind::App,
            url: None,
            app: Some(AppRef { macos: None, linux: Some(LinuxApp { desktop_id: "a.desktop".into() }) }),
        };
        assert_eq!(linux_only.available_here(), cfg!(target_os = "linux"));
    }
}
