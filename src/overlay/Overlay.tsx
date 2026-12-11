import { listen } from "@tauri-apps/api/event";
import { AnimatePresence, motion, type Variants } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ItemIcon } from "../components/ItemIcon";
import { GpuBackdrop, gpuBackdropSupported, type BeamTarget } from "./GpuBackdrop";
import { api, iconFor, type DisplayInfo, type OpenApp, type Point, type ShellContext, type WheelItem, type WheelShape } from "../lib/api";

/** Ids of open apps (not configured items) start with this; see the backend's OPEN_PREFIX. */
const OPEN_PREFIX = "open:";
const isOpenApp = (item: WheelItem) => item.id.startsWith(OPEN_PREFIX);
import {
  aimAngle,
  arcLayout,
  arcSlots,
  fullSlots,
  nearestRotation,
  pickSlot,
  radialLabelStyle,
  slotPosition,
  splitLayout,
  splitSlots,
  wedgePath,
  type Slot,
} from "../lib/geometry";
import { formatHotkey, type Activation, type Hotkey } from "../lib/hotkey";
import { applyTheme, themeById } from "../lib/themes";

/** Stiff and well damped: items reach their place in ~200 ms with a hint of overshoot. */
const spring = { type: "spring", stiffness: 760, damping: 40, mass: 0.7 } as const;
/** Gap between items popping in; the last of 25 starts ~200 ms after the first. */
const STAGGER = 0.008;

/** Pointer travel needed before aiming starts, so a mouse that hasn't moved selects nothing. */
const AIM_SLACK = 24;
const MAX_WINDOW_ROWS = 7;
/** Most open apps shown on the right half; the rest are left out. */
const MAX_OPEN_APPS = 12;
/** Widest item label beside the wheel. */
const LABEL_WIDTH = 120;
/** Room a side panel needs between the screen edge and the wheel's labels. */
const PANEL_ROOM = 56 + 240 + 20;

type Exit = "launch" | "dismiss";

/** The whole shell zooms in out of the screen, and away again on close. */
const shellVariants: Variants = {
  hidden: { opacity: 0, scale: 1.06 },
  shown: { opacity: 1, scale: 1, transition: { duration: 0.14, ease: [0.2, 0.8, 0.2, 1] } },
  exit: (kind: Exit) =>
    kind === "launch"
      ? { opacity: 0, scale: 1.04, transition: { duration: 0.16, ease: "easeIn" } }
      : { opacity: 0, scale: 0.98, transition: { duration: 0.12, ease: "easeIn" } },
};

const popVariants: Variants = {
  hidden: { scale: 0.3, opacity: 0 },
  shown: { scale: 1, opacity: 1, transition: spring },
};

const panelVariants: Variants = {
  hidden: { opacity: 0, y: 8 },
  shown: (delay: number) => ({ opacity: 1, y: 0, transition: { duration: 0.18, delay: delay / 3, ease: "easeOut" } }),
};

/**
 * The wheel's contents, clockwise from the top: open apps down the right half,
 * settings at the bottom, then the configured apps up the left half (listed
 * top-down on screen). Configured apps never move; open ones only fill the right.
 * Without open apps (turned off in settings) the configured apps go around the
 * whole wheel instead.
 *
 * As a bottom arc (`shape` "arc") the same halves fill the lower half only:
 * configured apps from 9 o'clock down to settings at 6, open apps on to 3.
 * Without open apps the configured apps fill both quarters, left to right.
 */
function buildWheel(items: WheelItem[], openApps: OpenApp[], showOpenApps: boolean, shape: WheelShape) {
  const configured = items.filter((i) => i.kind !== "settings");
  const settings = items.find((i) => i.kind === "settings");
  if (shape === "arc") {
    const open: WheelItem[] = showOpenApps
      ? openApps.slice(0, MAX_OPEN_APPS).map((o) => ({ id: o.id, name: o.name, kind: "app", app: o.app ?? undefined }))
      : [];
    const left = showOpenApps ? configured : configured.slice(0, Math.ceil(configured.length / 2));
    const right = showOpenApps ? open : configured.slice(left.length);
    const geo = arcSlots(left.length, right.length, !!settings);
    const entries: { item: WheelItem; slot: Slot }[] = [
      ...left.map((item, j) => ({ item, slot: geo.left[j] })),
      ...(settings && geo.settings ? [{ item: settings, slot: geo.settings }] : []),
      ...right.map((item, i) => ({ item, slot: geo.right[i] })),
    ];
    return {
      wheel: entries.map((e) => e.item),
      slots: entries.map((e) => e.slot),
      perSide: Math.max(left.length, right.length),
      hasSettings: !!settings,
      split: showOpenApps,
    };
  }
  if (!showOpenApps) {
    const geo = fullSlots(configured.length, !!settings);
    const entries = [
      ...configured.map((item, i) => ({ item, slot: geo.items[i] })),
      ...(settings && geo.settings ? [{ item: settings, slot: geo.settings }] : []),
    ].sort((a, b) => a.slot.angle - b.slot.angle);
    // Same density as the split wheel would have with this many items per half.
    return {
      wheel: entries.map((e) => e.item),
      slots: entries.map((e) => e.slot),
      perSide: Math.ceil(configured.length / 2),
      hasSettings: !!settings,
      split: false,
    };
  }
  const open: WheelItem[] = openApps.slice(0, MAX_OPEN_APPS).map((o) => ({ id: o.id, name: o.name, kind: "app", app: o.app ?? undefined }));
  const geo = splitSlots(open.length, configured.length, !!settings);
  const entries: { item: WheelItem; slot: Slot }[] = [
    ...open.map((item, i) => ({ item, slot: geo.right[i] })),
    ...(settings && geo.settings ? [{ item: settings, slot: geo.settings }] : []),
    ...configured.map((item, j) => ({ item, slot: geo.left[j] })),
  ].sort((a, b) => a.slot.angle - b.slot.angle);
  return {
    wheel: entries.map((e) => e.item),
    slots: entries.map((e) => e.slot),
    perSide: Math.max(open.length, configured.length),
    hasSettings: !!settings,
    split: true,
  };
}

function describeItem(item: WheelItem, running: boolean, open: boolean): { kind: string; action: string } {
  if (open) return { kind: "APP · OPEN", action: "Bring to front" };
  if (item.kind === "settings") return { kind: "APP · APP WHEEL", action: "Open settings" };
  if (item.kind === "url") {
    let host = "";
    try {
      host = new URL(item.url ?? "").host;
    } catch {
      /* shown without a host */
    }
    return { kind: `URL${host ? ` · ${host}` : ""}`.toUpperCase(), action: "Open in browser" };
  }
  return running ? { kind: "APP · RUNNING", action: "Bring to front" } : { kind: "APP", action: "Launch" };
}

function useClock(active: boolean): string {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!active) return;
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
}

function useViewport() {
  const [view, setView] = useState({ w: innerWidth, h: innerHeight });
  useEffect(() => {
    const onResize = () => setView({ w: innerWidth, h: innerHeight });
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return [view, setView] as const;
}

/** Fetch and decode every app icon now, so the shell's first frame already has them. */
function preloadIcons(items: WheelItem[]) {
  for (const item of items) {
    if (item.kind !== "app") continue;
    iconFor(item.app).then((url) => {
      if (!url) return;
      const img = new Image();
      img.src = url;
      img.decode?.().catch(() => {});
    });
  }
}

interface OpenPayload {
  center: Point | null;
  /** Size of the display the shell opens on, in CSS pixels, when the OS knows it before the window resizes. */
  size?: { width: number; height: number } | null;
}

export function Overlay() {
  /** Configured items plus the settings entry, as the backend lists them. */
  const [items, setItems] = useState<WheelItem[]>([]);
  const [themeId, setThemeId] = useState<string>();
  const [holdMs, setHoldMs] = useState(0);
  const [os, setOs] = useState("macos");
  const [hotkey, setHotkey] = useState<Hotkey | undefined>(undefined);
  const [activation, setActivation] = useState<Activation>("hold");
  const combo = formatHotkey(hotkey, os);
  const toggleMode = activation === "toggle";
  const [open, setOpen] = useState(false);
  const [exit, setExit] = useState<Exit>("dismiss");
  const [launched, setLaunched] = useState<string | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const [ctx, setCtx] = useState<ShellContext | null>(null);
  const [view, setView] = useViewport();
  const time = useClock(open);

  const [showOpenApps, setShowOpenApps] = useState(true);
  const [shape, setShape] = useState<WheelShape>("wheel");
  const arc = shape === "arc";
  const { wheel, slots, perSide, hasSettings, split } = useMemo(
    () => buildWheel(items, ctx?.open_apps ?? [], showOpenApps, shape),
    [items, ctx, showOpenApps, shape],
  );
  const n = wheel.length;
  const layout = useMemo(
    () => (arc ? arcLayout : splitLayout)(perSide, hasSettings, view.w, view.h),
    [arc, perSide, hasSettings, view],
  );
  const radius = layout.radius;
  const center = useMemo(() => ({ x: view.w / 2, y: view.h / 2 - layout.lift }), [view, layout.lift]);
  // Event handlers registered once read the latest values from refs.
  const latest = useRef({ wheel, slots, open, hovered, center, radius, itemSize: layout.itemSize });
  latest.current = { wheel, slots, open, hovered, center, radius, itemSize: layout.itemSize };
  /** Last known pointer position: where it was at open, then every move. */
  const pointer = useRef<Point | null>(null);
  /** Id of the selected item, so the selection survives the wheel filling in. */
  const hoveredId = useRef<string | null>(null);
  /** A context for this hold arrived before the shell opened. */
  const ctxFresh = useRef(false);
  /** Where the pointer was when the shell opened; aiming starts once it moves away. */
  const anchor = useRef<Point | null>(null);
  const armed = useRef(false);
  const rotation = useRef(0);
  const aimDot = useRef<HTMLDivElement>(null);

  const [backgroundOpacity, setBackgroundOpacity] = useState<number | null>(null);
  /** Draw the backdrop with WebGL on the graphics card; falls back to DOM layers without it. */
  const [gpu, setGpu] = useState(gpuBackdropSupported);
  const beamTarget = useRef<BeamTarget>({ angle: null, width: Math.PI / 6 });
  useEffect(() => applyTheme(themeById(themeId), document.documentElement, backgroundOpacity), [themeId, backgroundOpacity]);

  const load = useCallback(async () => {
    const [list, config] = await Promise.all([api.wheelItems(), api.getConfig()]);
    preloadIcons(list);
    setItems(list);
    setThemeId(config.theme);
    setHoldMs(config.hold_ms);
    setShowOpenApps(config.show_open_apps ?? true);
    setShape(config.wheel_shape ?? "wheel");
    setHotkey(config.hotkey);
    setActivation(config.activation ?? "hold");
    setBackgroundOpacity(config.background_opacity ?? null);
  }, []);

  const hover = useCallback((index: number | null) => {
    if (index === latest.current.hovered) return;
    const id = index === null ? null : latest.current.wheel[index].id;
    latest.current.hovered = index;
    hoveredId.current = id;
    setHovered(index);
    api.setHover(id);
  }, []);


  useEffect(() => {
    load();
    api.platformInfo().then((info) => setOs(info.os));
    const unlisten = [
      listen("config:changed", load),
      listen<OpenPayload>("wheel:open", ({ payload }) => {
        // Lay out for the new display straight away rather than one resize event later.
        if (payload?.size) setView({ w: payload.size.width, h: payload.size.height });
        latest.current.hovered = null;
        hoveredId.current = null;
        setHovered(null);
        setLaunched(null);
        setExit("dismiss");
        anchor.current = payload?.center ?? null;
        pointer.current = anchor.current;
        armed.current = false;
        if (aimDot.current) aimDot.current.style.opacity = "0";
        // Usually the context was fetched while the combo was held. If not, keep the
        // last one on screen until the new one arrives, so nothing pops in.
        if (!ctxFresh.current) {
          api
            .shellContext()
            .then((c) => c && setCtx(c))
            .catch(() => {});
        }
        ctxFresh.current = false;
        setOpen(true);
      }),
      listen<ShellContext>("wheel:context", ({ payload }) => {
        ctxFresh.current = !latest.current.open;
        preloadIcons(payload.open_apps.map((o) => ({ id: o.id, name: o.name, kind: "app", app: o.app ?? undefined })));
        setCtx(payload);
      }),
      // The combo was released: open what is under the pointer, exactly as a click would.
      listen("wheel:release", () => {
        const l = latest.current;
        if (!l.open) return;
        let index = l.hovered;
        // A pointer that rests on an item without having moved still counts as hovering it.
        const p = pointer.current;
        if (index === null && p) {
          const found = l.slots.findIndex((slot) => {
            const at = slotPosition(slot.angle, l.radius);
            return Math.hypot(p.x - l.center.x - at.x, p.y - l.center.y - at.y) <= l.itemSize / 2 + 6;
          });
          if (found >= 0) index = found;
        }
        if (index !== null && l.wheel[index]) api.launch(l.wheel[index].id);
        else api.dismiss();
      }),
      listen<{ launched?: string | null } | null>("wheel:close", ({ payload }) => {
        const id = payload?.launched ?? null;
        ctxFresh.current = false;
        // Render the launch ripple first: the exiting shell keeps its last render.
        flushSync(() => {
          setLaunched(id);
          setExit(id ? "launch" : "dismiss");
        });
        setOpen(false);
      }),
    ];
    const onKey = (e: KeyboardEvent) => {
      const l = latest.current;
      if (!l.open) return;
      if (e.key === "Escape") {
        e.preventDefault();
        api.dismiss();
      } else if (e.key === "Enter" && l.hovered !== null && l.wheel[l.hovered]) {
        // Mostly for toggle mode, where nothing opens on release.
        e.preventDefault();
        api.launch(l.wheel[l.hovered].id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      unlisten.forEach((p) => p.then((f) => f()));
    };
  }, [load]);

  // When open apps arrive or change, keep the same item selected at its new place.
  useEffect(() => {
    const id = hoveredId.current;
    if (id === null) return;
    const i = wheel.findIndex((w) => w.id === id);
    const next = i < 0 ? null : i;
    if (next === latest.current.hovered) return;
    latest.current.hovered = next;
    setHovered(next);
    if (next === null) {
      hoveredId.current = null;
      api.setHover(null);
    }
  }, [wheel]);

  const noAim = (target: EventTarget) => !!(target as Element).closest?.("[data-no-aim]");

  const onPointerMove = (e: React.PointerEvent) => {
    if (!open || noAim(e.target)) return;
    const p = { x: e.clientX, y: e.clientY };
    pointer.current = p;
    if (!armed.current) {
      if (!anchor.current) {
        anchor.current = p;
        return;
      }
      if (Math.hypot(p.x - anchor.current.x, p.y - anchor.current.y) < AIM_SLACK) return;
      armed.current = true;
    }
    const dx = p.x - center.x;
    const dy = p.y - center.y;
    const inHub = Math.hypot(dx, dy) < layout.deadZone;
    // The aim dot follows every move; it is set directly so moves don't re-render.
    const dot = aimDot.current;
    if (dot) {
      dot.style.opacity = inHub ? "0" : "1";
      if (!inHub) dot.style.transform = `rotate(${aimAngle(dx, dy)}deg)`;
    }
    hover(pickSlot(dx, dy, slots, layout.deadZone));
  };

  const onClick = (e: React.MouseEvent) => {
    if (!open || e.button !== 0 || noAim(e.target)) return;
    const index = pickSlot(e.clientX - center.x, e.clientY - center.y, slots, layout.deadZone);
    if (index === null) api.dismiss();
    else api.launch(wheel[index].id);
  };

  const running = new Set(ctx?.running ?? []);
  const display = ctx?.displays.find((d) => d.current) ?? null;
  const itemSize = layout.itemSize;
  const outerR = radius + itemSize / 2 + 22;
  const beamR = Math.hypot(view.w, view.h) / 2 + 40;
  const hubD = layout.deadZone * 2 + 20;
  if (hovered !== null && slots[hovered]) rotation.current = nearestRotation(rotation.current, (slots[hovered].angle * 180) / Math.PI);
  const current = hovered !== null ? (wheel[hovered] ?? null) : null;
  const currentOpen = !!current && isOpenApp(current);
  const wedgeWidth = (hovered !== null ? slots[hovered]?.width : slots[0]?.width) ?? Math.PI / 6;
  // The GPU backdrop reads this every frame, so pointer moves never re-render it.
  beamTarget.current = { angle: hovered !== null && slots[hovered] ? slots[hovered].angle : null, width: wedgeWidth };
  const launchedIndex = launched ? wheel.findIndex((i) => i.id === launched) : -1;
  const launchedAt = launchedIndex >= 0 ? slotPosition(slots[launchedIndex].angle, radius) : null;
  const labelReach = radius + itemSize / 2 + 12 + LABEL_WIDTH;
  const showPanels = !!ctx && view.w / 2 - labelReach >= PANEL_ROOM;
  const openCount = wheel.filter(isOpenApp).length;
  /** A caption just outside the arc at `angle`, centred on that point. */
  const captionAt = (angle: number): React.CSSProperties => {
    const p = slotPosition(angle, radius + itemSize / 2 + 60);
    return { left: p.x, top: p.y, translate: "-50% -50%" };
  };
  const windows = ctx?.windows ?? [];
  const theme = themeById(themeId);

  let hub: { key: string; kind: string; name: string; hint: string };
  if (current) {
    const d = describeItem(current, running.has(current.id), currentOpen);
    hub = { key: current.id, kind: d.kind, name: current.name, hint: `${toggleMode ? "Click" : "Release"} · ${d.action}` };
  } else
    hub = {
      key: "__hint",
      kind: "READY",
      name: "Point anywhere",
      hint: toggleMode
        ? `Click an item to open it · Esc or ${combo} closes`
        : `Release ${combo} on an item to open it · here to close`,
    };

  return (
    <div className="screen" onPointerMove={onPointerMove} onClick={onClick} onContextMenu={(e) => e.preventDefault()}>
      {gpu && (
        <GpuBackdrop
          active={open}
          geometry={{
            cx: center.x,
            cy: center.y,
            radius,
            outer: outerR,
            deadZone: layout.deadZone,
            tether: radius - itemSize / 2 - 8,
            arc,
          }}
          beam={beamTarget}
          colorsKey={`${themeId}:${backgroundOpacity}`}
          onFail={() => setGpu(false)}
        />
      )}
      <AnimatePresence custom={exit} onExitComplete={() => api.overlayClosed()}>
        {open && (
          <motion.div
            key="shell"
            className={`shell${arc ? " arc" : ""}`}
            custom={exit}
            variants={shellVariants}
            initial="hidden"
            animate="shown"
            exit="exit"
          >
            {!gpu && (
              <>
                <div className="scrim" />
                <div className="grid" aria-hidden="true" />
                <div className="scan" aria-hidden="true" />
              </>
            )}
            {!arc &&
              ["tl", "tr", "bl", "br"].map((c) => <span key={c} className={`corner ${c}`} aria-hidden="true" />)}

            <div className="wheel" style={{ left: center.x, top: center.y }}>
              {/* Without WebGL: rings and beam as SVG (the GPU backdrop draws them otherwise). */}
              {!gpu && <Ring className="ring-a" size={2 * (radius + 80)} dash="2 10" dot />}
              {!gpu && <Ring className="ring-c" size={2 * (radius + 40)} comet />}
              {!gpu && <Ring className="ring-b" size={2 * Math.max(layout.deadZone + 30, radius - 45)} dash="1 9" width={6} />}

              {!gpu && n > 0 && (
                <motion.div
                  className="aim-beam"
                  style={{ width: beamR * 2, height: beamR * 2 }}
                  initial={false}
                  animate={{ rotate: rotation.current, opacity: hovered !== null ? 1 : 0 }}
                  transition={{ rotate: { type: "spring", stiffness: 600, damping: 40 }, opacity: { duration: 0.12 } }}
                  aria-hidden="true"
                >
                  <svg viewBox={`${-beamR} ${-beamR} ${beamR * 2} ${beamR * 2}`}>
                    <defs>
                      <radialGradient id="beam-fade" cx="0" cy="0" r={beamR} gradientUnits="userSpaceOnUse">
                        <stop offset={outerR / beamR} className="beam-stop-near" />
                        <stop offset="1" className="beam-stop-far" />
                      </radialGradient>
                    </defs>
                    <path className="beam" d={wedgePath(wedgeWidth, outerR, beamR)} />
                    <path className="slice" d={wedgePath(wedgeWidth, layout.deadZone + 8, outerR)} />
                    <line className="tether" x1="0" y1={-(layout.deadZone + 4)} x2="0" y2={-(radius - itemSize / 2 - 8)} />
                  </svg>
                </motion.div>
              )}

              {/* The halves: open apps on the right, configured apps on the left. */}
              {split && !arc && (
                <>
                  <span className="half-caption right" style={{ left: radius + itemSize / 2 + 18, top: -radius - 6 }}>
                    OPEN
                  </span>
                  <span className="half-caption left" style={{ right: radius + itemSize / 2 + 18, top: -radius - 6 }}>
                    APPS
                  </span>
                </>
              )}
              {/* On the arc the captions sit just outside it, halfway down each quarter. */}
              {split && arc && (
                <>
                  <span className="half-caption" style={captionAt(Math.PI / 4)}>
                    OPEN
                  </span>
                  <span className="half-caption left" style={captionAt((7 * Math.PI) / 4)}>
                    APPS
                  </span>
                </>
              )}
              {split && ctx && openCount === 0 && (
                <span
                  className="empty-half"
                  style={
                    arc
                      ? { left: slotPosition(Math.PI / 4, radius).x, top: slotPosition(Math.PI / 4, radius).y, translate: "-50% -50%" }
                      : { left: radius - itemSize / 2 }
                  }
                >
                  No other apps open
                </span>
              )}

              {wheel.map((item, i) => {
                const slot = slots[i];
                const p = slotPosition(slot.angle, radius);
                const active = hovered === i;
                const isOpen = isOpenApp(item);
                return (
                  // Items burst out from the centre one after another, and glide if the wheel re-lays out.
                  <motion.div
                    key={item.id}
                    className="spoke"
                    initial={{ x: 0, y: 0, scale: 0.3, opacity: 0 }}
                    animate={{ x: p.x, y: p.y, scale: 1, opacity: 1 }}
                    transition={{ ...spring, delay: i * STAGGER }}
                    style={{ width: itemSize, height: itemSize, marginLeft: -itemSize / 2, marginTop: -itemSize / 2 }}
                  >
                    <motion.div
                      className={`item${active ? " active" : ""}${item.kind === "settings" ? " is-settings" : ""}${isOpen ? " is-open" : ""}`}
                      animate={{ scale: active ? 1.18 : 1 }}
                      transition={{ type: "spring", stiffness: 700, damping: 30 }}
                    >
                      {item.kind === "settings" ? (
                        <Logo size={Math.round(itemSize * 0.55)} />
                      ) : (
                        <ItemIcon item={item} size={Math.round(itemSize * 0.6)} />
                      )}
                      {(isOpen || running.has(item.id)) && <span className="running-dot" aria-label="running" />}
                    </motion.div>
                    <span
                      className={`label ${arc ? "side-radial" : `side-${slot.side}`}${active ? " active" : ""}`}
                      // On the arc labels point inwards, towards the hub, leaving the screen edges clear.
                      style={arc ? radialLabelStyle(slot.angle + Math.PI, 12) : undefined}
                    >
                      {item.kind === "settings" ? "Settings" : item.name}
                    </span>
                  </motion.div>
                );
              })}

              {launchedAt && exit === "launch" && (
                <>
                  <span className="ripple" style={{ left: launchedAt.x, top: launchedAt.y }} />
                  <span className="ripple late" style={{ left: launchedAt.x, top: launchedAt.y }} />
                </>
              )}

              <div className="aim" ref={aimDot} style={{ width: hubD + 28, height: hubD + 28 }} aria-hidden="true">
                <span />
              </div>

              <motion.div className="hub" style={{ width: hubD, height: hubD }} variants={popVariants}>
                <div className="hub-ring" aria-hidden="true" />
                <AnimatePresence mode="popLayout" initial={false}>
                  <motion.div
                    key={hub.key}
                    className="hub-text"
                    initial={{ opacity: 0, y: 5 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -5 }}
                    transition={{ duration: 0.1 }}
                  >
                    <span className={`kind${current && running.has(current.id) ? " is-running" : ""}`}>{hub.kind}</span>
                    <span className="name">{hub.name}</span>
                    <span className="hint">{hub.hint}</span>
                  </motion.div>
                </AnimatePresence>
              </motion.div>
            </div>

            {arc && (
              <motion.div className="arc-pill" variants={panelVariants} custom={0.04}>
                {display && (
                  <span className="chip">
                    <span className="pulse" />
                    {display.name}
                  </span>
                )}
                <span className="lead">{toggleMode ? "Point · click to open" : "Point · release to open"}</span>
                {toggleMode && <Key k="↵" label="open" />}
                <Key k="esc" label="close" />
              </motion.div>
            )}

            {!arc && (
            <motion.header className="hud-top" variants={panelVariants} custom={0}>
              <div className="brand">
                <Logo />
                <span className="wordmark">APP WHEEL</span>
                <span className="sub">/ SHELL</span>
                {display && (
                  <span className="chip">
                    <span className="pulse" />
                    {display.name} · {display.width}×{display.height}
                  </span>
                )}
              </div>
              <div className="clock">
                <span className="count">{n} ITEMS</span>
                <span className="time">{time}</span>
              </div>
            </motion.header>
            )}


            {!arc && showPanels && ctx && (
              <>
                <motion.section className="panel left" aria-label="Displays" variants={panelVariants} custom={0.1}>
                  <span className="panel-title">DISPLAYS</span>
                  <DisplayMap displays={ctx.displays} />
                  {display && (
                    <dl className="facts">
                      <div>
                        <dt>Output</dt>
                        <dd>{display.name}</dd>
                      </div>
                      <div>
                        <dt>Mode</dt>
                        <dd>
                          {display.width}×{display.height}
                        </dd>
                      </div>
                      <div>
                        <dt>Scale</dt>
                        <dd>{Math.round(display.scale * 100)}%</dd>
                      </div>
                      {ctx.windows_scope === "display" && (
                        <div>
                          <dt>Windows</dt>
                          <dd>{windows.length}</dd>
                        </div>
                      )}
                    </dl>
                  )}
                  <p className="note">The shell opens on the display under the pointer.</p>
                </motion.section>

                <motion.section
                  className="panel right"
                  aria-label={ctx.windows_scope === "display" ? "Windows on this display" : "Open apps"}
                  variants={panelVariants}
                  custom={0.14}
                >
                  <span className="panel-title">
                    {ctx.windows_scope === "display" ? "ON THIS DISPLAY" : "OPEN APPS"} · {windows.length}
                  </span>
                  {windows.slice(0, MAX_WINDOW_ROWS).map((w, i) => {
                    const index = w.item_id ? wheel.findIndex((it) => it.id === w.item_id) : -1;
                    const body = (
                      <>
                        <span className="win-glyph" aria-hidden="true">
                          {w.app.slice(0, 2).toUpperCase()}
                        </span>
                        <span className="win-text">
                          <span className="win-app">{w.app}</span>
                          {w.title && <span className="win-title">{w.title}</span>}
                        </span>
                      </>
                    );
                    return index >= 0 ? (
                      <button
                        key={i}
                        type="button"
                        className={`win${hovered === index ? " active" : ""}`}
                        data-no-aim
                        style={{ animationDelay: `${0.06 + i * 0.02}s` }}
                        onPointerEnter={() => hover(index)}
                        onClick={() => api.launch(wheel[index].id)}
                      >
                        {body}
                      </button>
                    ) : (
                      <div key={i} className="win" style={{ animationDelay: `${0.06 + i * 0.02}s` }}>
                        {body}
                      </div>
                    );
                  })}
                  {windows.length > MAX_WINDOW_ROWS && <span className="note">+{windows.length - MAX_WINDOW_ROWS} more</span>}
                  {windows.length === 0 && <p className="note">Nothing open here yet.</p>}
                </motion.section>
              </>
            )}

            {!arc && (
            <motion.footer className="hud-bottom" variants={panelVariants} custom={0.08}>
              <span className="meta">
                {toggleMode ? "PRESS TO TOGGLE" : `HOLD ${holdMs} MS`} · {theme.name.toUpperCase()}
              </span>
              <span className="hints">
                <span className="lead">{toggleMode ? "Point anywhere · click to open" : "Point anywhere · release to open"}</span>
                {toggleMode && <Key k="↵" label="open" />}
                <Key k="esc" label="close" />
              </span>
              <button type="button" className="close" data-no-aim onClick={() => api.dismiss()}>
                CLOSE SHELL
              </button>
            </motion.footer>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Ring({ className, size, dash, width = 1, dot, comet }: { className: string; size: number; dash?: string; width?: number; dot?: boolean; comet?: boolean }) {
  const r = size / 2 - Math.max(width, 3);
  const c = size / 2;
  return (
    <div className={`ring ${className}`} style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox={`0 0 ${size} ${size}`}>
        <circle className="ring-line" cx={c} cy={c} r={r} strokeWidth={width} strokeDasharray={dash} />
        {comet && <circle className="ring-comet" cx={c} cy={c} r={r} strokeDasharray={`${r * 0.28} ${r * 2 * Math.PI}`} />}
        {dot && <circle className="ring-dot" cx={c} cy={c - r} r={3} />}
      </svg>
    </div>
  );
}

/** The monitors, laid out as they are arranged, with the current one lit. */
function DisplayMap({ displays }: { displays: DisplayInfo[] }) {
  if (!displays.length) return null;
  const W = 228;
  const H = 96;
  const minX = Math.min(...displays.map((d) => d.x));
  const minY = Math.min(...displays.map((d) => d.y));
  const spanX = Math.max(...displays.map((d) => d.x + d.width)) - minX || 1;
  const spanY = Math.max(...displays.map((d) => d.y + d.height)) - minY || 1;
  const k = Math.min(W / spanX, H / spanY);
  const ox = (W - spanX * k) / 2;
  const oy = (H - spanY * k) / 2;
  return (
    <div className="display-map" style={{ width: W, height: H }} aria-hidden="true">
      {displays.map((d, i) => (
        <span
          key={`${d.name}-${i}`}
          className={`display${d.current ? " current" : ""}`}
          style={{ left: ox + (d.x - minX) * k + 2, top: oy + (d.y - minY) * k + 2, width: d.width * k - 4, height: d.height * k - 4 }}
        >
          {i + 1}
        </span>
      ))}
    </div>
  );
}

function Key({ k, label }: { k: string; label: string }) {
  return (
    <span>
      <kbd>{k}</kbd> {label}
    </span>
  );
}

function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg className="logo" width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
      <circle cx="14" cy="14" r="12" />
      <circle className="core" cx="14" cy="14" r="4" />
      <path d="M14 2v5M14 21v5M2 14h5M21 14h5" />
    </svg>
  );
}
