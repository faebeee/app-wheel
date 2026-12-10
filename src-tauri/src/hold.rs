//! Platform-independent hotkey state machine.
//!
//! Key watchers feed it raw input (which modifiers are down, which keys go
//! down and up); it compares that with the configured hotkey and decides when
//! the shell opens, when a hold is released (→ open the hovered item) and when
//! it is dismissed. Two activation modes:
//!
//! - **Hold**: hold the hotkey for `hold` to open; letting go opens what the
//!   pointer is on. Any other key during the hold cancels it, so ordinary
//!   shortcuts that share the modifiers never open the shell.
//! - **Toggle**: press the hotkey once to open, again (or Esc) to close.
//!   A modifier-only hotkey toggles on a quick tap with no other key pressed.
//!
//! Time is passed in explicitly so the machine is fully deterministic in tests.

use crate::config::{Activation, Hotkey};
use std::time::{Duration, Instant};

/// The modifier keys, left and right alike. `meta` is ⌘ on macOS, Super on Linux.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Mods {
    pub ctrl: bool,
    pub alt: bool,
    pub shift: bool,
    pub meta: bool,
}

impl Mods {
    fn none(&self) -> bool {
        !(self.ctrl || self.alt || self.shift || self.meta)
    }
    /// Every modifier in `self` is also in `other`.
    fn within(&self, other: &Mods) -> bool {
        (!self.ctrl || other.ctrl) && (!self.alt || other.alt) && (!self.shift || other.shift) && (!self.meta || other.meta)
    }
}

/// Name of the Escape key, as watchers report it.
pub const ESCAPE: &str = "Escape";

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Input {
    /// The set of modifiers held changed.
    Modifiers(Mods),
    /// A non-modifier key went down (never an auto-repeat). Names are shared
    /// across platforms, see `config::KEY_NAMES`.
    KeyDown(String),
    KeyUp(String),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Action {
    /// Show the shell.
    Open,
    /// The hold was released while the shell was open: open the hovered item.
    Release,
    /// Close the shell without opening anything.
    Dismiss,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum State {
    Idle,
    /// Hold mode: the hotkey is down, waiting for the hold time.
    Arming { since: Instant },
    /// Hold mode: open while the hotkey is held.
    Open,
    /// Toggle mode, modifier-only hotkey: the modifiers are down; letting go
    /// soon, with no key in between, is a tap.
    Tapping { since: Instant },
    /// Something else was pressed with the hotkey's modifiers (an ordinary
    /// shortcut), or the shell was closed while the hotkey was still down.
    /// Nothing happens until the hotkey is let go.
    Blocked,
}

/// Longest press of a modifier-only toggle hotkey that still counts as a tap.
const TAP_LIMIT: Duration = Duration::from_millis(800);

#[derive(Debug)]
pub struct HoldMachine {
    state: State,
    hold: Duration,
    hotkey: Hotkey,
    activation: Activation,
    mods: Mods,
    /// Toggle mode: whether the shell is open.
    toggled_open: bool,
}

impl HoldMachine {
    pub fn new(hold: Duration, hotkey: Hotkey, activation: Activation) -> Self {
        Self { state: State::Idle, hold, hotkey, activation, mods: Mods::default(), toggled_open: false }
    }

    pub fn configure(&mut self, hold: Duration, hotkey: Hotkey, activation: Activation) {
        self.hold = hold;
        if hotkey != self.hotkey || activation != self.activation {
            self.hotkey = hotkey;
            self.activation = activation;
            self.state = State::Idle;
            self.toggled_open = false;
        }
    }

    /// Forget what is held, e.g. after input was paused while a new hotkey was recorded.
    pub fn reset(&mut self) {
        self.state = State::Idle;
        self.mods = Mods::default();
        self.toggled_open = false;
    }

    #[cfg(test)]
    pub fn is_open(&self) -> bool {
        self.state == State::Open || self.toggled_open
    }

    /// The shell was closed from outside (click, Esc in the UI, launch).
    pub fn closed_externally(&mut self) {
        if self.state == State::Open {
            self.state = State::Blocked;
        }
        self.toggled_open = false;
    }

    /// When the caller should call [`HoldMachine::tick`] next, if at all.
    pub fn deadline(&self) -> Option<Instant> {
        match self.state {
            State::Arming { since } => Some(since + self.hold),
            _ => None,
        }
    }

    pub fn tick(&mut self, now: Instant) -> Option<Action> {
        if let State::Arming { since } = self.state {
            if now >= since + self.hold {
                self.state = State::Open;
                return Some(Action::Open);
            }
        }
        None
    }

    fn mods_exact(&self) -> bool {
        self.mods == self.hotkey.mods()
    }

    fn is_hotkey_key(&self, key: &str) -> bool {
        self.hotkey.key.as_deref() == Some(key)
    }

    pub fn input(&mut self, input: Input, now: Instant) -> Option<Action> {
        if let Input::Modifiers(m) = &input {
            self.mods = *m;
        }
        match (self.activation, self.hotkey.key.is_some()) {
            (Activation::Hold, false) => self.hold_modifiers(input, now),
            (Activation::Hold, true) => self.hold_key(input, now),
            (Activation::Toggle, false) => self.toggle_modifiers(input, now),
            (Activation::Toggle, true) => self.toggle_key(input),
        }
    }

    /// Hold mode, hotkey of modifiers only (e.g. ⌥⌘).
    fn hold_modifiers(&mut self, input: Input, now: Instant) -> Option<Action> {
        let exact = self.mods_exact();
        match (self.state, input) {
            (State::Idle, Input::Modifiers(_)) if exact => {
                self.state = State::Arming { since: now };
                None
            }
            (State::Arming { .. }, Input::Modifiers(_)) if !exact => {
                self.state = State::Idle;
                None
            }
            (State::Arming { .. }, Input::KeyDown(_)) => {
                self.state = State::Blocked;
                None
            }
            (State::Open, Input::Modifiers(_)) if !exact => {
                self.state = State::Idle;
                Some(Action::Release)
            }
            (State::Open, Input::KeyDown(k)) if k == ESCAPE => {
                self.state = State::Blocked;
                Some(Action::Dismiss)
            }
            (State::Blocked, Input::Modifiers(_)) if !exact => {
                self.state = State::Idle;
                None
            }
            _ => None,
        }
    }

    /// Hold mode, hotkey with a key (e.g. ⌥Space): the key is what is held.
    fn hold_key(&mut self, input: Input, now: Instant) -> Option<Action> {
        let exact = self.mods_exact();
        match (self.state, input) {
            (State::Idle, Input::KeyDown(k)) if exact && self.is_hotkey_key(&k) => {
                self.state = State::Arming { since: now };
                None
            }
            (State::Arming { .. }, Input::KeyUp(k)) if self.is_hotkey_key(&k) => {
                self.state = State::Idle;
                None
            }
            (State::Arming { .. }, Input::Modifiers(_)) if !exact => {
                self.state = State::Blocked;
                None
            }
            (State::Arming { .. }, Input::KeyDown(_)) => {
                self.state = State::Blocked;
                None
            }
            (State::Open, Input::KeyUp(k)) if self.is_hotkey_key(&k) => {
                self.state = State::Idle;
                Some(Action::Release)
            }
            (State::Open, Input::Modifiers(_)) if !exact => {
                self.state = State::Blocked;
                Some(Action::Release)
            }
            (State::Open, Input::KeyDown(k)) if k == ESCAPE => {
                self.state = State::Blocked;
                Some(Action::Dismiss)
            }
            (State::Blocked, Input::KeyUp(k)) if self.is_hotkey_key(&k) => {
                self.state = State::Idle;
                None
            }
            _ => None,
        }
    }

    /// Toggle mode, hotkey with a key: each press opens or closes.
    fn toggle_key(&mut self, input: Input) -> Option<Action> {
        match input {
            Input::KeyDown(k) if self.mods_exact() && self.is_hotkey_key(&k) => {
                self.toggled_open = !self.toggled_open;
                Some(if self.toggled_open { Action::Open } else { Action::Dismiss })
            }
            Input::KeyDown(k) if k == ESCAPE && self.toggled_open => {
                self.toggled_open = false;
                Some(Action::Dismiss)
            }
            _ => None,
        }
    }

    /// Toggle mode, modifier-only hotkey: a quick tap opens or closes.
    fn toggle_modifiers(&mut self, input: Input, now: Instant) -> Option<Action> {
        let target = self.hotkey.mods();
        match (self.state, input) {
            (_, Input::KeyDown(k)) if k == ESCAPE && self.toggled_open => {
                self.toggled_open = false;
                self.state = if self.mods.none() { State::Idle } else { State::Blocked };
                Some(Action::Dismiss)
            }
            (State::Idle, Input::Modifiers(m)) if m == target => {
                self.state = State::Tapping { since: now };
                None
            }
            (State::Tapping { .. }, Input::KeyDown(_)) => {
                self.state = State::Blocked;
                None
            }
            (State::Tapping { since }, Input::Modifiers(m)) if m != target => {
                if !m.within(&target) {
                    // Another modifier joined in: not this hotkey.
                    self.state = State::Blocked;
                    return None;
                }
                // Letting go of the hotkey's modifiers: that was a tap.
                self.state = if m.none() { State::Idle } else { State::Blocked };
                if now.duration_since(since) > TAP_LIMIT {
                    return None;
                }
                self.toggled_open = !self.toggled_open;
                Some(if self.toggled_open { Action::Open } else { Action::Dismiss })
            }
            (State::Blocked, Input::Modifiers(m)) if m.none() => {
                self.state = State::Idle;
                None
            }
            _ => None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const HOLD: Duration = Duration::from_millis(1000);

    fn ms(base: Instant, n: u64) -> Instant {
        base + Duration::from_millis(n)
    }

    fn mods(alt: bool, meta: bool, shift: bool) -> Input {
        Input::Modifiers(Mods { ctrl: false, alt, shift, meta })
    }
    fn combo() -> Input {
        mods(true, true, false)
    }
    fn none() -> Input {
        mods(false, false, false)
    }
    fn down(k: &str) -> Input {
        Input::KeyDown(k.into())
    }
    fn up(k: &str) -> Input {
        Input::KeyUp(k.into())
    }

    fn opt_cmd() -> Hotkey {
        Hotkey::default()
    }
    fn opt_space() -> Hotkey {
        Hotkey { ctrl: false, alt: true, shift: false, meta: false, key: Some("Space".into()) }
    }

    fn hold(hotkey: Hotkey) -> HoldMachine {
        HoldMachine::new(HOLD, hotkey, Activation::Hold)
    }
    fn toggle(hotkey: Hotkey) -> HoldMachine {
        HoldMachine::new(HOLD, hotkey, Activation::Toggle)
    }

    // --- hold, modifiers only (the classic ⌥⌘) ---

    #[test]
    fn opens_after_hold_and_releases() {
        let t = Instant::now();
        let mut m = hold(opt_cmd());
        assert_eq!(m.input(combo(), t), None);
        assert_eq!(m.deadline(), Some(ms(t, 1000)));
        assert_eq!(m.tick(ms(t, 999)), None);
        assert_eq!(m.tick(ms(t, 1000)), Some(Action::Open));
        assert!(m.is_open());
        assert_eq!(m.input(mods(false, true, false), ms(t, 1500)), Some(Action::Release));
        assert!(!m.is_open());
    }

    #[test]
    fn early_release_cancels() {
        let t = Instant::now();
        let mut m = hold(opt_cmd());
        m.input(combo(), t);
        assert_eq!(m.input(none(), ms(t, 500)), None);
        assert_eq!(m.deadline(), None);
        assert_eq!(m.tick(ms(t, 2000)), None);
    }

    #[test]
    fn other_key_blocks_until_combo_released() {
        let t = Instant::now();
        let mut m = hold(opt_cmd());
        m.input(combo(), t);
        m.input(down("X"), ms(t, 200)); // ⌥⌘X
        assert_eq!(m.tick(ms(t, 2000)), None);
        // Still holding the combo: no re-arm.
        assert_eq!(m.input(combo(), ms(t, 2100)), None);
        assert_eq!(m.tick(ms(t, 4000)), None);
        // Release, then hold again: arms normally.
        m.input(none(), ms(t, 4100));
        m.input(combo(), ms(t, 4200));
        assert_eq!(m.tick(ms(t, 5200)), Some(Action::Open));
    }

    #[test]
    fn extra_modifier_is_not_exact() {
        let t = Instant::now();
        let mut m = hold(opt_cmd());
        m.input(combo(), t);
        m.input(mods(true, true, true), ms(t, 300)); // + Shift
        assert_eq!(m.tick(ms(t, 1500)), None);
    }

    #[test]
    fn escape_dismisses_while_open() {
        let t = Instant::now();
        let mut m = hold(opt_cmd());
        m.input(combo(), t);
        m.tick(ms(t, 1000));
        assert_eq!(m.input(down(ESCAPE), ms(t, 1100)), Some(Action::Dismiss));
        // Releasing afterwards does not launch anything.
        assert_eq!(m.input(none(), ms(t, 1200)), None);
    }

    #[test]
    fn external_close_blocks_release() {
        let t = Instant::now();
        let mut m = hold(opt_cmd());
        m.input(combo(), t);
        m.tick(ms(t, 1000));
        m.closed_externally(); // clicked an item
        assert_eq!(m.input(none(), ms(t, 1200)), None);
    }

    #[test]
    fn hold_duration_is_configurable() {
        let t = Instant::now();
        let mut m = hold(opt_cmd());
        m.configure(Duration::from_millis(300), opt_cmd(), Activation::Hold);
        m.input(combo(), t);
        assert_eq!(m.tick(ms(t, 300)), Some(Action::Open));
    }

    #[test]
    fn other_modifiers_as_hotkey() {
        let t = Instant::now();
        let ctrl_shift = Hotkey { ctrl: true, alt: false, shift: true, meta: false, key: None };
        let mut m = hold(ctrl_shift);
        // ⌥⌘ does nothing now.
        m.input(combo(), t);
        assert_eq!(m.tick(ms(t, 2000)), None);
        m.input(none(), ms(t, 2100));
        m.input(Input::Modifiers(Mods { ctrl: true, alt: false, shift: true, meta: false }), ms(t, 2200));
        assert_eq!(m.tick(ms(t, 3200)), Some(Action::Open));
    }

    // --- hold, with a key (⌥Space) ---

    #[test]
    fn hold_key_opens_and_releases_on_key_up() {
        let t = Instant::now();
        let mut m = hold(opt_space());
        m.input(mods(true, false, false), t);
        assert_eq!(m.deadline(), None, "the modifier alone does nothing");
        m.input(down("Space"), ms(t, 50));
        assert_eq!(m.tick(ms(t, 1050)), Some(Action::Open));
        assert_eq!(m.input(up("Space"), ms(t, 1500)), Some(Action::Release));
    }

    #[test]
    fn hold_key_released_early_cancels() {
        let t = Instant::now();
        let mut m = hold(opt_space());
        m.input(mods(true, false, false), t);
        m.input(down("Space"), ms(t, 50));
        m.input(up("Space"), ms(t, 300));
        assert_eq!(m.tick(ms(t, 2000)), None);
    }

    #[test]
    fn hold_key_needs_exact_modifiers() {
        let t = Instant::now();
        let mut m = hold(opt_space());
        m.input(mods(true, true, false), t); // ⌥⌘, not ⌥
        m.input(down("Space"), ms(t, 50));
        assert_eq!(m.tick(ms(t, 2000)), None);
    }

    // --- toggle, with a key ---

    #[test]
    fn toggle_key_opens_and_closes() {
        let t = Instant::now();
        let mut m = toggle(opt_space());
        m.input(mods(true, false, false), t);
        assert_eq!(m.input(down("Space"), ms(t, 10)), Some(Action::Open));
        // Letting go changes nothing: it stays open.
        assert_eq!(m.input(up("Space"), ms(t, 100)), None);
        assert_eq!(m.input(none(), ms(t, 150)), None);
        assert!(m.is_open());
        // Pressed again: closes.
        m.input(mods(true, false, false), ms(t, 2000));
        assert_eq!(m.input(down("Space"), ms(t, 2010)), Some(Action::Dismiss));
        assert!(!m.is_open());
    }

    #[test]
    fn toggle_closes_with_escape() {
        let t = Instant::now();
        let mut m = toggle(opt_space());
        m.input(mods(true, false, false), t);
        m.input(down("Space"), ms(t, 10));
        m.input(up("Space"), ms(t, 50));
        m.input(none(), ms(t, 60));
        assert_eq!(m.input(down(ESCAPE), ms(t, 900)), Some(Action::Dismiss));
        assert_eq!(m.input(down(ESCAPE), ms(t, 950)), None, "Esc does nothing when closed");
    }

    #[test]
    fn toggle_after_click_opens_again() {
        let t = Instant::now();
        let mut m = toggle(opt_space());
        m.input(mods(true, false, false), t);
        m.input(down("Space"), ms(t, 10));
        m.closed_externally(); // an item was clicked
        assert_eq!(m.input(down("Space"), ms(t, 500)), Some(Action::Open));
    }

    // --- toggle, modifiers only: a tap ---

    #[test]
    fn tap_toggles() {
        let t = Instant::now();
        let mut m = toggle(opt_cmd());
        m.input(mods(true, false, false), t);
        m.input(combo(), ms(t, 20));
        assert_eq!(m.input(mods(false, true, false), ms(t, 120)), Some(Action::Open));
        assert_eq!(m.input(none(), ms(t, 130)), None);
        // Tap again: closes.
        m.input(combo(), ms(t, 1000));
        assert_eq!(m.input(none(), ms(t, 1100)), Some(Action::Dismiss));
    }

    #[test]
    fn shortcut_is_not_a_tap() {
        let t = Instant::now();
        let mut m = toggle(opt_cmd());
        m.input(combo(), t);
        m.input(down("X"), ms(t, 100)); // ⌥⌘X
        m.input(up("X"), ms(t, 150));
        assert_eq!(m.input(none(), ms(t, 200)), None);
        assert!(!m.is_open());
    }

    #[test]
    fn long_press_is_not_a_tap() {
        let t = Instant::now();
        let mut m = toggle(opt_cmd());
        m.input(combo(), t);
        assert_eq!(m.input(none(), ms(t, 2000)), None);
    }

    #[test]
    fn extra_modifier_is_not_a_tap() {
        let t = Instant::now();
        let mut m = toggle(opt_cmd());
        m.input(combo(), t);
        m.input(mods(true, true, true), ms(t, 50)); // + Shift
        m.input(mods(true, true, false), ms(t, 80));
        assert_eq!(m.input(none(), ms(t, 120)), None);
    }

    #[test]
    fn changing_the_hotkey_resets() {
        let t = Instant::now();
        let mut m = toggle(opt_space());
        m.input(mods(true, false, false), t);
        m.input(down("Space"), ms(t, 10));
        assert!(m.is_open());
        m.configure(HOLD, opt_cmd(), Activation::Hold);
        assert!(!m.is_open());
    }
}
