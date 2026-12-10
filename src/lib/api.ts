import { invoke } from "@tauri-apps/api/core";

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

export interface Config {
  items: WheelItem[];
  hold_ms: number;
  theme: string;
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
};

/** Whether an item works on the OS we're running on. */
export function availableOn(item: WheelItem, os: PlatformInfo["os"]): boolean {
  if (item.kind === "settings") return true;
  if (item.kind === "url") return !!item.url;
  return os === "macos" ? !!item.app?.macos : !!item.app?.linux;
}

const iconCache = new Map<string, Promise<string | null>>();

/** Icon data URL for an app (cached); null for URLs or when none is found. */
export function iconFor(appRef: AppRef | undefined): Promise<string | null> {
  if (!appRef) return Promise.resolve(null);
  const key = JSON.stringify(appRef);
  let hit = iconCache.get(key);
  if (!hit) {
    hit = api.appIcon(appRef).catch(() => null);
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
