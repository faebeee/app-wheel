//! Full-screen overlay window on the screen under the mouse.

#![allow(unused_unsafe)]

use crate::platform::{Placement, Point, Size};
use objc2::{MainThreadMarker, msg_send, runtime::AnyObject};
use objc2_app_kit::{NSApplicationActivationOptions, NSEvent, NSRunningApplication, NSScreen, NSWorkspace};
use objc2_foundation::NSRect;
use std::sync::atomic::{AtomicI32, Ordering};
use tauri::{AppHandle, WebviewWindow};

/// NSPopUpMenuWindowLevel: above the menu bar and the Dock.
const LEVEL_POPUP_MENU: isize = 101;
const CAN_JOIN_ALL_SPACES: usize = 1 << 0;
const STATIONARY: usize = 1 << 4;
const IGNORES_CYCLE: usize = 1 << 6;
const FULL_SCREEN_AUXILIARY: usize = 1 << 8;

/// pid of the app that was frontmost before the wheel opened.
static PREVIOUS_APP: AtomicI32 = AtomicI32::new(0);

pub fn setup(win: &WebviewWindow) -> tauri::Result<()> {
    let ns = win.ns_window()? as *mut AnyObject;
    unsafe {
        let _: () = msg_send![ns, setLevel: LEVEL_POPUP_MENU];
        let _: () = msg_send![
            ns,
            setCollectionBehavior: CAN_JOIN_ALL_SPACES | STATIONARY | IGNORES_CYCLE | FULL_SCREEN_AUXILIARY
        ];
        let _: () = msg_send![ns, setHasShadow: false];
    }
    Ok(())
}

pub fn show(app: &AppHandle, win: &WebviewWindow) -> Placement {
    remember_frontmost();
    let placement = MainThreadMarker::new()
        .and_then(|mtm| cover_screen_under_mouse(mtm, win))
        .unwrap_or_else(|| cover_monitor_fallback(app, win));

    // The overlay must be the key window so the web view gets hover and clicks.
    let _ = win.show();
    let _ = win.set_focus();
    placement
}

/// Size the window to exactly the screen the mouse is on, in AppKit's own
/// points. Going through physical pixels instead goes wrong when screens have
/// different scales (a Retina laptop and a 1x monitor): the window would be
/// converted with the scale of the screen it is leaving and not fill the new one.
fn cover_screen_under_mouse(mtm: MainThreadMarker, win: &WebviewWindow) -> Option<Placement> {
    // Both in global points, origin at the bottom left of the primary screen.
    let mouse = unsafe { NSEvent::mouseLocation() };
    let screens = unsafe { NSScreen::screens(mtm) };
    let screen = screens
        .iter()
        .find(|s| {
            let f = unsafe { s.frame() };
            mouse.x >= f.origin.x
                && mouse.x < f.origin.x + f.size.width
                && mouse.y > f.origin.y
                && mouse.y <= f.origin.y + f.size.height
        })
        .or_else(|| unsafe { NSScreen::mainScreen(mtm) })?;
    let frame: NSRect = unsafe { screen.frame() };
    let ns = win.ns_window().ok()? as *mut AnyObject;
    // One call, so the window never sits half-moved with the old screen's scale.
    unsafe {
        let _: () = msg_send![ns, setFrame: frame, display: false];
    }
    Some(Placement {
        // The web page's coordinates: from the top left of the screen.
        center: Some(Point { x: mouse.x - frame.origin.x, y: frame.origin.y + frame.size.height - mouse.y }),
        size: Some(Size { width: frame.size.width, height: frame.size.height }),
    })
}

/// Without AppKit's screen list: go by Tauri's monitors, converting each with
/// its own scale factor.
fn cover_monitor_fallback(app: &AppHandle, win: &WebviewWindow) -> Placement {
    let cursor = app.cursor_position().ok();
    let monitors = app.available_monitors().unwrap_or_default();
    let logical = |m: &tauri::Monitor| {
        let s = m.scale_factor();
        (m.position().to_logical::<f64>(s), m.size().to_logical::<f64>(s))
    };
    let monitor = cursor
        .and_then(|c| {
            monitors.iter().find(|m| {
                let p = m.position();
                let s = m.size();
                c.x >= p.x as f64 && c.y >= p.y as f64 && c.x < p.x as f64 + s.width as f64 && c.y < p.y as f64 + s.height as f64
            })
        })
        .cloned()
        .or_else(|| app.primary_monitor().ok().flatten());
    let Some(m) = monitor else { return Placement::default() };
    let (pos, size) = logical(&m);
    let _ = win.set_position(pos);
    let _ = win.set_size(size);
    let center = cursor.map(|c| Point {
        x: (c.x - m.position().x as f64) / m.scale_factor(),
        y: (c.y - m.position().y as f64) / m.scale_factor(),
    });
    Placement { center, size: Some(Size { width: size.width, height: size.height }) }
}

pub fn hide(win: &WebviewWindow, restore_focus: bool) {
    let _ = win.hide();
    let pid = PREVIOUS_APP.swap(0, Ordering::AcqRel);
    if restore_focus && pid > 0 {
        if let Some(app) = unsafe { NSRunningApplication::runningApplicationWithProcessIdentifier(pid) } {
            unsafe { app.activateWithOptions(NSApplicationActivationOptions::empty()) };
        }
    }
}

fn remember_frontmost() {
    let own = std::process::id() as i32;
    let pid = unsafe { NSWorkspace::sharedWorkspace().frontmostApplication() }
        .map(|a| unsafe { a.processIdentifier() })
        .filter(|&p| p != own)
        .unwrap_or(0);
    PREVIOUS_APP.store(pid, Ordering::Release);
}
