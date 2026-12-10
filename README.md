# App Wheel

A radial launcher for macOS and Linux (Sway / Hyprland).

Hold **⌥ Option + ⌘ Command** (macOS) or **Alt + Super** (Linux) for a moment (0.4 s by default; change it in Settings) and a full-screen shell opens on the display under the mouse, with a wheel of your apps and websites in the middle. Selection is by direction: move the pointer anywhere on the screen, and the item in that direction from the centre lights up. Then **release the keys or click**:

- an app that isn't running is launched,
- a running app is brought to the front,
- a website opens in your default browser.

**Hotkey and opening mode.** In Settings › Behavior you can record any hotkey (press it; modifiers alone such as ⌥⌘ work too, and so does a combination with a key such as ⌃ Space or a lone F13) or set it by hand, and choose how it opens the shell:

- **Hold** (default): hold the hotkey to show the shell; let go over an item to open it.
- **Press to toggle**: press the hotkey once to open the shell; click an item (or press ↵) to open it, and press Esc or the hotkey again to close it. A modifier-only hotkey toggles on a quick tap, so ordinary shortcuts that use the same modifiers never toggle it.

In hold mode, the shell is only there while you hold the keys. Releasing them with an item highlighted opens it, exactly like clicking it; releasing with the pointer in the middle of the wheel (or pressing **Esc**, or clicking the middle) closes the shell without opening anything. Holding the hotkey's modifiers together with any other key (a normal ⌥⌘X shortcut) never opens the wheel. On Linux, desktops often take Super combinations for themselves; if recording one doesn't register, set it with the buttons instead.

The wheel has two halves. Your configured apps sit on the left, top to bottom, and never move; a dot marks the ones that are running. The right half holds your other open apps, so you can switch to them too. Turn **Show open apps** off in Settings to see only your configured apps, spread around the whole wheel. Settings is always at the bottom. Around the wheel the shell shows your displays (the one it's on is lit) and the windows on that display (Linux) or the open apps (macOS). The look comes from the theme; **Orbital** is the default. **Background opacity** in Settings sets how much the screen behind the shell is dimmed.

The backdrop (dimming, grid, rings, selection beam) is drawn by a single WebGL shader on the graphics card, so the shell stays smooth on large and high-resolution displays; the items and text on top are ordinary HTML. Without WebGL (or with only software rendering) it falls back to CSS and SVG. On Linux, App Wheel also turns on WebKitGTK's GPU compositing for the overlay.

App Wheel lives in the menu bar / system tray. Choose **Settings…** there, or point straight down at the gear that always sits at the bottom of the wheel, to:

- add, rename, reorder and remove items (up to 12),
- pick a theme: Midnight, Frost, Neon, Sunset, Forest or High contrast,
- change the hold time and turn on launch at login.

## Development

Requirements: Rust (stable), Node 20+, pnpm.

```sh
pnpm install
pnpm tauri dev        # run with hot reload
pnpm test             # frontend tests (geometry, themes, settings and wheel UI)
cd src-tauri && cargo test   # backend tests (hold timing, config, .desktop parsing)
pnpm tauri build      # release bundle (.app/.dmg on macOS, .deb/.AppImage on Linux)
```

## Installing from source

```sh
pnpm app:install      # build a release and install it, then start it
pnpm app:uninstall    # remove it again (your settings are kept)
```

On macOS this puts **App Wheel.app** in `/Applications` (or `~/Applications` if that isn't writable). On Linux it installs the binary, icon and a desktop entry under `~/.local`; add `--system` (`pnpm app:install --system`) to install under `/usr/local` with sudo instead, or `--no-start` to skip starting it. The script stops a running App Wheel first and reminds you of the permissions it needs.

## macOS setup

App Wheel needs **Input Monitoring** to notice the key combo. On first launch the settings window shows a **Grant access** button. Allow App Wheel in *System Settings › Privacy & Security › Input Monitoring*, then restart it.

The permission is tied to the app's code signature. Unsigned builds change signature on every rebuild, so you may need to allow them again. Sign release builds with a stable identity (`APPLE_SIGNING_IDENTITY`) to avoid this.

## Linux setup (Sway / Hyprland)

Build dependencies (Debian/Ubuntu names):

```sh
sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev libgtk-layer-shell-dev \
  libayatana-appindicator3-dev librsvg2-dev
```

Wayland doesn't let apps watch the keyboard globally, so App Wheel reads `/dev/input` directly. Your user must be in the `input` group:

```sh
sudo usermod -aG input $USER   # then log out and back in
```

To start App Wheel at login, add it to your compositor config:

- Hyprland: `exec-once = app-wheel`
- Sway: `exec app-wheel`

How it works on Linux:

- The wheel is a `wlr-layer-shell` overlay on the focused output.
- Running apps are found and focused with `hyprctl` / `swaymsg`, by matching the window's app id or class against the app's desktop entry.
- New apps are started through the compositor (`hyprctl dispatch exec` / `swaymsg exec`).
- The windows listed beside the wheel are the ones on the workspace the focused output is showing, from `hyprctl clients` / `swaymsg -t get_tree`.

## Layout

```
overlay.html, settings.html  the two pages (Vite multi-page)
src/                         React frontend (animations with Motion)
  overlay/                   the shell and its wheel (transparent full-screen window)
  settings/                  the settings window and theme picker
  components/                icons and the animated modal dialog
  lib/geometry.ts            wheel layout and pointer direction → item hit testing
  lib/themes.ts              wheel themes (CSS custom properties)
src-tauri/src/
  hold.rs                    "hold the combo for N ms" state machine
  config.rs                  items + settings, stored as JSON in the app config dir
  lib.rs                     windows, tray, commands, wiring
  platform/macos/            CGEventTap keys, overlay window, Launch Services, .app catalog, open apps
  platform/linux/            evdev keys, layer-shell overlay, compositor IPC, .desktop catalog, windows per output
  platform/desktop.rs        .desktop parsing and window matching (tested on every OS)
```

Your config lives in `~/Library/Application Support/dev.appwheel.app/config.json` (macOS) or `~/.config/dev.appwheel.app/config.json` (Linux). App entries can hold both a macOS and a Linux reference, so one file can be shared; items that don't exist on the current OS are hidden from the wheel.
