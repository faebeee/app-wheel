# Using App Wheel

![The shell open on a 4K display, with Preview selected on the right half](shell.png)

## Opening the shell

The shell opens on the display under the mouse pointer and covers it completely. How you open and close it depends on the **Opening** setting:

| | Hold (default) | Press to toggle |
|---|---|---|
| Open | Hold the hotkey for the hold time (0.4 s by default) | Press the hotkey once |
| Open an item | Point at it and **let go** of the keys, or click it | Point at it and **click**, or press **↵** |
| Close without opening anything | Let go with the pointer in the middle, press **Esc**, or click the middle | Press **Esc**, press the hotkey again, or click the middle |

In hold mode the shell is only there while you hold the keys. Letting go over an item opens it exactly as a click would; even a pointer that rests on an item without moving counts.

Using the hotkey's modifiers in an ordinary shortcut (⌥⌘X, say) never opens the shell: any other key pressed during the hold cancels it. With a modifier-only hotkey in toggle mode, only a quick tap (under 0.8 s, no other key) toggles the shell.

## Pointing

Selection is by direction, not by position: the item in the direction of the pointer, seen from the centre of the wheel, lights up — wherever the pointer is on the screen. A beam shows the direction, and a dot on the rim of the hub follows the pointer.

- Inside the hub in the middle, nothing is selected.
- In an empty stretch of the ring (the right half when no other apps are open), nothing is selected either.
- The pointer has to move a little after the shell opens before anything is selected, so a mouse you haven't touched never picks something by accident.

## What's on the wheel

- **Left half — your apps.** The apps and websites you configured, top to bottom, always in the same place. An amber dot marks the ones that are running.
- **Right half — other open apps.** Apps that are running but aren't configured, so you can switch to them too (up to 12). Opening one brings it to the front.
- **Bottom — Settings.** Always at 6 o'clock.

Turn **Show open apps** off to see only your configured apps, spread around the whole wheel.

Set **Shape** to **Bottom arc** for a lighter shell: a half circle rising from the bottom edge of the screen, with the hub on that edge, while the desktop above stays in view (only the area around the arc is dimmed). Your apps run from the top of the arc down to the left screen edge, your other open apps down to the right edge, and Settings sits at the top between them. With open apps off, your apps fill both sides. Pointing works the same way, by direction from the hub; a small pill at the top of the screen shows the display and the hints.

What opening an item does:

- an app that isn't running is launched,
- a running app is brought to the front,
- a website opens in your default browser.

Around the wheel the shell shows the display it's on, a map of your displays, a clock, and the windows on that display (Linux; titles come from the compositor) or the open apps (macOS). The side panels hide on screens too narrow for them.

## Settings

Open **Settings…** from the menu bar / tray icon, or open the gear at the bottom of the wheel.

**Items**
- Add apps (from the installed apps) and websites, up to 12; rename, reorder and remove them; **Test** opens one right away.

**Appearance**
- **Theme**: Orbital (default), Midnight, Frost, Neon, Sunset, Forest or High contrast.
- **Background opacity**: how much the screen behind the shell is dimmed, 0–100 %. Until you move it, the theme decides; **Theme default** gives control back to the theme.

**Behavior**
- **Hotkey**: press **Record…** and then the new keys. Modifiers alone (⌥⌘), modifiers plus a key (⌃Space) or a function key on its own (F13) all work; Esc cancels. You can also toggle the modifiers and pick the key by hand, which helps on Linux desktops that take Super combinations before the window sees them. While recording, the old hotkey doesn't open the shell. Combinations that would fire while you type, like a bare letter, are refused.
- **Opening**: *Hold* or *Press to toggle* (see above).
- **Hold time**: 0.2–3 s, for hold mode.
- **Shape**: *Wheel* (full screen, all around) or *Bottom arc* (a half circle at the bottom of the screen).
- **Show open apps**: the right half of the wheel, on or off.
- **Launch at login**.

Changes apply the next time the shell opens; nothing needs a restart.

## Tips

- A combination with a key, like ⌃Space or ⌥Space, works best for toggling.
- With *Reduce motion* turned on in your system settings, the shell's ambient animations stop and its transitions become short fades.
- Config files from one OS work on the other: app entries can hold both a macOS and a Linux reference, and items that don't exist on the current OS are hidden.
