import { listen } from "@tauri-apps/api/event";
import { disable as disableAutostart, enable as enableAutostart, isEnabled as autostartEnabled } from "@tauri-apps/plugin-autostart";
import { AnimatePresence, motion, Reorder, useDragControls } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { AddAppDialog } from "../components/AddAppDialog";
import { AddUrlDialog } from "../components/AddUrlDialog";
import { GearIcon, ItemIcon } from "../components/ItemIcon";
import {
  DEFAULT_HOTKEY,
  KEY_NAMES,
  MODIFIERS,
  formatHotkey,
  hotkeyParts,
  hotkeyProblem,
  keyFromCode,
  keyLabel,
  modifierLabel,
  type Activation,
  type Hotkey,
} from "../lib/hotkey";
import { scrimOpacity, themeById } from "../lib/themes";
import { ThemePicker } from "./ThemePicker";
import {
  MAX_ITEMS,
  api,
  availableOn,
  type CatalogApp,
  type Config,
  type Permission,
  type PlatformInfo,
  type WheelItem,
  type WheelShape,
} from "../lib/api";

export function Settings() {
  const [config, setConfig] = useState<Config | null>(null);
  const configRef = useRef<Config | null>(null);
  const [info, setInfo] = useState<PlatformInfo | null>(null);
  const [permission, setPermission] = useState<Permission | null>(null);
  const [autostart, setAutostart] = useState(false);
  const [status, setStatus] = useState("");
  const [toast, setToast] = useState("");
  const [announcement, setAnnouncement] = useState("");
  const [dialog, setDialog] = useState<"app" | "url" | null>(null);
  const listRef = useRef<HTMLOListElement>(null);

  // --- persistence ------------------------------------------------------------

  const saveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const save = useCallback((delay: number) => {
    clearTimeout(saveTimer.current);
    setStatus("Saving…");
    saveTimer.current = setTimeout(async () => {
      if (!configRef.current) return;
      try {
        const saved = await api.saveConfig(configRef.current);
        configRef.current = { ...saved, items: configRef.current.items };
        setStatus("Saved");
      } catch (e) {
        setStatus("");
        showToast(`Could not save: ${e}`);
      }
    }, delay);
  }, []);

  /** Change the config; `delay` is how long to wait before saving (null: don't save yet). */
  const update = useCallback(
    (change: (c: Config) => Config, delay: number | null = 0) => {
      if (!configRef.current) return;
      const next = change(configRef.current);
      configRef.current = next;
      setConfig(next);
      if (delay !== null) save(delay);
    },
    [save],
  );

  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  function showToast(text: string) {
    setToast(text);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 6000);
  }

  function announce(text: string) {
    // Clear first and wait a moment so screen readers read repeated messages.
    setAnnouncement("");
    setTimeout(() => setAnnouncement(text), 500);
  }

  // --- editing ----------------------------------------------------------------

  const items = config?.items ?? [];
  const full = items.length >= MAX_ITEMS;

  const addApp = (app: CatalogApp) =>
    update((c) => ({ ...c, items: [...c.items, { id: crypto.randomUUID(), name: app.name, kind: "app", app: app.app }] }));

  const addUrl = (name: string, url: string) =>
    update((c) => ({ ...c, items: [...c.items, { id: crypto.randomUUID(), name, kind: "url", url }] }));

  const remove = (item: WheelItem) => {
    update((c) => ({ ...c, items: c.items.filter((i) => i.id !== item.id) }));
    announce(`${item.name} removed.`);
  };

  const rename = (id: string, name: string) =>
    update((c) => ({ ...c, items: c.items.map((i) => (i.id === id ? { ...i, name } : i)) }), 600);

  const move = (from: number, to: number, focusClass?: string) => {
    if (to < 0 || to >= items.length) return;
    const item = items[from];
    update((c) => {
      const next = [...c.items];
      next.splice(to, 0, ...next.splice(from, 1));
      return { ...c, items: next };
    });
    announce(`${item.name} moved to position ${to + 1} of ${items.length}.`);
    if (focusClass) {
      requestAnimationFrame(() => {
        const row = listRef.current?.querySelector<HTMLElement>(`[data-id="${item.id}"]`);
        const target =
          row?.querySelector<HTMLButtonElement>(`.${focusClass}:not(:disabled)`) ??
          row?.querySelector<HTMLButtonElement>(".move:not(:disabled)");
        row?.scrollIntoView({ block: "nearest" });
        target?.focus({ preventScroll: true });
      });
    }
  };

  // --- options ----------------------------------------------------------------

  async function toggleAutostart() {
    try {
      if (autostart) await disableAutostart();
      else await enableAutostart();
      setAutostart(await autostartEnabled());
    } catch (e) {
      showToast(`Could not change launch at login: ${e}`);
    }
  }

  const refreshPermission = useCallback(() => api.permission().then(setPermission), []);

  useEffect(() => {
    api.getConfig().then((c) => {
      configRef.current = c;
      setConfig(c);
    });
    api.platformInfo().then(setInfo);
    refreshPermission();
    autostartEnabled().then(setAutostart).catch(() => {});

    window.addEventListener("focus", refreshPermission);
    const unlisten = [listen<string>("wheel:error", ({ payload }) => showToast(payload))];
    return () => {
      window.removeEventListener("focus", refreshPermission);
      unlisten.forEach((p) => p.then((f) => f()));
    };
  }, [refreshPermission]);

  return (
    <main>
      <header className="page-header">
        <div>
          <h1>App Wheel</h1>
          {info && config && (
            <p className="lede">
              {(config.activation ?? "hold") === "hold" ? (
                <>
                  Hold <kbd>{formatHotkey(config.hotkey, info.os)}</kbd> for {(config.hold_ms / 1000).toFixed(1)} s to
                  open the shell. Point at an item, then let go of the keys or click.
                </>
              ) : (
                <>
                  Press <kbd>{formatHotkey(config.hotkey, info.os)}</kbd> to open the shell. Point at an item and click
                  it; Esc or the hotkey again closes the shell.
                </>
              )}
            </p>
          )}
        </div>
        <span className="status" aria-live="polite">
          {status}
        </span>
      </header>

      <AnimatePresence initial={false}>
        {permission && !permission.granted && (
          <motion.section
            key="permission"
            className="card warning"
            aria-labelledby="perm-title"
            initial={{ opacity: 0, height: 0, marginBottom: 0 }}
            animate={{ opacity: 1, height: "auto", marginBottom: 16 }}
            exit={{ opacity: 0, height: 0, marginBottom: 0 }}
            style={{ overflow: "hidden" }}
          >
            <div className="card-inner">
              <h2 id="perm-title">The wheel can't see your keyboard yet</h2>
              <p>{permission.message}</p>
              <div className="row">
                {permission.can_request && (
                  <button className="primary" onClick={() => api.requestPermission()}>
                    Grant access
                  </button>
                )}
                <button className="secondary" onClick={refreshPermission}>
                  Check again
                </button>
              </div>
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      <section className="card" aria-labelledby="items-title">
        <div className="card-inner">
          <div className="section-head">
            <h2 id="items-title">Wheel items</h2>
            {config && (
              <span className="count">
                {items.length} of {MAX_ITEMS}
              </span>
            )}
          </div>
          <p className="help">Items run clockwise from the top of the wheel; the settings entry always sits at the bottom. Drag the handle or use the arrows to reorder.</p>

          {config && (
            <>
              <Reorder.Group
                as="ol"
                axis="y"
                className="items"
                ref={listRef}
                values={items}
                onReorder={(next: WheelItem[]) => update((c) => ({ ...c, items: next }), null)}
              >
                <AnimatePresence initial={false}>
                  {items.map((item, i) => (
                    <ItemRow
                      key={item.id}
                      item={item}
                      index={i}
                      count={items.length}
                      usable={info ? availableOn(item, info.os) : true}
                      otherOs={info?.os === "macos" ? "Linux" : "macOS"}
                      onRename={(name) => rename(item.id, name)}
                      onMove={move}
                      onRemove={() => remove(item)}
                      onDragEnd={() => {
                        save(0);
                        announce(`${item.name} moved.`);
                      }}
                    />
                  ))}
                </AnimatePresence>
              </Reorder.Group>

              <div className="pinned-row">
                <span className="pin" aria-hidden="true">
                  <svg viewBox="0 0 16 16" fill="currentColor">
                    <path d="M10.5 1.5l4 4-2 1-2.5 2.5.5 3-1.5 1.5-3-3-3.5 3.5-.5-.5L5.5 10l-3-3L4 5.5l3 .5L9.5 3.5z" />
                  </svg>
                </span>
                <span className="item-icon-wrap">
                  <span className="settings-glyph">
                    <GearIcon />
                  </span>
                </span>
                <div className="fields">
                  <span className="pinned-name">App Wheel Settings</span>
                  <span className="detail">Always at the bottom of the wheel. Opens this window.</span>
                </div>
              </div>

              {items.length === 0 && <p className="empty">Add an app or a website to get started.</p>}

              <div className="row">
                <button className="primary" disabled={full} onClick={() => setDialog("app")}>
                  Add app
                </button>
                <button className="secondary" disabled={full} onClick={() => setDialog("url")}>
                  Add website
                </button>
                {full && <span className="help inline">The wheel holds up to {MAX_ITEMS} items.</span>}
              </div>
            </>
          )}
        </div>
      </section>

      {config && (
        <section className="card" aria-labelledby="look-title">
          <div className="card-inner">
            <h2 id="look-title">Appearance</h2>
            <p className="help">Pick how the wheel looks. The change shows the next time you open it.</p>
            <ThemePicker value={config.theme} onChange={(theme) => update((c) => ({ ...c, theme }))} />
            <BackgroundOpacity config={config} onChange={(value) => update((c) => ({ ...c, background_opacity: value }), 300)} />
          </div>
        </section>
      )}

      {config && (
        <section className="card" aria-labelledby="behavior-title">
          <div className="card-inner">
            <h2 id="behavior-title">Behavior</h2>
            <HotkeySetting
              value={config.hotkey ?? DEFAULT_HOTKEY}
              os={info?.os ?? "macos"}
              onChange={(hotkey) => update((c) => ({ ...c, hotkey }))}
            />
            <ActivationSetting
              value={config.activation ?? "hold"}
              onChange={(activation) => update((c) => ({ ...c, activation }))}
            />
            <label className={`setting${(config.activation ?? "hold") === "toggle" ? " disabled" : ""}`}>
              <span className="label">
                Hold time
                <span className="help">
                  {(config.activation ?? "hold") === "toggle"
                    ? "Only used when the hotkey is held."
                    : "How long to hold the keys before the shell opens."}
                </span>
              </span>
              <span className="slider">
                <input
                  type="range"
                  min={200}
                  max={3000}
                  step={50}
                  value={config.hold_ms}
                  disabled={(config.activation ?? "hold") === "toggle"}
                  aria-valuetext={`${(config.hold_ms / 1000).toFixed(2)} seconds`}
                  onChange={(e) => update((c) => ({ ...c, hold_ms: Number(e.target.value) }), 400)}
                />
                <output>{(config.hold_ms / 1000).toFixed(2)} s</output>
              </span>
            </label>
            <ShapeSetting
              value={config.wheel_shape ?? "wheel"}
              onChange={(wheel_shape) => update((c) => ({ ...c, wheel_shape }))}
            />
            <div className="setting">
              <span className="label" id="open-apps-label">
                Show open apps
                <span className="help" id="open-apps-help">
                  Put your other open apps on the right half of the wheel, so you can switch to them. Off: only the apps
                  above, around the whole wheel.
                </span>
              </span>
              <button
                className="switch"
                role="switch"
                aria-checked={config.show_open_apps}
                aria-labelledby="open-apps-label"
                aria-describedby="open-apps-help"
                onClick={() => update((c) => ({ ...c, show_open_apps: !c.show_open_apps }))}
              >
                <motion.span layout transition={{ type: "spring", stiffness: 700, damping: 35 }} />
              </button>
            </div>
            <div className="setting">
              <span className="label" id="autostart-label">
                Launch at login
                <span className="help">Start App Wheel when you log in.</span>
              </span>
              <button
                className="switch"
                role="switch"
                aria-checked={autostart}
                aria-labelledby="autostart-label"
                onClick={toggleAutostart}
              >
                <motion.span layout transition={{ type: "spring", stiffness: 700, damping: 35 }} />
              </button>
            </div>
            {info?.notes.map((note) => (
              <p className="note" key={note}>
                {note}
              </p>
            ))}
          </div>
        </section>
      )}

      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
      <AnimatePresence>
        {toast && (
          <motion.div
            key={toast}
            className="toast"
            role="alert"
            initial={{ opacity: 0, y: 16, x: "-50%" }}
            animate={{ opacity: 1, y: 0, x: "-50%" }}
            exit={{ opacity: 0, y: 16, x: "-50%" }}
          >
            {toast}
          </motion.div>
        )}
      </AnimatePresence>

      <AddAppDialog open={dialog === "app"} onClose={() => setDialog(null)} onPick={addApp} />
      <AddUrlDialog open={dialog === "url"} onClose={() => setDialog(null)} onAdd={addUrl} />
    </main>
  );
}

interface RowProps {
  item: WheelItem;
  index: number;
  count: number;
  usable: boolean;
  otherOs: string;
  onRename: (name: string) => void;
  onMove: (from: number, to: number, focusClass?: string) => void;
  onRemove: () => void;
  onDragEnd: () => void;
}

function ItemRow({ item, index, count, usable, otherOs, onRename, onMove, onRemove, onDragEnd }: RowProps) {
  const controls = useDragControls();
  const [dragging, setDragging] = useState(false);

  return (
    <Reorder.Item
      value={item}
      data-id={item.id}
      className={`${dragging ? "lifted" : ""}${usable ? "" : " unavailable"}`}
      dragListener={false}
      dragControls={controls}
      onDragStart={() => setDragging(true)}
      onDragEnd={() => {
        setDragging(false);
        onDragEnd();
      }}
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0, scale: dragging ? 1.02 : 1 }}
      exit={{ opacity: 0, x: -24, transition: { duration: 0.16 } }}
    >
      <button
        className="handle"
        aria-label={`Drag to reorder ${item.name}`}
        tabIndex={-1}
        onPointerDown={(e) => {
          if (e.button === 0) controls.start(e);
        }}
      >
        <svg viewBox="0 0 10 16" aria-hidden="true">
          {[3, 8, 13].flatMap((y) => [3, 7].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.4" />))}
        </svg>
      </button>
      <span className="pos" aria-hidden="true">
        {index + 1}
      </span>
      <ItemIcon item={item} size={34} />
      <div className="fields">
        <input
          className="name"
          type="text"
          value={item.name}
          aria-label={`Name of item ${index + 1}`}
          onChange={(e) => onRename(e.target.value)}
        />
        <span className="detail">
          {item.kind === "url"
            ? item.url
            : !usable
              ? `Only on ${otherOs}`
              : (item.app?.macos?.path ?? item.app?.linux?.desktop_id)}
        </span>
      </div>
      <div className="actions">
        <button
          className="icon-btn move move-up"
          aria-label={`Move ${item.name} up`}
          disabled={index === 0}
          onClick={() => onMove(index, index - 1, "move-up")}
        >
          ↑
        </button>
        <button
          className="icon-btn move move-down"
          aria-label={`Move ${item.name} down`}
          disabled={index === count - 1}
          onClick={() => onMove(index, index + 1, "move-down")}
        >
          ↓
        </button>
        <button className="secondary small" disabled={!usable} onClick={() => api.testItem(item.id)}>
          Test
        </button>
        <button className="icon-btn danger" aria-label={`Remove ${item.name}`} onClick={onRemove}>
          ✕
        </button>
      </div>
    </Reorder.Item>
  );
}

/** How much the shell dims the screen behind it. Until it is moved, the theme decides. */
function BackgroundOpacity({ config, onChange }: { config: Config; onChange: (value: number | null) => void }) {
  const themeDefault = Math.round(scrimOpacity(themeById(config.theme)) * 100);
  const custom = config.background_opacity ?? null;
  const value = custom ?? themeDefault;
  return (
    <div className="setting opacity-setting">
      <label className="label" htmlFor="background-opacity">
        Background opacity
        <span className="help">
          {custom === null
            ? `How much the screen behind the shell is dimmed. Using the theme's ${themeDefault} %.`
            : "How much the screen behind the shell is dimmed. 0 % leaves it fully visible."}
        </span>
      </label>
      <span className="slider">
        <input
          id="background-opacity"
          type="range"
          min={0}
          max={100}
          step={1}
          value={value}
          aria-valuetext={`${value} percent`}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        <output htmlFor="background-opacity">{value} %</output>
        {custom !== null && (
          <button className="secondary small" onClick={() => onChange(null)}>
            Theme default
          </button>
        )}
      </span>
    </div>
  );
}

type Mods = Required<Pick<Hotkey, "ctrl" | "alt" | "shift" | "meta">>;
const modsOf = (e: KeyboardEvent): Mods => ({ ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey, meta: e.metaKey });
const anyMod = (m: Mods) => m.ctrl || m.alt || m.shift || m.meta;

/**
 * The hotkey: press "Record" and then the keys, or set the modifiers and the
 * key by hand (some desktops grab Super combos before the window sees them).
 */
function HotkeySetting({ value, os, onChange }: { value: Hotkey; os: string; onChange: (h: Hotkey) => void }) {
  const [recording, setRecording] = useState(false);
  const [live, setLive] = useState<Mods | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const peak = useRef<Mods>({ ctrl: false, alt: false, shift: false, meta: false });

  const commit = useCallback(
    (h: Hotkey) => {
      const why = hotkeyProblem(h);
      setProblem(why);
      if (!why) onChange(h);
    },
    [onChange],
  );

  useEffect(() => {
    if (!recording) return;
    // Pressing keys here must not open the shell (or reach the old hotkey).
    api.setRecording(true);
    peak.current = { ctrl: false, alt: false, shift: false, meta: false };
    const stop = () => {
      setRecording(false);
      setLive(null);
    };
    const onDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      const mods = modsOf(e);
      const key = keyFromCode(e.code);
      if (key === "Escape" && !anyMod(mods)) return stop();
      if (key === null) {
        peak.current = {
          ctrl: peak.current.ctrl || mods.ctrl,
          alt: peak.current.alt || mods.alt,
          shift: peak.current.shift || mods.shift,
          meta: peak.current.meta || mods.meta,
        };
        setLive(mods);
        return;
      }
      if (key === undefined) {
        setProblem("That key can't be used.");
        return;
      }
      commit({ ...mods, key });
      stop();
    };
    const onUp = (e: KeyboardEvent) => {
      e.preventDefault();
      const mods = modsOf(e);
      setLive(mods);
      // All modifiers let go without a key: a modifier-only hotkey.
      if (!anyMod(mods) && anyMod(peak.current)) {
        commit({ ...peak.current, key: null });
        stop();
      }
    };
    window.addEventListener("keydown", onDown, true);
    window.addEventListener("keyup", onUp, true);
    return () => {
      window.removeEventListener("keydown", onDown, true);
      window.removeEventListener("keyup", onUp, true);
      api.setRecording(false);
    };
  }, [recording, commit]);

  const shown = recording ? hotkeyParts({ ...(live ?? {}), key: null }, os) : hotkeyParts(value, os);

  return (
    <div className="setting hotkey-setting">
      <span className="label" id="hotkey-label">
        Hotkey
        <span className="help" id="hotkey-help">
          {recording
            ? "Press the new combination now. Modifiers alone (like ⌥⌘) work too. Esc cancels."
            : "The keys that open the shell. A combination with a key, like Alt + Space, works best for toggling."}
        </span>
        {problem && (
          <span className="field-error" role="alert">
            {problem}
          </span>
        )}
      </span>
      <span className="hotkey-edit">
        <span className={`hotkey-keys${recording ? " recording" : ""}`} aria-live="polite" aria-labelledby="hotkey-label">
          {shown.length ? shown.map((p) => <kbd key={p}>{p}</kbd>) : <span className="help">Waiting for keys…</span>}
        </span>
        <span className="hotkey-manual" role="group" aria-label="Hotkey modifiers and key">
          {MODIFIERS.map((m) => (
            <button
              key={m}
              type="button"
              className={`chip${value[m] ? " on" : ""}`}
              aria-pressed={!!value[m]}
              disabled={recording}
              onClick={() => commit({ ...value, [m]: !value[m] })}
            >
              {modifierLabel(m, os)}
            </button>
          ))}
          <select
            aria-label="Key"
            value={value.key ?? ""}
            disabled={recording}
            onChange={(e) => commit({ ...value, key: e.target.value || null })}
          >
            <option value="">No key (modifiers only)</option>
            {KEY_NAMES.map((k) => (
              <option key={k} value={k}>
                {keyLabel(k)}
              </option>
            ))}
          </select>
          <button type="button" className="secondary small" onClick={() => (setProblem(null), setRecording((r) => !r))}>
            {recording ? "Cancel" : "Record…"}
          </button>
        </span>
      </span>
    </div>
  );
}

/** Hold the hotkey while choosing, or press it once to toggle the shell. */
function ActivationSetting({ value, onChange }: { value: Activation; onChange: (a: Activation) => void }) {
  const options: { id: Activation; name: string; help: string }[] = [
    { id: "hold", name: "Hold", help: "Hold the hotkey to show the shell; let go over an item to open it." },
    { id: "toggle", name: "Press to toggle", help: "Press once to open; click an item to open it. Esc or the hotkey again closes." },
  ];
  return (
    <div className="setting">
      <span className="label" id="activation-label">
        Opening
        <span className="help">{options.find((o) => o.id === value)?.help}</span>
      </span>
      <span className="segmented" role="radiogroup" aria-labelledby="activation-label">
        {options.map((o) => (
          <label key={o.id} className={value === o.id ? "on" : ""}>
            <input type="radio" name="activation" value={o.id} checked={value === o.id} onChange={() => onChange(o.id)} className="sr-only" />
            {o.name}
          </label>
        ))}
      </span>
    </div>
  );
}

/** Items around the whole wheel, or along its bottom half. */
function ShapeSetting({ value, onChange }: { value: WheelShape; onChange: (s: WheelShape) => void }) {
  const options: { id: WheelShape; name: string; help: string }[] = [
    { id: "wheel", name: "Wheel", help: "Items all around the wheel, Settings at the bottom." },
    {
      id: "arc",
      name: "Bottom arc",
      help: "A half circle rising from the bottom of the screen; the desktop above stays in view. Settings at the top.",
    },
  ];
  return (
    <div className="setting">
      <span className="label" id="shape-label">
        Shape
        <span className="help">{options.find((o) => o.id === value)?.help}</span>
      </span>
      <span className="segmented" role="radiogroup" aria-labelledby="shape-label">
        {options.map((o) => (
          <label key={o.id} className={value === o.id ? "on" : ""}>
            <input type="radio" name="wheel-shape" value={o.id} checked={value === o.id} onChange={() => onChange(o.id)} className="sr-only" />
            {o.name}
          </label>
        ))}
      </span>
    </div>
  );
}
