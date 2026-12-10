import { listen } from "@tauri-apps/api/event";
import { disable as disableAutostart, enable as enableAutostart, isEnabled as autostartEnabled } from "@tauri-apps/plugin-autostart";
import { AnimatePresence, motion, Reorder, useDragControls } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { AddAppDialog } from "../components/AddAppDialog";
import { AddUrlDialog } from "../components/AddUrlDialog";
import { GearIcon, ItemIcon } from "../components/ItemIcon";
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
              Hold <kbd>{info.combo}</kbd> for {(config.hold_ms / 1000).toFixed(1)} s to open the wheel. Point at an item,
              then release the keys or click.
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
          </div>
        </section>
      )}

      {config && (
        <section className="card" aria-labelledby="behavior-title">
          <div className="card-inner">
            <h2 id="behavior-title">Behavior</h2>
            <label className="setting">
              <span className="label">
                Hold time
                <span className="help">How long to hold the keys before the wheel opens.</span>
              </span>
              <span className="slider">
                <input
                  type="range"
                  min={200}
                  max={3000}
                  step={50}
                  value={config.hold_ms}
                  aria-valuetext={`${(config.hold_ms / 1000).toFixed(2)} seconds`}
                  onChange={(e) => update((c) => ({ ...c, hold_ms: Number(e.target.value) }), 400)}
                />
                <output>{(config.hold_ms / 1000).toFixed(2)} s</output>
              </span>
            </label>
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
