import { invoke } from "@tauri-apps/api/core";
import type { Activation, Hotkey } from "./hotkey";

export interface MacApp {
  bundle_id?: string;
  path: string;
}
export interface LinuxApp {
  desktop_id: string;
}
export interface AppRef {
  macos?: MacApp;
  linux?: LinuxApp;
}

export interface WheelItem {
  id: string;
  name: string;
  kind: "app" | "url" | "settings";
  url?: string;
  app?: AppRef;
}

/** "wheel": full screen, items all around; "arc": a half circle rising from the bottom edge. */
export type WheelShape = "wheel" | "arc";

export interface Config {
  items: WheelItem[];
  hold_ms: number;
  theme: string;
  /** The keys that open the shell; missing: ⌥⌘ / Alt+Super. */
  hotkey?: Hotkey;
  /** Hold the hotkey (release opens the hovered item) or press it to toggle; missing: hold. */
  activation?: Activation;
  /** How much the shell dims the screen, 0–100 %; null or missing: the theme's own level. */
  background_opacity?: number | null;
  /** Show other open apps on the wheel's right half; off shows only the configured apps. */
  show_open_apps: boolean;
  /** Full-screen wheel or bottom arc; missing: wheel. */
  wheel_shape?: WheelShape;
  /** Config format version; kept as-is by the UI. */
  version?: number;
}

export interface CatalogApp {
  name: string;
  detail: string;
  app: AppRef;
}

export interface Permission {
  granted: boolean;
  message: string;
  can_request: boolean;
}

export interface PlatformInfo {
  os: "macos" | "linux";
  combo: string;
  notes: string[];
}

export interface Point {
  x: number;
  y: number;
}

/** A monitor, in physical pixels of the desktop's global space. */
export interface DisplayInfo {
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  scale: number;
  /** The display the shell is open on. */
  current: boolean;
}

export interface ShellWindow {
  /** App name as the system reports it. */
  app: string;
  /** Window title; empty when the system doesn't share it. */
  title: string;
  /** The wheel item this window belongs to, if any. */
  item_id: string | null;
}

/** An open app that isn't one of the configured items; shown on the wheel's right half. */
export interface OpenApp {
  /** Starts with "open:"; launching it brings the app to the front. */
  id: string;
  name: string;
  app: AppRef | null;
}

/** What the shell shows in and around the wheel. Sent while the combo is held, or fetched on open. */
export interface ShellContext {
  displays: DisplayInfo[];
  /** "display": windows on the current display; "all": open apps anywhere (macOS). */
  windows_scope: "display" | "all";
  windows: ShellWindow[];
  /** Ids of wheel items that are running. */
  running: string[];
  /** Open apps not on the wheel, in launch order. */
  open_apps: OpenApp[];
}

export const MAX_ITEMS = 12;

export const api = {
  getConfig: () => invoke<Config>("get_config"),
  saveConfig: (config: Config) => invoke<Config>("save_config", { config }),
  wheelItems: () => invoke<WheelItem[]>("wheel_items"),
  appIcon: (appRef: AppRef) => invoke<string | null>("app_icon", { appRef }),
  listApps: () => invoke<CatalogApp[]>("list_apps"),
  setHover: (id: string | null) => invoke<void>("set_hover", { id }),
  launch: (id: string) => invoke<void>("launch", { id }),
  dismiss: () => invoke<void>("dismiss"),
  overlayClosed: () => invoke<void>("overlay_closed"),
  testItem: (id: string) => invoke<void>("test_item", { id }),
  permission: () => invoke<Permission>("permission"),
  requestPermission: () => invoke<void>("request_permission"),
  platformInfo: () => invoke<PlatformInfo>("platform_info"),
  shellContext: () => invoke<ShellContext | null>("shell_context"),
  /** While on, key presses don't reach the hotkey (Settings is recording a new one). */
  setRecording: (on: boolean) => invoke<void>("set_recording", { on }),
};

/** Whether an item works on the OS we're running on. */
export function availableOn(item: WheelItem, os: PlatformInfo["os"]): boolean {
  if (item.kind === "settings") return true;
  if (item.kind === "url") return !!item.url;
  return os === "macos" ? !!item.app?.macos : !!item.app?.linux;
}

const iconCache = new Map<string, Promise<string | null>>();
/** Icons that have finished loading, readable synchronously so a remounted icon never flashes its fallback. */
const resolvedIcons = new Map<string, string | null>();

/** The icon if it has already loaded; undefined while unknown. */
export function cachedIcon(appRef: AppRef | undefined): string | null | undefined {
  return appRef ? resolvedIcons.get(JSON.stringify(appRef)) : null;
}

/** Icon data URL for an app (cached); null for URLs or when none is found. */
export function iconFor(appRef: AppRef | undefined): Promise<string | null> {
  if (!appRef) return Promise.resolve(null);
  const key = JSON.stringify(appRef);
  let hit = iconCache.get(key);
  if (!hit) {
    hit = api.appIcon(appRef).then(
      (url) => {
        resolvedIcons.set(key, url ?? null);
        return url ?? null;
      },
      () => null,
    );
    iconCache.set(key, hit);
  }
  return hit;
}

/** Accept "example.com" as https://example.com; reject anything that isn't a URL. */
export function normalizeUrl(input: string): string | null {
  const text = input.trim();
  if (!text) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`;
  try {
    const url = new URL(withScheme);
    if ((url.protocol === "http:" || url.protocol === "https:") && !url.hostname.includes(".") && url.hostname !== "localhost") {
      return null;
    }
    return url.href;
  } catch {
    return null;
  }
}
