#!/usr/bin/env bash
# Build App Wheel in release mode and install it for this system.
#
#   pnpm app:install              build and install (then start it)
#   pnpm app:install --uninstall  remove it again
#   pnpm app:install --no-start   install without starting it
#
# macOS: puts "App Wheel.app" in /Applications (or ~/Applications if that
#        isn't writable).
# Linux: puts the binary, icon and a desktop entry under ~/.local, or under
#        /usr/local with --system (uses sudo).
set -euo pipefail

cd "$(dirname "$0")/.."

APP_NAME="App Wheel"
BIN_NAME="app-wheel"
uninstall=false
start=true
system=false
for arg in "$@"; do
  case "$arg" in
    --uninstall) uninstall=true ;;
    --no-start) start=false ;;
    --system) system=true ;;
    -h | --help)
      sed -n '2,11p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      echo "Unknown option: $arg (try --help)" >&2
      exit 2
      ;;
  esac
done

say() { printf '\033[1;36m==>\033[0m %s\n' "$*"; }
need() { command -v "$1" >/dev/null 2>&1 || { echo "Missing '$1'. $2" >&2; exit 1; }; }

stop_running() {
  pkill -x "$BIN_NAME" >/dev/null 2>&1 && { say "Stopped the running App Wheel"; sleep 0.5; } || true
}

build() {
  need pnpm "Install it from https://pnpm.io (Node 20+ is required too)."
  need cargo "Install Rust from https://rustup.rs."
  [ -d node_modules ] || { say "Installing dependencies"; pnpm install --frozen-lockfile; }
  say "Building a release (this takes a few minutes the first time)"
  pnpm tauri build "$@"
}

install_macos() {
  local dest="/Applications"
  [ -w "$dest" ] || dest="$HOME/Applications"
  local target="$dest/$APP_NAME.app"

  if $uninstall; then
    stop_running
    rm -rf "$target" "$HOME/Applications/$APP_NAME.app"
    say "Removed $APP_NAME. Your settings stay in ~/Library/Application Support/dev.appwheel.app."
    return
  fi

  build --bundles app
  local built="src-tauri/target/release/bundle/macos/$APP_NAME.app"
  [ -d "$built" ] || { echo "Build finished but $built is missing." >&2; exit 1; }

  stop_running
  mkdir -p "$dest"
  rm -rf "$target"
  cp -R "$built" "$target"
  # A locally built app has no quarantine flag, but clear it in case it was copied in.
  xattr -dr com.apple.quarantine "$target" 2>/dev/null || true
  say "Installed $target"

  cat <<MSG

  App Wheel needs Input Monitoring to see your hotkey: allow it in
  System Settings > Privacy & Security > Input Monitoring, then restart it.
  Unsigned builds get a new signature on every build, so after reinstalling
  you may have to allow it again (sign with APPLE_SIGNING_IDENTITY to avoid this).
  Turn on "Launch at login" in App Wheel's settings to start it automatically.
MSG

  if $start; then
    open "$target"
    say "Started App Wheel"
  fi
}

install_linux() {
  local prefix="$HOME/.local" sudo=""
  if $system; then
    prefix="/usr/local"
    sudo="sudo"
  fi
  local bin="$prefix/bin/$BIN_NAME"
  local desktop="$prefix/share/applications/$BIN_NAME.desktop"
  local icon="$prefix/share/icons/hicolor/128x128/apps/$BIN_NAME.png"

  if $uninstall; then
    stop_running
    $sudo rm -f "$bin" "$desktop" "$icon"
    say "Removed $APP_NAME from $prefix. Your settings stay in ~/.config/dev.appwheel.app."
    return
  fi

  build --no-bundle
  local built="src-tauri/target/release/$BIN_NAME"
  [ -x "$built" ] || { echo "Build finished but $built is missing." >&2; exit 1; }

  stop_running
  $sudo install -Dm755 "$built" "$bin"
  $sudo install -Dm644 src-tauri/icons/128x128.png "$icon"
  $sudo mkdir -p "$(dirname "$desktop")"
  $sudo tee "$desktop" >/dev/null <<DESKTOP
[Desktop Entry]
Type=Application
Name=$APP_NAME
Comment=Hold a hotkey to open a radial app launcher
Exec=$bin
Icon=$BIN_NAME
Terminal=false
Categories=Utility;
DESKTOP
  command -v update-desktop-database >/dev/null 2>&1 && $sudo update-desktop-database -q "$(dirname "$desktop")" || true
  say "Installed $bin"

  case ":$PATH:" in
    *":$prefix/bin:"*) ;;
    *) echo "  Note: $prefix/bin is not on your PATH." ;;
  esac
  if ! id -nG | tr ' ' '\n' | grep -qx input; then
    cat <<MSG

  App Wheel reads the keyboard from /dev/input, so your user must be in the
  input group:  sudo usermod -aG input \$USER   (then log out and back in)
MSG
  fi
  cat <<MSG

  To start it at login, add to your compositor config:
    Hyprland:  exec-once = $bin
    Sway:      exec $bin
MSG

  if $start; then
    nohup "$bin" >/dev/null 2>&1 &
    disown || true
    say "Started App Wheel"
  fi
}

case "$(uname -s)" in
  Darwin) install_macos ;;
  Linux) install_linux ;;
  *)
    echo "App Wheel runs on macOS and Linux only." >&2
    exit 1
    ;;
esac
