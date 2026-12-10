//! Global modifier watcher based on a listen-only CGEventTap.
//! Needs the Input Monitoring permission.

use crate::hold::Input;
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

const KEYCODE_ESCAPE: i64 = 53;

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
    let mask = CGEventFlags::CGEventFlagCommand
        | CGEventFlags::CGEventFlagAlternate
        | CGEventFlags::CGEventFlagShift
        | CGEventFlags::CGEventFlagControl;
    let combo = CGEventFlags::CGEventFlagCommand | CGEventFlags::CGEventFlagAlternate;

    let tap = CGEventTap::new(
        CGEventTapLocation::HID,
        CGEventTapPlacement::HeadInsertEventTap,
        CGEventTapOptions::ListenOnly,
        vec![CGEventType::FlagsChanged, CGEventType::KeyDown],
        move |_proxy, etype, event| {
            match etype {
                CGEventType::FlagsChanged => {
                    let held = event.get_flags() & mask;
                    let _ = tx.send(Input::Modifiers { exact: held == combo });
                }
                CGEventType::KeyDown => {
                    let repeat =
                        event.get_integer_value_field(EventField::KEYBOARD_EVENT_AUTOREPEAT) != 0;
                    if !repeat {
                        let code = event.get_integer_value_field(EventField::KEYBOARD_EVENT_KEYCODE);
                        let _ = tx.send(Input::Key { escape: code == KEYCODE_ESCAPE });
                    }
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
