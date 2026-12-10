# App Wheel

A full-screen radial launcher and app switcher for macOS and Linux (Sway / Hyprland).

![The App Wheel shell: configured apps on the left half of the wheel, other open apps on the right, Settings at the bottom, the display and its windows beside it](docs/shell.png)

Hold **⌥ Option + ⌘ Command** (macOS) or **Alt + Super** (Linux) and a shell opens on the display under the mouse. Point in the direction of an app — anywhere on the screen — and let go: it launches, or comes to the front if it's already running. Websites open in your browser.

- **Two halves.** Your configured apps sit on the left and never move; the right half lists your other open apps, so the wheel is a launcher and a switcher. Settings is always at the bottom.
- **Your hotkey, your way.** Record any hotkey (⌥⌘, ⌃Space, F13 …) and choose between *hold to show* and *press to toggle*.
- **Fast.** Opens after a 0.4 s hold, settles in about 250 ms, and draws its backdrop with a WebGL shader on the graphics card.
- **Yours to style.** Seven themes and an adjustable background opacity.

App Wheel lives in the menu bar / system tray; its **Settings…** (or the gear at the bottom of the wheel) is where you add apps and websites (up to 12) and change everything above.

## Documentation

- **[Using App Wheel](docs/usage.md)** — opening the shell, hold vs. toggle, the two halves, every setting.
- **[How it works](docs/architecture.md)** — key watching, the hotkey state machine, the GPU backdrop, platform details, project layout.

## Install

Requirements: Rust (stable), Node 20+, pnpm. On Linux, also the build dependencies below.

```sh
pnpm install
pnpm app:install      # build a release, install it, start it
pnpm app:uninstall    # remove it again (your settings are kept)
```

On macOS this puts **App Wheel.app** in `/Applications` (or `~/Applications` if that isn't writable). On Linux it installs the binary, icon and a desktop entry under `~/.local`; add `--system` (`pnpm app:install --system`) to install under `/usr/local` with sudo instead, or `--no-start` to skip starting it. The script stops a running App Wheel first and reminds you of the permissions it needs.

### macOS

App Wheel needs **Input Monitoring** to see your hotkey. On first launch the settings window shows a **Grant access** button. Allow App Wheel in *System Settings › Privacy & Security › Input Monitoring*, then restart it.

The permission is tied to the app's code signature. Unsigned builds change signature on every rebuild, so you may need to allow them again. Sign release builds with a stable identity (`APPLE_SIGNING_IDENTITY`) to avoid this.

### Linux (Sway / Hyprland)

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

## Development

```sh
pnpm tauri dev               # run with hot reload
pnpm test                    # frontend tests (geometry, themes, settings, shell UI)
cd src-tauri && cargo test   # backend tests (hotkey state machine, config, .desktop parsing)
pnpm tauri build             # release bundles (.app/.dmg on macOS, .deb/.AppImage on Linux)
```

See [How it works](docs/architecture.md) for the project layout.

Your config lives in `~/Library/Application Support/dev.appwheel.app/config.json` (macOS) or `~/.config/dev.appwheel.app/config.json` (Linux).
