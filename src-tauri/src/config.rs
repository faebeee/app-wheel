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
    /// Wheel theme id, e.g. "midnight". Unknown ids fall back in the UI.
    #[serde(default = "default_theme")]
    pub theme: String,
}

fn default_hold_ms() -> u64 {
    1000
}

fn default_theme() -> String {
    "midnight".into()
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
        Self { items, hold_ms: default_hold_ms(), theme: default_theme() }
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

    /// Clamp values coming from the UI.
    pub fn sanitized(mut self) -> Self {
        // The settings entry is added by the app, never stored.
        self.items.retain(|i| i.kind != ItemKind::Settings && i.id != SETTINGS_ITEM_ID);
        self.items.truncate(MAX_ITEMS);
        self.hold_ms = self.hold_ms.clamp(200, 3000);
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
    fn missing_fields_use_defaults() {
        let cfg: Config = serde_json::from_str(r#"{"items": []}"#).unwrap();
        assert_eq!(cfg.hold_ms, 1000);
    }

    #[test]
    fn sanitize_clamps() {
        let cfg = Config { items: vec![WheelItem::settings_entry()], hold_ms: 10, theme: String::new() }
            .sanitized();
        assert_eq!(cfg.hold_ms, 200);
        assert_eq!(cfg.theme, "midnight");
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
