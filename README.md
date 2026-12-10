# App Wheel

A radial launcher for macOS and Linux (Sway / Hyprland).

Hold **⌥ Option + ⌘ Command** (macOS) or **Alt + Super** (Linux) for one second and a wheel of your apps and websites appears around the mouse. Point at an item, then **release the keys or click**:

- an app that isn't running is launched,
- a running app is brought to the front,
- a website opens in your default browser.

Press **Esc** or click the middle of the wheel to close it without opening anything. Holding the keys together with any other key (a normal ⌥⌘X shortcut) never opens the wheel.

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
- Hyprland reports the mouse position, so the wheel opens under the pointer. Sway doesn't, so there the wheel opens in the middle of the screen and jumps to the pointer when you first move the mouse.

## Layout

```
overlay.html, settings.html  the two pages (Vite multi-page)
src/                         React frontend (animations with Motion)
  overlay/                   the wheel (transparent full-screen window)
  settings/                  the settings window and theme picker
  components/                icons and the animated modal dialog
  lib/geometry.ts            wheel layout and pointer → item hit testing
  lib/themes.ts              wheel themes (CSS custom properties)
src-tauri/src/
  hold.rs                    "hold the combo for N ms" state machine
  config.rs                  items + settings, stored as JSON in the app config dir
  lib.rs                     windows, tray, commands, wiring
  platform/macos/            CGEventTap keys, overlay window, Launch Services, .app catalog
  platform/linux/            evdev keys, layer-shell overlay, compositor IPC, .desktop catalog
  platform/desktop.rs        .desktop parsing and window matching (tested on every OS)
```

Your config lives in `~/Library/Application Support/dev.appwheel.app/config.json` (macOS) or `~/.config/dev.appwheel.app/config.json` (Linux). App entries can hold both a macOS and a Linux reference, so one file can be shared; items that don't exist on the current OS are hidden from the wheel.
