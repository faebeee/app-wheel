//! Global key watcher based on a listen-only CGEventTap: reports which
//! modifiers are held and which keys go down and up, by the shared key names
//! of `config::KEY_NAMES`. Needs the Input Monitoring permission.

use crate::hold::{Input, Mods};
use core_foundation::{
    base::TCFType,
    mach_port::CFMachPortRef,
    runloop::{CFRunLoop, kCFRunLoopCommonModes},
};
use core_graphics::event::{
    CGEventFlags, CGEventTap, CGEventTapLocation, CGEventTapOptions, CGEventTapPlacement,
    CGEventType, CallbackResult, EventField,
};
use std::{
    ffi::c_void,
    sync::{
        Arc,
        atomic::{AtomicPtr, Ordering},
        mpsc::Sender,
    },
    thread,
    time::Duration,
};

#[link(name = "CoreGraphics", kind = "framework")]
unsafe extern "C" {
    fn CGPreflightListenEventAccess() -> bool;
    fn CGRequestListenEventAccess() -> bool;
    fn CGEventTapEnable(tap: CFMachPortRef, enable: bool);
}

/// macOS virtual key codes (physical positions, ANSI layout) → shared key names.
const KEYS: &[(i64, &str)] = &[
    (0, "A"), (11, "B"), (8, "C"), (2, "D"), (14, "E"), (3, "F"), (5, "G"), (4, "H"), (34, "I"), (38, "J"),
    (40, "K"), (37, "L"), (46, "M"), (45, "N"), (31, "O"), (35, "P"), (12, "Q"), (15, "R"), (1, "S"), (17, "T"),
    (32, "U"), (9, "V"), (13, "W"), (7, "X"), (16, "Y"), (6, "Z"),
    (29, "0"), (18, "1"), (19, "2"), (20, "3"), (21, "4"), (23, "5"), (22, "6"), (26, "7"), (28, "8"), (25, "9"),
    (49, "Space"), (48, "Tab"), (36, "Return"), (53, "Escape"), (51, "Backspace"),
    (122, "F1"), (120, "F2"), (99, "F3"), (118, "F4"), (96, "F5"), (97, "F6"), (98, "F7"), (100, "F8"),
    (101, "F9"), (109, "F10"), (103, "F11"), (111, "F12"), (105, "F13"), (107, "F14"), (113, "F15"),
    (123, "Left"), (124, "Right"), (126, "Up"), (125, "Down"),
    (50, "Grave"), (27, "Minus"), (24, "Equal"), (33, "LeftBracket"), (30, "RightBracket"), (42, "Backslash"),
    (41, "Semicolon"), (39, "Quote"), (43, "Comma"), (47, "Period"), (44, "Slash"),
];

fn key_name(code: i64) -> String {
    KEYS.iter().find(|(c, _)| *c == code).map(|(_, n)| n.to_string()).unwrap_or_else(|| format!("Key{code}"))
}

pub fn has_listen_access() -> bool {
    unsafe { CGPreflightListenEventAccess() }
}

pub fn request_listen_access() -> bool {
    unsafe { CGRequestListenEventAccess() }
}

pub fn spawn(tx: Sender<Input>) {
    thread::Builder::new()
        .name("key-tap".into())
        .spawn(move || {
            // Creating the tap fails until the permission is granted; retry so
            // the wheel starts working as soon as the user allows it.
            loop {
                match run_tap(tx.clone()) {
                    Ok(()) => return,
                    Err(()) => thread::sleep(Duration::from_secs(2)),
                }
            }
        })
        .expect("spawn key tap thread");
}

fn run_tap(tx: Sender<Input>) -> Result<(), ()> {
    let port: Arc<AtomicPtr<c_void>> = Arc::new(AtomicPtr::new(std::ptr::null_mut()));
    let port_cb = port.clone();

    let tap = CGEventTap::new(
        CGEventTapLocation::HID,
        CGEventTapPlacement::HeadInsertEventTap,
        CGEventTapOptions::ListenOnly,
        vec![CGEventType::FlagsChanged, CGEventType::KeyDown, CGEventType::KeyUp],
        move |_proxy, etype, event| {
            match etype {
                CGEventType::FlagsChanged => {
                    let f = event.get_flags();
                    let _ = tx.send(Input::Modifiers(Mods {
                        ctrl: f.contains(CGEventFlags::CGEventFlagControl),
                        alt: f.contains(CGEventFlags::CGEventFlagAlternate),
                        shift: f.contains(CGEventFlags::CGEventFlagShift),
                        meta: f.contains(CGEventFlags::CGEventFlagCommand),
                    }));
                }
                CGEventType::KeyDown => {
                    let repeat =
                        event.get_integer_value_field(EventField::KEYBOARD_EVENT_AUTOREPEAT) != 0;
                    if !repeat {
                        let code = event.get_integer_value_field(EventField::KEYBOARD_EVENT_KEYCODE);
                        let _ = tx.send(Input::KeyDown(key_name(code)));
                    }
                }
                CGEventType::KeyUp => {
                    let code = event.get_integer_value_field(EventField::KEYBOARD_EVENT_KEYCODE);
                    let _ = tx.send(Input::KeyUp(key_name(code)));
                }
                CGEventType::TapDisabledByTimeout | CGEventType::TapDisabledByUserInput => {
                    let p = port_cb.load(Ordering::Acquire);
                    if !p.is_null() {
                        unsafe { CGEventTapEnable(p as CFMachPortRef, true) };
                    }
                }
                _ => {}
            }
            CallbackResult::Keep
        },
    )?;

    port.store(tap.mach_port().as_concrete_TypeRef() as *mut c_void, Ordering::Release);
    let source = tap.mach_port().create_runloop_source(0).map_err(|_| ())?;
    CFRunLoop::get_current().add_source(&source, unsafe { kCFRunLoopCommonModes });
    tap.enable();
    log::info!("key tap installed");
    CFRunLoop::run_current();
    Ok(())
}
