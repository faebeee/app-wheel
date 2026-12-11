// @vitest-environment jsdom
import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
  config = { items: structuredClone(items), hold_ms: 1000, theme: "midnight", show_open_apps: true };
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
        case "shell_context":
          return {
            displays: [{ name: "DP-1", x: 0, y: 0, width: 3840, height: 2160, scale: 1.5, current: true }],
            windows_scope: "display",
            windows: [{ app: "Finder", title: "Downloads", item_id: "a" }],
            running: ["a"],
          };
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
    expect(within(screen.getByRole("radiogroup", { name: "Wheel theme" })).getAllByRole("radio")).toHaveLength(7);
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

  it("turns showing open apps off", async () => {
    render(<Settings />);
    const toggle = await screen.findByRole("switch", { name: /Show open apps/ });
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(toggle);
    await waitFor(() => expect(config.show_open_apps).toBe(false));
  });

  it("sets the background opacity, and goes back to the theme's", async () => {
    render(<Settings />);
    const slider = (await screen.findByLabelText(/Background opacity/)) as HTMLInputElement;
    // Midnight dims to 38 %; the slider shows the theme's value until moved.
    expect(slider.value).toBe("38");
    fireEvent.change(slider, { target: { value: "70" } });
    await waitFor(() => expect(config.background_opacity).toBe(70), { timeout: 2000 });
    fireEvent.click(screen.getByRole("button", { name: "Theme default" }));
    await waitFor(() => expect(config.background_opacity).toBeNull(), { timeout: 2000 });
  });

  it("switches between holding and toggling", async () => {
    render(<Settings />);
    fireEvent.click(await screen.findByRole("radio", { name: "Press to toggle" }));
    await waitFor(() => expect(config.activation).toBe("toggle"));
    expect((screen.getByRole("slider", { name: /Hold time/ }) as HTMLInputElement).disabled).toBe(true);
  });

  it("records a new hotkey without triggering the old one", async () => {
    render(<Settings />);
    fireEvent.click(await screen.findByRole("button", { name: "Record…" }));
    await waitFor(() => expect(calls.find((c) => c.cmd === "set_recording")?.args).toEqual({ on: true }));
    fireEvent.keyDown(window, { code: "ControlLeft", key: "Control", ctrlKey: true });
    fireEvent.keyDown(window, { code: "Space", key: " ", ctrlKey: true });
    await waitFor(() => expect(config.hotkey).toEqual({ ctrl: true, alt: false, shift: false, meta: false, key: "Space" }));
    expect(calls.some((c) => c.cmd === "set_recording" && (c.args as { on: boolean }).on === false)).toBe(true);
  });

  it("records a modifier-only hotkey when the modifiers are let go", async () => {
    render(<Settings />);
    fireEvent.click(await screen.findByRole("button", { name: "Record…" }));
    fireEvent.keyDown(window, { code: "ControlLeft", ctrlKey: true });
    fireEvent.keyDown(window, { code: "ShiftLeft", ctrlKey: true, shiftKey: true });
    fireEvent.keyUp(window, { code: "ShiftLeft", ctrlKey: true });
    fireEvent.keyUp(window, { code: "ControlLeft" });
    await waitFor(() => expect(config.hotkey).toEqual({ ctrl: true, alt: false, shift: true, meta: false, key: null }));
  });

  it("refuses a hotkey that would fire while typing", async () => {
    render(<Settings />);
    // Turn the default ⌥⌘ off one by one: the last modifier can't go.
    fireEvent.click(await screen.findByRole("button", { name: /Option/ }));
    await waitFor(() => expect(config.hotkey).toEqual({ alt: false, meta: true, key: null }));
    fireEvent.click(screen.getByRole("button", { name: /Command/ }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(config.hotkey).toEqual({ alt: false, meta: true, key: null });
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
    // Settings is shown as an app with App Wheel's mark, labelled "Settings".
    expect(document.querySelector(".is-settings .logo")).toBeTruthy();
    expect(screen.getByText("Settings")).toBeTruthy();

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

  it("selects by direction anywhere on screen, far outside the wheel", async () => {
    vi.spyOn(window, "innerWidth", "get").mockReturnValue(1400);
    vi.spyOn(window, "innerHeight", "get").mockReturnValue(900);
    render(<Overlay />);
    await waitFor(() => expect(calls.some((c) => c.cmd === "wheel_items")).toBe(true));
    await act(() => emit("wheel:open", { center: { x: 700, y: 450 } }));
    await waitFor(() => expect(document.querySelectorAll(".spoke")).toHaveLength(3));
    // Near the bottom edge of the screen, straight below the centre: settings.
    fireEvent.click(document.querySelector(".screen")!, { clientX: 700, clientY: 890, button: 0 });
    expect(calls.find((c) => c.cmd === "launch")?.args).toEqual({ id: "__settings__" });
  });

  it("closes when the centre is clicked", async () => {
    vi.spyOn(window, "innerWidth", "get").mockReturnValue(1000);
    vi.spyOn(window, "innerHeight", "get").mockReturnValue(800);
    render(<Overlay />);
    await waitFor(() => expect(calls.some((c) => c.cmd === "wheel_items")).toBe(true));
    await act(() => emit("wheel:open", { center: { x: 500, y: 400 } }));
    await waitFor(() => expect(document.querySelectorAll(".spoke")).toHaveLength(3));
    fireEvent.click(document.querySelector(".screen")!, { clientX: 510, clientY: 405, button: 0 });
    expect(calls.some((c) => c.cmd === "dismiss")).toBe(true);
    expect(calls.some((c) => c.cmd === "launch")).toBe(false);
  });

  it("shows the display and its windows, and marks running items", async () => {
    // Side panels need a wide screen.
    vi.spyOn(window, "innerWidth", "get").mockReturnValue(1440);
    vi.spyOn(window, "innerHeight", "get").mockReturnValue(900);
    render(<Overlay />);
    await waitFor(() => expect(calls.some((c) => c.cmd === "wheel_items")).toBe(true));
    await act(() => emit("wheel:open", { center: null }));
    expect(await screen.findByText("Downloads")).toBeTruthy();
    expect(screen.getByText(/DP-1 · 3840×2160/)).toBeTruthy();
    expect(document.querySelectorAll(".running-dot")).toHaveLength(1);
  });

  it("opens the hovered item when the combo is released, as a click would", async () => {
    vi.spyOn(window, "innerWidth", "get").mockReturnValue(1000);
    vi.spyOn(window, "innerHeight", "get").mockReturnValue(800);
    render(<Overlay />);
    await waitFor(() => expect(calls.some((c) => c.cmd === "wheel_items")).toBe(true));
    await act(() => emit("wheel:open", { center: { x: 500, y: 400 } }));
    await waitFor(() => expect(document.querySelectorAll(".spoke")).toHaveLength(3));
    // Point straight down (settings), then let go of the keys.
    fireEvent.pointerMove(document.querySelector(".screen")!, { clientX: 500, clientY: 700 });
    await act(() => emit("wheel:release"));
    expect(calls.find((c) => c.cmd === "launch")?.args).toEqual({ id: "__settings__" });
  });

  it("closes without opening anything when released in the centre", async () => {
    vi.spyOn(window, "innerWidth", "get").mockReturnValue(1000);
    vi.spyOn(window, "innerHeight", "get").mockReturnValue(800);
    render(<Overlay />);
    await waitFor(() => expect(calls.some((c) => c.cmd === "wheel_items")).toBe(true));
    await act(() => emit("wheel:open", { center: { x: 500, y: 400 } }));
    await waitFor(() => expect(document.querySelectorAll(".spoke")).toHaveLength(3));
    await act(() => emit("wheel:release"));
    expect(calls.some((c) => c.cmd === "launch")).toBe(false);
    expect(calls.some((c) => c.cmd === "dismiss")).toBe(true);
    // There is no search box to stay open for.
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("puts other open apps on the right half and brings one to the front", async () => {
    vi.spyOn(window, "innerWidth", "get").mockReturnValue(1400);
    vi.spyOn(window, "innerHeight", "get").mockReturnValue(900);
    render(<Overlay />);
    await waitFor(() => expect(calls.some((c) => c.cmd === "wheel_items")).toBe(true));
    // Sent by the backend while the combo is held, before the shell opens.
    await act(() =>
      emit("wheel:context", {
        displays: [],
        windows_scope: "all",
        windows: [],
        running: [],
        open_apps: [{ id: "open:com.example.notes", name: "Notes", app: null }],
      }),
    );
    await act(() => emit("wheel:open", { center: { x: 700, y: 450 } }));
    await waitFor(() => expect(document.querySelectorAll(".spoke")).toHaveLength(4));
    expect(document.querySelectorAll(".item.is-open")).toHaveLength(1);
    // It was already known, so the shell didn't have to ask again.
    expect(calls.some((c) => c.cmd === "shell_context")).toBe(false);
    // Up and to the right: the open app.
    fireEvent.click(document.querySelector(".screen")!, { clientX: 700 + 430, clientY: 450 - 250, button: 0 });
    expect(calls.find((c) => c.cmd === "launch")?.args).toEqual({ id: "open:com.example.notes" });
  });

  it("selects nothing when pointing into an empty right half", async () => {
    vi.spyOn(window, "innerWidth", "get").mockReturnValue(1400);
    vi.spyOn(window, "innerHeight", "get").mockReturnValue(900);
    render(<Overlay />);
    await waitFor(() => expect(calls.some((c) => c.cmd === "wheel_items")).toBe(true));
    await act(() => emit("wheel:open", { center: { x: 700, y: 450 } }));
    await waitFor(() => expect(document.querySelectorAll(".spoke")).toHaveLength(3));
    fireEvent.click(document.querySelector(".screen")!, { clientX: 1300, clientY: 430, button: 0 });
    expect(calls.some((c) => c.cmd === "launch")).toBe(false);
  });

  it("lays the items out along an arc rising from the bottom edge", async () => {
    config.wheel_shape = "arc";
    vi.spyOn(window, "innerWidth", "get").mockReturnValue(1400);
    vi.spyOn(window, "innerHeight", "get").mockReturnValue(900);
    render(<Overlay />);
    await waitFor(() => expect(calls.some((c) => c.cmd === "get_config")).toBe(true));
    await act(() => emit("wheel:open", { center: { x: 700, y: 450 } }));
    await waitFor(() => expect(document.querySelectorAll(".spoke")).toHaveLength(3));
    expect(document.querySelector(".shell.arc")).toBeTruthy();
    expect(document.querySelectorAll(".label.side-radial")).toHaveLength(3);
    // Only a hint pill at the top: no header, side panels or footer over the desktop.
    expect(document.querySelector(".arc-pill")).toBeTruthy();
    expect(document.querySelector(".hud-top")).toBeNull();
    expect(document.querySelector(".hud-bottom")).toBeNull();
    // The hub is on the bottom edge: pointing right with nothing open selects nothing,
    fireEvent.click(document.querySelector(".screen")!, { clientX: 1360, clientY: 880, button: 0 });
    expect(calls.some((c) => c.cmd === "launch")).toBe(false);
    // far left is the last configured app,
    fireEvent.click(document.querySelector(".screen")!, { clientX: 40, clientY: 880, button: 0 });
    expect(calls.find((c) => c.cmd === "launch")?.args).toEqual({ id: "b" });
    // and straight up is settings, at the top of the arc.
    fireEvent.click(document.querySelector(".screen")!, { clientX: 700, clientY: 100, button: 0 });
    expect(calls.filter((c) => c.cmd === "launch").map((c) => c.args)).toContainEqual({ id: "__settings__" });
  });

  it("switches to the bottom arc in settings", async () => {
    render(<Settings />);
    const arc = await screen.findByRole("radio", { name: "Bottom arc" });
    fireEvent.click(arc);
    await waitFor(() => expect(config.wheel_shape).toBe("arc"), { timeout: 2000 });
  });

  it("shows only the configured apps when open apps are turned off", async () => {
    config.show_open_apps = false;
    vi.spyOn(window, "innerWidth", "get").mockReturnValue(1400);
    vi.spyOn(window, "innerHeight", "get").mockReturnValue(900);
    render(<Overlay />);
    await waitFor(() => expect(calls.some((c) => c.cmd === "get_config")).toBe(true));
    await act(() =>
      emit("wheel:context", {
        displays: [],
        windows_scope: "all",
        windows: [],
        running: [],
        open_apps: [{ id: "open:com.example.notes", name: "Notes", app: null }],
      }),
    );
    await act(() => emit("wheel:open", { center: { x: 700, y: 450 } }));
    await waitFor(() => expect(document.querySelectorAll(".spoke")).toHaveLength(3));
    expect(document.querySelectorAll(".item.is-open")).toHaveLength(0);
    expect(document.querySelector(".half-caption")).toBeNull();
    // Settings is still straight down.
    fireEvent.click(document.querySelector(".screen")!, { clientX: 700, clientY: 800, button: 0 });
    expect(calls.find((c) => c.cmd === "launch")?.args).toEqual({ id: "__settings__" });
  });
});
