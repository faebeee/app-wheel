//! Installed .app bundles and their icons.

#![allow(unused_unsafe)]

use crate::config::{AppRef, MacApp};
use crate::platform::{CatalogApp, data_url};
use objc2::AnyThread;
use objc2_app_kit::{NSBitmapImageFileType, NSBitmapImageRep, NSWorkspace};
use objc2_foundation::{NSDictionary, NSPoint, NSRect, NSSize, NSString};
use std::{collections::HashSet, fs, path::Path};

const ICON_PX: f64 = 128.0;

pub fn list() -> Vec<CatalogApp> {
    let home = std::env::var("HOME").unwrap_or_default();
    let dirs = [
        "/Applications".to_string(),
        "/Applications/Utilities".to_string(),
        "/System/Applications".to_string(),
        "/System/Applications/Utilities".to_string(),
        format!("{home}/Applications"),
    ];

    let mut seen = HashSet::new();
    let mut apps = Vec::new();
    let mut add = |path: &Path| {
        if let Some(app) = read_bundle(path) {
            let key = app
                .app
                .macos
                .as_ref()
                .and_then(|m| m.bundle_id.clone())
                .unwrap_or_else(|| app.detail.clone());
            if seen.insert(key) {
                apps.push(app);
            }
        }
    };

    add(Path::new("/System/Library/CoreServices/Finder.app"));
    for dir in dirs {
        let Ok(entries) = fs::read_dir(&dir) else { continue };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().is_some_and(|e| e == "app") {
                add(&path);
            }
        }
    }
    apps.sort_by_key(|a| a.name.to_lowercase());
    apps
}

fn read_bundle(path: &Path) -> Option<CatalogApp> {
    let name = path.file_stem()?.to_string_lossy().into_owned();
    let bundle_id = plist::Value::from_file(path.join("Contents/Info.plist"))
        .ok()
        .and_then(|v| v.as_dictionary()?.get("CFBundleIdentifier")?.as_string().map(String::from));
    let path = path.to_string_lossy().into_owned();
    Some(CatalogApp {
        name,
        detail: path.clone(),
        app: AppRef { macos: Some(MacApp { bundle_id, path }), linux: None },
    })
}

/// The app's Finder icon as a PNG data URL.
pub fn icon(app: &AppRef) -> Option<String> {
    let mac = app.macos.as_ref()?;
    let path = if Path::new(&mac.path).exists() {
        mac.path.clone()
    } else {
        // The app moved: ask Launch Services where it is now.
        resolve_bundle_id(mac.bundle_id.as_deref()?)?
    };

    unsafe {
        let image = NSWorkspace::sharedWorkspace().iconForFile(&NSString::from_str(&path));
        let mut rect = NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(ICON_PX, ICON_PX));
        let cg = image.CGImageForProposedRect_context_hints(&mut rect, None, None)?;
        let rep = NSBitmapImageRep::initWithCGImage(NSBitmapImageRep::alloc(), &cg);
        let png = rep.representationUsingType_properties(NSBitmapImageFileType::PNG, &NSDictionary::new())?;
        Some(data_url("image/png", &png.to_vec()))
    }
}

fn resolve_bundle_id(bundle_id: &str) -> Option<String> {
    let url = unsafe {
        NSWorkspace::sharedWorkspace().URLForApplicationWithBundleIdentifier(&NSString::from_str(bundle_id))
    }?;
    url.path().map(|p| p.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lists_apps_and_renders_icons() {
        let apps = list();
        let finder = apps.iter().find(|a| a.name == "Finder").expect("Finder is listed");
        let icon = icon(&finder.app).expect("Finder has an icon");
        assert!(icon.starts_with("data:image/png;base64,"));
        assert!(icon.len() > 1000);
    }
}
