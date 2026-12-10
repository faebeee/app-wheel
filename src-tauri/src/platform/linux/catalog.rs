//! Installed apps from desktop entries, and their icons from the icon theme.

use crate::config::{AppRef, LinuxApp};
use crate::platform::desktop::{self, DesktopEntry};
use crate::platform::{CatalogApp, data_url};
use std::{
    collections::HashSet,
    fs,
    path::{Path, PathBuf},
};

fn home() -> PathBuf {
    std::env::var_os("HOME").map(PathBuf::from).unwrap_or_default()
}

/// XDG data dirs in precedence order (user first).
fn data_dirs() -> Vec<PathBuf> {
    let mut dirs = vec![
        std::env::var_os("XDG_DATA_HOME")
            .map(PathBuf::from)
            .unwrap_or_else(|| home().join(".local/share")),
    ];
    let system = std::env::var("XDG_DATA_DIRS").unwrap_or_else(|_| "/usr/local/share:/usr/share".into());
    dirs.extend(system.split(':').filter(|s| !s.is_empty()).map(PathBuf::from));
    dirs.push(home().join(".local/share/flatpak/exports/share"));
    dirs.push(PathBuf::from("/var/lib/flatpak/exports/share"));
    let mut seen = HashSet::new();
    dirs.retain(|d| seen.insert(d.clone()));
    dirs
}

/// All desktop entries, earlier data dirs overriding later ones.
fn entries() -> Vec<DesktopEntry> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for dir in data_dirs() {
        let apps = dir.join("applications");
        walk(&apps, &apps, &mut |id, path| {
            if !seen.insert(id.clone()) {
                return;
            }
            if let Some(entry) = fs::read_to_string(path).ok().and_then(|t| desktop::parse(&id, &t)) {
                out.push(entry);
            }
        });
    }
    out
}

fn walk(root: &Path, dir: &Path, f: &mut dyn FnMut(String, &Path)) {
    let Ok(read) = fs::read_dir(dir) else { return };
    for entry in read.flatten() {
        let path = entry.path();
        if path.is_dir() {
            walk(root, &path, f);
        } else if path.extension().is_some_and(|e| e == "desktop") {
            // Desktop file id: path below applications/ with '/' → '-'.
            let rel = path.strip_prefix(root).unwrap_or(&path);
            let id = rel.to_string_lossy().replace('/', "-");
            f(id, &path);
        }
    }
}

/// Every installed desktop entry (one scan of the data dirs).
pub fn all() -> Vec<DesktopEntry> {
    entries()
}

pub fn find(desktop_id: &str) -> Option<DesktopEntry> {
    entries().into_iter().find(|e| e.id == desktop_id)
}

pub fn list() -> Vec<CatalogApp> {
    let mut apps: Vec<CatalogApp> = entries()
        .into_iter()
        .filter(|e| !e.hidden)
        .map(|e| CatalogApp {
            name: e.name.clone(),
            detail: e.id.clone(),
            app: AppRef { macos: None, linux: Some(LinuxApp { desktop_id: e.id }) },
        })
        .collect();
    apps.sort_by_key(|a| a.name.to_lowercase());
    apps
}

pub fn icon(app: &AppRef) -> Option<String> {
    let entry = find(&app.linux.as_ref()?.desktop_id)?;
    let path = find_icon(entry.icon.as_deref()?)?;
    let mime = if path.extension().is_some_and(|e| e == "svg") { "image/svg+xml" } else { "image/png" };
    Some(data_url(mime, &fs::read(path).ok()?))
}

fn find_icon(name: &str) -> Option<PathBuf> {
    let direct = Path::new(name);
    if direct.is_absolute() {
        return direct.exists().then(|| direct.to_path_buf());
    }

    let mut bases = vec![home().join(".icons")];
    bases.extend(data_dirs().into_iter().map(|d| d.join("icons")));

    const SIZES: [&str; 9] =
        ["128x128", "256x256", "scalable", "96x96", "64x64", "512x512", "48x48", "32x32", "symbolic"];
    for base in &bases {
        // hicolor is the fallback theme every app installs into; then any other theme.
        let mut themes = vec!["hicolor".to_string()];
        if let Ok(read) = fs::read_dir(base) {
            let mut others: Vec<String> = read
                .flatten()
                .map(|e| e.file_name().to_string_lossy().into_owned())
                .filter(|n| n != "hicolor")
                .collect();
            others.sort();
            themes.extend(others);
        }
        for theme in &themes {
            for size in SIZES {
                for ext in ["png", "svg"] {
                    let p = base.join(theme).join(size).join("apps").join(format!("{name}.{ext}"));
                    if p.exists() {
                        return Some(p);
                    }
                }
            }
        }
    }
    for ext in ["png", "svg"] {
        let p = PathBuf::from(format!("/usr/share/pixmaps/{name}.{ext}"));
        if p.exists() {
            return Some(p);
        }
    }
    None
}
