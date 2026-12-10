//! Full-screen overlay window on the screen under the mouse.

#![allow(unused_unsafe)]

use crate::platform::Point;
use objc2::{msg_send, runtime::AnyObject};
use objc2_app_kit::{NSApplicationActivationOptions, NSRunningApplication, NSWorkspace};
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

pub fn show(app: &AppHandle, win: &WebviewWindow) -> Option<Point> {
    remember_frontmost();

    let cursor = app.cursor_position().ok();
    let monitors = app.available_monitors().unwrap_or_default();
    let monitor = cursor
        .and_then(|c| {
            monitors.iter().find(|m| {
                let p = m.position();
                let s = m.size();
                c.x >= p.x as f64
                    && c.y >= p.y as f64
                    && c.x < p.x as f64 + s.width as f64
                    && c.y < p.y as f64 + s.height as f64
            })
        })
        .cloned()
        .or_else(|| app.primary_monitor().ok().flatten());

    let mut center = None;
    if let Some(m) = monitor {
        let _ = win.set_position(*m.position());
        let _ = win.set_size(*m.size());
        if let Some(c) = cursor {
            let scale = m.scale_factor();
            center = Some(Point {
                x: (c.x - m.position().x as f64) / scale,
                y: (c.y - m.position().y as f64) / scale,
            });
        }
    }

    // The overlay must be the key window so the web view gets hover and clicks.
    let _ = win.show();
    let _ = win.set_focus();
    center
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
