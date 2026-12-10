//! Global key watcher reading keyboards directly from /dev/input (evdev):
//! reports which modifiers are held and which keys go down and up, by the
//! shared key names of `config::KEY_NAMES`. Wayland doesn't let apps observe
//! global keys, so this is the only general way. The user needs to be in the
//! `input` group.

use crate::hold::{Input, Mods};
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
    fn mods(&self) -> Mods {
        Mods {
            ctrl: self.any(&[KeyCode::KEY_LEFTCTRL, KeyCode::KEY_RIGHTCTRL]),
            alt: self.any(&[KeyCode::KEY_LEFTALT, KeyCode::KEY_RIGHTALT]),
            shift: self.any(&[KeyCode::KEY_LEFTSHIFT, KeyCode::KEY_RIGHTSHIFT]),
            meta: self.any(&[KeyCode::KEY_LEFTMETA, KeyCode::KEY_RIGHTMETA]),
        }
    }
}

/// evdev key codes → shared key names.
const KEYS: &[(KeyCode, &str)] = &[
    (KeyCode::KEY_A, "A"), (KeyCode::KEY_B, "B"), (KeyCode::KEY_C, "C"), (KeyCode::KEY_D, "D"),
    (KeyCode::KEY_E, "E"), (KeyCode::KEY_F, "F"), (KeyCode::KEY_G, "G"), (KeyCode::KEY_H, "H"),
    (KeyCode::KEY_I, "I"), (KeyCode::KEY_J, "J"), (KeyCode::KEY_K, "K"), (KeyCode::KEY_L, "L"),
    (KeyCode::KEY_M, "M"), (KeyCode::KEY_N, "N"), (KeyCode::KEY_O, "O"), (KeyCode::KEY_P, "P"),
    (KeyCode::KEY_Q, "Q"), (KeyCode::KEY_R, "R"), (KeyCode::KEY_S, "S"), (KeyCode::KEY_T, "T"),
    (KeyCode::KEY_U, "U"), (KeyCode::KEY_V, "V"), (KeyCode::KEY_W, "W"), (KeyCode::KEY_X, "X"),
    (KeyCode::KEY_Y, "Y"), (KeyCode::KEY_Z, "Z"),
    (KeyCode::KEY_0, "0"), (KeyCode::KEY_1, "1"), (KeyCode::KEY_2, "2"), (KeyCode::KEY_3, "3"),
    (KeyCode::KEY_4, "4"), (KeyCode::KEY_5, "5"), (KeyCode::KEY_6, "6"), (KeyCode::KEY_7, "7"),
    (KeyCode::KEY_8, "8"), (KeyCode::KEY_9, "9"),
    (KeyCode::KEY_SPACE, "Space"), (KeyCode::KEY_TAB, "Tab"), (KeyCode::KEY_ENTER, "Return"),
    (KeyCode::KEY_ESC, "Escape"), (KeyCode::KEY_BACKSPACE, "Backspace"),
    (KeyCode::KEY_F1, "F1"), (KeyCode::KEY_F2, "F2"), (KeyCode::KEY_F3, "F3"), (KeyCode::KEY_F4, "F4"),
    (KeyCode::KEY_F5, "F5"), (KeyCode::KEY_F6, "F6"), (KeyCode::KEY_F7, "F7"), (KeyCode::KEY_F8, "F8"),
    (KeyCode::KEY_F9, "F9"), (KeyCode::KEY_F10, "F10"), (KeyCode::KEY_F11, "F11"), (KeyCode::KEY_F12, "F12"),
    (KeyCode::KEY_F13, "F13"), (KeyCode::KEY_F14, "F14"), (KeyCode::KEY_F15, "F15"),
    (KeyCode::KEY_LEFT, "Left"), (KeyCode::KEY_RIGHT, "Right"), (KeyCode::KEY_UP, "Up"), (KeyCode::KEY_DOWN, "Down"),
    (KeyCode::KEY_GRAVE, "Grave"), (KeyCode::KEY_MINUS, "Minus"), (KeyCode::KEY_EQUAL, "Equal"),
    (KeyCode::KEY_LEFTBRACE, "LeftBracket"), (KeyCode::KEY_RIGHTBRACE, "RightBracket"),
    (KeyCode::KEY_BACKSLASH, "Backslash"), (KeyCode::KEY_SEMICOLON, "Semicolon"),
    (KeyCode::KEY_APOSTROPHE, "Quote"), (KeyCode::KEY_COMMA, "Comma"), (KeyCode::KEY_DOT, "Period"),
    (KeyCode::KEY_SLASH, "Slash"),
];

fn key_name(code: KeyCode) -> String {
    KEYS.iter().find(|(c, _)| *c == code).map(|(_, n)| n.to_string()).unwrap_or_else(|| format!("Key{}", code.code()))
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
                    let mods = {
                        let mut p = pressed.lock().unwrap();
                        if value == 1 {
                            p.keys.insert(code);
                        } else {
                            p.keys.remove(&code);
                        }
                        p.mods()
                    };
                    let _ = tx.send(Input::Modifiers(mods));
                }
                1 => {
                    let _ = tx.send(Input::KeyDown(key_name(code)));
                }
                0 => {
                    let _ = tx.send(Input::KeyUp(key_name(code)));
                }
                _ => {} // auto-repeat
            }
        }
    }
}
