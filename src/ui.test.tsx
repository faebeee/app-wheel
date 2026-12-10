// @vitest-environment jsdom
import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Config, WheelItem } from "./lib/api";
import { Overlay } from "./overlay/Overlay";
import { Settings } from "./settings/Settings";

const items: WheelItem[] = [
  { id: "a", name: "Finder", kind: "app", app: { macos: { path: "/System/Library/CoreServices/Finder.app" } } },
  { id: "b", name: "GitHub", kind: "url", url: "https://github.com/" },
];
const settingsEntry: WheelItem = { id: "__settings__", name: "App Wheel Settings", kind: "settings" };

let calls: { cmd: string; args: unknown }[];
let config: Config;

beforeEach(() => {
  calls = [];
  config = { items: structuredClone(items), hold_ms: 1000, theme: "midnight" };
  Element.prototype.scrollIntoView ??= function () {};
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    onchange: null,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  mockIPC(
    (cmd, args) => {
      calls.push({ cmd, args });
      switch (cmd) {
        case "get_config":
          return config;
        case "save_config":
          config = (args as { config: Config }).config;
          return config;
        case "wheel_items":
          return [...config.items, settingsEntry];
        case "platform_info":
          return { os: "macos", combo: "⌥ Option + ⌘ Command", notes: [] };
        case "permission":
          return { granted: true, message: "", can_request: false };
        case "plugin:autostart|is_enabled":
          return false;
        default:
          return null;
      }
    },
    { shouldMockEvents: true },
  );
});

afterEach(async () => {
  cleanup();
  // Let pending unlisten() calls run before the mocked IPC goes away.
  await new Promise((r) => setTimeout(r, 0));
  clearMocks();
});

describe("settings window", () => {
  it("lists items, the pinned settings entry and all themes", async () => {
    render(<Settings />);
    expect(await screen.findByDisplayValue("Finder")).toBeTruthy();
    expect(screen.getByDisplayValue("GitHub")).toBeTruthy();
    expect(screen.getByText("App Wheel Settings")).toBeTruthy();
    expect(screen.getAllByRole("radio")).toHaveLength(6);
  });

  it("saves the chosen theme", async () => {
    render(<Settings />);
    fireEvent.click(await screen.findByRole("radio", { name: /Neon/ }));
    await waitFor(() => expect(config.theme).toBe("neon"));
  });

  it("removes an item", async () => {
    render(<Settings />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove GitHub" }));
    await waitFor(() => expect(config.items.map((i) => i.id)).toEqual(["a"]));
  });

  it("reorders with the arrow buttons", async () => {
    render(<Settings />);
    fireEvent.click(await screen.findByRole("button", { name: "Move GitHub up" }));
    await waitFor(() => expect(config.items.map((i) => i.id)).toEqual(["b", "a"]));
  });
});

describe("wheel overlay", () => {
  it("animates in with every item plus settings, and reports when it has closed", async () => {
    render(<Overlay />);
    await waitFor(() => expect(calls.some((c) => c.cmd === "wheel_items")).toBe(true));

    await act(() => emit("wheel:open", { center: { x: 500, y: 400 } }));
    await waitFor(() => expect(document.querySelectorAll(".spoke")).toHaveLength(3));
    expect(document.querySelector(".is-settings")).toBeTruthy();

    await act(() => emit("wheel:close"));
    await waitFor(() => expect(calls.some((c) => c.cmd === "overlay_closed")).toBe(true), { timeout: 2000 });
    expect(document.querySelectorAll(".spoke")).toHaveLength(0);
  });

  it("applies the configured theme", async () => {
    config.theme = "sunset";
    render(<Overlay />);
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe("sunset"));
  });

  it("launches the settings entry when clicked", async () => {
    vi.spyOn(window, "innerWidth", "get").mockReturnValue(1000);
    vi.spyOn(window, "innerHeight", "get").mockReturnValue(800);
    render(<Overlay />);
    await waitFor(() => expect(calls.some((c) => c.cmd === "wheel_items")).toBe(true));
    await act(() => emit("wheel:open", { center: { x: 500, y: 400 } }));
    await waitFor(() => expect(document.querySelectorAll(".spoke")).toHaveLength(3));
    // The settings entry is always straight below the centre.
    const screenEl = document.querySelector(".screen")!;
    fireEvent.click(screenEl, { clientX: 500, clientY: 400 + 130, button: 0 });
    expect(calls.find((c) => c.cmd === "launch")?.args).toEqual({ id: "__settings__" });
  });
});
