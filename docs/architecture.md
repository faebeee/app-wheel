# How it works

App Wheel is a [Tauri 2](https://tauri.app) app: a Rust backend that watches the keyboard, manages a transparent full-screen overlay window and launches apps, and a React frontend for the shell and the settings window.

![The shell](shell.png)

## From hotkey to launch

1. **Key watcher** (`platform/*/keys.rs`) reports raw input on its own thread: which modifiers are held, and which keys go down and up. Keys are reported by shared names (physical positions on a US layout, see `config::KEY_NAMES`), so a config works on both OSes.
   - macOS: a listen-only `CGEventTap` (needs Input Monitoring).
   - Linux: every keyboard under `/dev/input`, read with evdev (needs the `input` group); new keyboards are picked up every few seconds.
2. **Hotkey state machine** (`hold.rs`) compares that input with the configured hotkey and activation mode and decides when to *open*, *release* (open the hovered item) or *dismiss*. It is pure and time is passed in, so every case — hold or toggle, with or without a key, taps, blocked shortcuts — is unit-tested.
3. **Prefetch.** As soon as a hold starts, the backend gathers the shell's context in the background (displays, open apps, which items are running) and sends it to the overlay, so the shell opens complete.
4. **Open.** The overlay window is moved to the screen under the pointer and shown above everything. On macOS it is sized to that screen's frame in AppKit points in one call, which stays correct across screens with different scale factors. On Linux it is a `wlr-layer-shell` surface on the focused output.
5. **Release.** On release the backend asks the overlay what is under the pointer (it knows best, even after a fast flick) and the overlay answers with *launch* or *dismiss*. If it doesn't answer within 250 ms, the last hover it reported decides. A wheel can only close once, so a release and a click never launch twice.
6. **Launch** (`platform/*/launcher.rs`): Launch Services (`open -b`) on macOS; on Linux the running window is focused through `hyprctl` / `swaymsg`, or the app is started through the compositor from its desktop entry. Open apps on the right half are brought to the front the same way.

The overlay plays a short exit animation (160 ms) and tells the backend when it's done; the window is hidden then, or after 260 ms at the latest.

## The shell

`src/overlay/Overlay.tsx` lays out the wheel (`src/lib/geometry.ts`): configured items down the left half, open apps down the right, settings at the bottom, each half evenly spaced; the radius grows with the busier half and items shrink on small screens. Selection is by angle from the centre (`pickSlot`), with no outer limit. With `wheel_shape: "arc"` the centre moves onto the bottom edge of the screen and the items rise as a half circle (`arcSlots`, `arcLayout`): configured apps on the left quarter, open apps on the right, settings at the top. Labels point inwards (`radialLabelStyle`), the header, panels and footer give way to a hint pill, and the backdrop only dims an ellipse around the arc, so the desktop above stays in view.

**GPU backdrop** (`src/overlay/GpuBackdrop.tsx`). The dimmed screen, grid, scanline, the three orbit rings, the comet and the selection beam are drawn by one WebGL fragment shader. The canvas and its shader are created once when App Wheel starts and only draw while the shell is open; the beam follows the selection on a spring, computed per frame, so pointer moves never re-render the page. App icons, labels and the hub stay ordinary DOM on top. Without WebGL, or with software rendering only, the same backdrop is drawn with CSS and SVG. On Linux the overlay's WebKitGTK view is set to always composite on the GPU.

**No flicker on open.** App icons are fetched and decoded when the item list loads and cached synchronously, so they're there on the first frame; the last context stays on screen until the new one arrives; and on macOS the screen size arrives with the open event, so the first frame is laid out for the right display.

## Project layout

```
overlay.html, settings.html   the two pages (Vite multi-page)
scripts/install.sh            build and install for macOS or Linux (pnpm app:install)
docs/                         this documentation and the screenshot
src/                          React frontend (animations with Motion)
  overlay/Overlay.tsx         the shell: wheel, hub, panels, pointer and release handling
  overlay/GpuBackdrop.tsx     the WebGL backdrop
  settings/                   the settings window, theme picker, hotkey recorder
  components/                 icons and the animated modal dialog
  lib/geometry.ts             wheel layout and direction → item hit testing
  lib/hotkey.ts               key names, hotkey formatting and validation
  lib/themes.ts               themes (CSS custom properties) and background opacity
  lib/api.ts                  the backend commands and their types
src-tauri/src/
  hold.rs                     hotkey state machine (hold and toggle)
  config.rs                   items and settings, stored as JSON; hotkey validation; upgrades
  lib.rs                      windows, tray, commands, wiring, shell context
  platform/macos/             CGEventTap keys, overlay window, Launch Services, .app catalog, open apps
  platform/linux/             evdev keys, layer-shell overlay, compositor IPC, .desktop catalog, windows per output
  platform/desktop.rs         .desktop parsing and window matching (tested on every OS)
```

## Config

Stored as JSON in `~/Library/Application Support/dev.appwheel.app/config.json` (macOS) or `~/.config/dev.appwheel.app/config.json` (Linux):

```json
{
  "items": [ { "id": "…", "name": "Firefox", "kind": "app", "app": { "macos": { "bundle_id": "org.mozilla.firefox", "path": "/Applications/Firefox.app" } } } ],
  "hold_ms": 400,
  "theme": "orbital",
  "background_opacity": 70,
  "hotkey": { "alt": true, "meta": true },
  "activation": "hold",
  "show_open_apps": true,
  "wheel_shape": "wheel",
  "version": 1
}
```

Missing fields take their defaults, so older files keep working; `version` drives one-time upgrades (version 1 moved the old 1 s default hold time to 0.4 s). `meta` is ⌘ Command on macOS and Super on Linux. Values from the settings window are checked before they are saved: an unusable hotkey falls back to ⌥⌘ / Alt+Super.
