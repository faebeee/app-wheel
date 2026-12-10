//! Global modifier watcher reading keyboards directly from /dev/input (evdev).
//! Wayland doesn't let apps observe global keys, so this is the only general
//! way. The user needs to be in the `input` group.

use crate::hold::Input;
use evdev::{Device, EventSummary, KeyCode};
use std::{
    collections::HashSet,
    fs,
    path::PathBuf,
    sync::{Arc, Mutex, mpsc::Sender},
    thread,
    time::Duration,
};

pub enum Access {
    Ok(usize),
    Denied,
    NoKeyboards,
}

fn is_keyboard(dev: &Device) -> bool {
    dev.supported_keys()
        .is_some_and(|k| k.contains(KeyCode::KEY_A) && k.contains(KeyCode::KEY_LEFTALT))
}

pub fn keyboard_access() -> Access {
    let readable = evdev::enumerate().filter(|(_, d)| is_keyboard(d)).count();
    if readable > 0 {
        return Access::Ok(readable);
    }
    let any_nodes = fs::read_dir("/dev/input")
        .map(|d| d.flatten().any(|e| e.file_name().to_string_lossy().starts_with("event")))
        .unwrap_or(false);
    // enumerate() silently skips devices it can't open.
    if any_nodes { Access::Denied } else { Access::NoKeyboards }
}

#[derive(Default)]
struct Pressed {
    keys: HashSet<KeyCode>,
}

impl Pressed {
    fn any(&self, codes: &[KeyCode]) -> bool {
        codes.iter().any(|c| self.keys.contains(c))
    }
    fn exact_combo(&self) -> bool {
        self.any(&[KeyCode::KEY_LEFTALT, KeyCode::KEY_RIGHTALT])
            && self.any(&[KeyCode::KEY_LEFTMETA, KeyCode::KEY_RIGHTMETA])
            && !self.any(&[KeyCode::KEY_LEFTSHIFT, KeyCode::KEY_RIGHTSHIFT])
            && !self.any(&[KeyCode::KEY_LEFTCTRL, KeyCode::KEY_RIGHTCTRL])
    }
}

fn is_modifier(code: KeyCode) -> bool {
    matches!(
        code,
        KeyCode::KEY_LEFTALT
            | KeyCode::KEY_RIGHTALT
            | KeyCode::KEY_LEFTMETA
            | KeyCode::KEY_RIGHTMETA
            | KeyCode::KEY_LEFTSHIFT
            | KeyCode::KEY_RIGHTSHIFT
            | KeyCode::KEY_LEFTCTRL
            | KeyCode::KEY_RIGHTCTRL
    )
}

pub fn spawn(tx: Sender<Input>) {
    let pressed = Arc::new(Mutex::new(Pressed::default()));
    let active: Arc<Mutex<HashSet<PathBuf>>> = Arc::new(Mutex::new(HashSet::new()));

    // Rescan every few seconds to pick up keyboards plugged in later.
    thread::Builder::new()
        .name("evdev-scan".into())
        .spawn(move || loop {
            for (path, dev) in evdev::enumerate() {
                if !is_keyboard(&dev) || !active.lock().unwrap().insert(path.clone()) {
                    continue;
                }
                log::info!("watching keyboard {} ({})", path.display(), dev.name().unwrap_or("?"));
                let (tx, pressed, active) = (tx.clone(), pressed.clone(), active.clone());
                thread::spawn(move || {
                    watch(dev, &tx, &pressed);
                    active.lock().unwrap().remove(&path);
                });
            }
            thread::sleep(Duration::from_secs(3));
        })
        .expect("spawn evdev scan thread");
}

fn watch(mut dev: Device, tx: &Sender<Input>, pressed: &Mutex<Pressed>) {
    loop {
        let events = match dev.fetch_events() {
            Ok(events) => events,
            Err(e) => {
                log::info!("keyboard went away: {e}");
                return;
            }
        };
        for event in events {
            let EventSummary::Key(_, code, value) = event.destructure() else { continue };
            // Ignore mouse buttons on combo devices (BTN_* codes start at 0x100).
            if code.code() >= 0x100 {
                continue;
            }
            match value {
                1 | 0 if is_modifier(code) => {
                    let exact = {
                        let mut p = pressed.lock().unwrap();
                        if value == 1 {
                            p.keys.insert(code);
                        } else {
                            p.keys.remove(&code);
                        }
                        p.exact_combo()
                    };
                    let _ = tx.send(Input::Modifiers { exact });
                }
                1 => {
                    let _ = tx.send(Input::Key { escape: code == KeyCode::KEY_ESC });
                }
                _ => {} // key release or auto-repeat
            }
        }
    }
}
