//! Freedesktop `.desktop` entry parsing and window matching.
//! Used by the Linux backend; kept platform-independent so it is tested everywhere.

#![cfg_attr(not(target_os = "linux"), allow(dead_code))]

#[derive(Debug, Clone, Default, PartialEq)]
pub struct DesktopEntry {
    /// Desktop file id, e.g. `org.mozilla.firefox.desktop`.
    pub id: String,
    pub name: String,
    pub exec: String,
    pub icon: Option<String>,
    pub terminal: bool,
    pub startup_wm_class: Option<String>,
    /// NoDisplay / Hidden / not an application.
    pub hidden: bool,
}

/// Parse the `[Desktop Entry]` group of a desktop file.
pub fn parse(id: &str, text: &str) -> Option<DesktopEntry> {
    let mut entry = DesktopEntry { id: id.to_string(), ..Default::default() };
    let mut in_main = false;
    let mut is_app = false;
    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        if line.starts_with('[') {
            in_main = line == "[Desktop Entry]";
            continue;
        }
        if !in_main {
            continue;
        }
        let Some((key, value)) = line.split_once('=') else { continue };
        let (key, value) = (key.trim(), value.trim());
        match key {
            "Type" => is_app = value == "Application",
            "Name" => entry.name = value.to_string(),
            "Exec" => entry.exec = value.to_string(),
            "Icon" if !value.is_empty() => entry.icon = Some(value.to_string()),
            "Terminal" => entry.terminal = value == "true",
            "StartupWMClass" if !value.is_empty() => entry.startup_wm_class = Some(value.to_string()),
            "NoDisplay" | "Hidden" if value == "true" => entry.hidden = true,
            _ => {}
        }
    }
    if !is_app || entry.name.is_empty() || entry.exec.is_empty() {
        return None;
    }
    Some(entry)
}

/// Remove field codes (%f, %U, …) from an Exec line so it can run without arguments.
pub fn clean_exec(exec: &str) -> String {
    let mut out = String::with_capacity(exec.len());
    let mut chars = exec.chars();
    while let Some(c) = chars.next() {
        if c == '%' {
            match chars.next() {
                Some('%') => out.push('%'),
                _ => {} // drop the field code
            }
        } else {
            out.push(c);
        }
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Lower-case names a running window of this app is likely to report as its
/// Wayland app_id / X11 class.
pub fn window_names(entry: &DesktopEntry) -> Vec<String> {
    let mut names = Vec::new();
    if let Some(class) = &entry.startup_wm_class {
        names.push(class.to_lowercase());
    }
    let stem = entry.id.trim_end_matches(".desktop").to_lowercase();
    if let Some(last) = stem.rsplit('.').next() {
        if last != stem {
            names.push(last.to_string());
        }
    }
    names.push(stem);
    let first = clean_exec(&entry.exec);
    if let Some(bin) = first.split_whitespace().next() {
        let bin = bin.trim_matches('"').rsplit('/').next().unwrap_or(bin).to_lowercase();
        if !matches!(bin.as_str(), "flatpak" | "env" | "sh" | "bash" | "snap" | "gtk-launch") {
            names.push(bin);
        }
    }
    names.dedup();
    names
}

pub fn matches_window(entry: &DesktopEntry, window_classes: &[String]) -> bool {
    let names = window_names(entry);
    window_classes.iter().any(|c| {
        let c = c.to_lowercase();
        !c.is_empty() && names.iter().any(|n| *n == c)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const FIREFOX: &str = "\
[Desktop Entry]
Version=1.0
Name=Firefox
Name[de]=Firefox
Exec=/usr/lib/firefox/firefox %u
Icon=firefox
Type=Application
StartupWMClass=firefox

[Desktop Action new-window]
Name=New Window
Exec=/usr/lib/firefox/firefox --new-window %u
";

    #[test]
    fn parses_main_group_only() {
        let e = parse("firefox.desktop", FIREFOX).unwrap();
        assert_eq!(e.name, "Firefox");
        assert_eq!(e.exec, "/usr/lib/firefox/firefox %u");
        assert_eq!(e.icon.as_deref(), Some("firefox"));
        assert!(!e.hidden);
    }

    #[test]
    fn skips_non_applications() {
        assert!(parse("x.desktop", "[Desktop Entry]\nType=Link\nName=X\nExec=x").is_none());
        let hidden = parse("x.desktop", "[Desktop Entry]\nType=Application\nName=X\nExec=x\nNoDisplay=true").unwrap();
        assert!(hidden.hidden);
    }

    #[test]
    fn cleans_field_codes() {
        assert_eq!(clean_exec("code --new-window %F"), "code --new-window");
        assert_eq!(clean_exec("app --pct=50%% %U"), "app --pct=50%");
        assert_eq!(
            clean_exec("/usr/bin/flatpak run --branch=stable org.gimp.GIMP @@ %f @@"),
            "/usr/bin/flatpak run --branch=stable org.gimp.GIMP @@ @@"
        );
    }

    #[test]
    fn matches_windows_by_class_id_or_binary() {
        let ff = parse("firefox.desktop", FIREFOX).unwrap();
        assert!(matches_window(&ff, &["firefox".into()]));
        assert!(matches_window(&ff, &["Firefox".into()]));
        assert!(!matches_window(&ff, &["kitty".into()]));

        let flatpak = DesktopEntry {
            id: "org.mozilla.firefox.desktop".into(),
            exec: "/usr/bin/flatpak run --command=firefox org.mozilla.firefox".into(),
            ..Default::default()
        };
        assert!(matches_window(&flatpak, &["org.mozilla.firefox".into()]));
        assert!(matches_window(&flatpak, &["firefox".into()]));
        assert!(!matches_window(&flatpak, &["flatpak".into()]));

        let foot = DesktopEntry { id: "foot.desktop".into(), exec: "foot".into(), ..Default::default() };
        assert!(matches_window(&foot, &[String::new(), "foot".into()]));
    }
}
