//! Platform-independent "hold the modifier combo" state machine.
//!
//! Key watchers feed it raw input; it decides when the wheel opens, when the
//! combo is released (→ launch the hovered item) and when it is cancelled.
//! Time is passed in explicitly so the machine is fully deterministic in tests.

use std::time::{Duration, Instant};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Input {
    /// The modifier state changed. `exact` is true when exactly the trigger
    /// combo is held (no extra modifiers).
    Modifiers { exact: bool },
    /// A non-modifier key was pressed.
    Key { escape: bool },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Action {
    /// Show the wheel.
    Open,
    /// The combo was released while the wheel was open: launch the hovered item.
    Release,
    /// Close the wheel without launching anything.
    Dismiss,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum State {
    Idle,
    Arming { since: Instant },
    Open,
    /// Something cancelled arming (another key, extra modifier). We wait until
    /// the combo is no longer held before arming again, so ⌥⌘X never opens
    /// the wheel even if the user keeps holding ⌥⌘ afterwards.
    Blocked,
}

#[derive(Debug)]
pub struct HoldMachine {
    state: State,
    hold: Duration,
}

impl HoldMachine {
    pub fn new(hold: Duration) -> Self {
        Self { state: State::Idle, hold }
    }

    pub fn set_hold(&mut self, hold: Duration) {
        self.hold = hold;
    }

    #[cfg(test)]
    pub fn is_open(&self) -> bool {
        self.state == State::Open
    }

    /// The wheel was closed from outside (click, Esc in the UI, launch).
    pub fn closed_externally(&mut self) {
        if self.state == State::Open {
            self.state = State::Blocked;
        }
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

    pub fn input(&mut self, input: Input, now: Instant) -> Option<Action> {
        match (self.state, input) {
            (State::Idle, Input::Modifiers { exact: true }) => {
                self.state = State::Arming { since: now };
                None
            }
            (State::Idle, _) => None,

            (State::Arming { .. }, Input::Modifiers { exact: true }) => None,
            (State::Arming { .. }, Input::Modifiers { exact: false }) => {
                self.state = State::Idle;
                None
            }
            (State::Arming { .. }, Input::Key { .. }) => {
                self.state = State::Blocked;
                None
            }

            (State::Open, Input::Modifiers { exact: true }) => None,
            (State::Open, Input::Modifiers { exact: false }) => {
                self.state = State::Idle;
                Some(Action::Release)
            }
            (State::Open, Input::Key { escape: true }) => {
                self.state = State::Blocked;
                Some(Action::Dismiss)
            }
            (State::Open, Input::Key { escape: false }) => None,

            (State::Blocked, Input::Modifiers { exact: false }) => {
                self.state = State::Idle;
                None
            }
            (State::Blocked, _) => None,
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

    #[test]
    fn opens_after_hold_and_releases() {
        let t = Instant::now();
        let mut m = HoldMachine::new(HOLD);
        assert_eq!(m.input(Input::Modifiers { exact: true }, t), None);
        assert_eq!(m.deadline(), Some(ms(t, 1000)));
        assert_eq!(m.tick(ms(t, 999)), None);
        assert_eq!(m.tick(ms(t, 1000)), Some(Action::Open));
        assert!(m.is_open());
        assert_eq!(
            m.input(Input::Modifiers { exact: false }, ms(t, 1500)),
            Some(Action::Release)
        );
        assert!(!m.is_open());
    }

    #[test]
    fn early_release_cancels() {
        let t = Instant::now();
        let mut m = HoldMachine::new(HOLD);
        m.input(Input::Modifiers { exact: true }, t);
        assert_eq!(m.input(Input::Modifiers { exact: false }, ms(t, 500)), None);
        assert_eq!(m.deadline(), None);
        assert_eq!(m.tick(ms(t, 2000)), None);
    }

    #[test]
    fn other_key_blocks_until_combo_released() {
        let t = Instant::now();
        let mut m = HoldMachine::new(HOLD);
        m.input(Input::Modifiers { exact: true }, t);
        m.input(Input::Key { escape: false }, ms(t, 200)); // ⌥⌘X
        assert_eq!(m.tick(ms(t, 2000)), None);
        // Still holding the combo: no re-arm.
        assert_eq!(m.input(Input::Modifiers { exact: true }, ms(t, 2100)), None);
        assert_eq!(m.tick(ms(t, 4000)), None);
        // Release, then hold again: arms normally.
        m.input(Input::Modifiers { exact: false }, ms(t, 4100));
        m.input(Input::Modifiers { exact: true }, ms(t, 4200));
        assert_eq!(m.tick(ms(t, 5200)), Some(Action::Open));
    }

    #[test]
    fn extra_modifier_is_not_exact() {
        let t = Instant::now();
        let mut m = HoldMachine::new(HOLD);
        m.input(Input::Modifiers { exact: true }, t);
        // Shift added → watcher reports exact: false.
        m.input(Input::Modifiers { exact: false }, ms(t, 300));
        assert_eq!(m.tick(ms(t, 1500)), None);
    }

    #[test]
    fn escape_dismisses_while_open() {
        let t = Instant::now();
        let mut m = HoldMachine::new(HOLD);
        m.input(Input::Modifiers { exact: true }, t);
        m.tick(ms(t, 1000));
        assert_eq!(
            m.input(Input::Key { escape: true }, ms(t, 1100)),
            Some(Action::Dismiss)
        );
        // Releasing afterwards does not launch anything.
        assert_eq!(m.input(Input::Modifiers { exact: false }, ms(t, 1200)), None);
    }

    #[test]
    fn external_close_blocks_release() {
        let t = Instant::now();
        let mut m = HoldMachine::new(HOLD);
        m.input(Input::Modifiers { exact: true }, t);
        m.tick(ms(t, 1000));
        m.closed_externally(); // clicked an item
        assert_eq!(m.input(Input::Modifiers { exact: false }, ms(t, 1200)), None);
    }

    #[test]
    fn hold_duration_is_configurable() {
        let t = Instant::now();
        let mut m = HoldMachine::new(HOLD);
        m.set_hold(Duration::from_millis(300));
        m.input(Input::Modifiers { exact: true }, t);
        assert_eq!(m.tick(ms(t, 300)), Some(Action::Open));
    }
}
