import { listen } from "@tauri-apps/api/event";
import { AnimatePresence, motion, type Variants } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ItemIcon } from "../components/ItemIcon";
import { api, type Point, type WheelItem } from "../lib/api";
import { arrangeWheel, clampCenter, hitTest, itemPosition, layoutFor, nearestRotation, slicePath } from "../lib/geometry";
import { applyTheme, themeById } from "../lib/themes";

const spring = { type: "spring", stiffness: 520, damping: 34, mass: 0.8 } as const;

const fade: Variants = {
  hidden: { opacity: 0, transition: { duration: 0.14 } },
  shown: { opacity: 1, transition: { duration: 0.12 } },
};

const wheelVariants: Variants = {
  hidden: { opacity: 0, scale: 0.82, transition: { duration: 0.14, ease: "easeIn" } },
  shown: { opacity: 1, scale: 1, transition: spring },
};

/** Items burst out from the centre one after another, and fly back on close. */
const spokeVariants: Variants = {
  hidden: { x: 0, y: 0, scale: 0.3, opacity: 0, transition: { duration: 0.12, ease: "easeIn" } },
  shown: (c: { x: number; y: number; i: number }) => ({
    x: c.x,
    y: c.y,
    scale: 1,
    opacity: 1,
    transition: { ...spring, delay: 0.02 + c.i * 0.018 },
  }),
};

function hintFor(item: WheelItem): string {
  if (item.kind === "settings") return "Open settings";
  return item.kind === "url" ? "Open website" : "Open app";
}

export function Overlay() {
  const [items, setItems] = useState<WheelItem[]>([]);
  const [offset, setOffset] = useState(0);
  const [themeId, setThemeId] = useState<string>();
  const [combo, setCombo] = useState("");
  const [open, setOpen] = useState(false);
  const [center, setCenter] = useState<Point>({ x: 0, y: 0 });
  const [hovered, setHovered] = useState<number | null>(null);

  const layout = useMemo(() => layoutFor(items.length, offset), [items.length, offset]);
  // Event handlers registered once read the latest values from refs.
  const latest = useRef({ items, layout, open, hovered });
  latest.current = { items, layout, open, hovered };
  /** Sway can't tell us where the mouse is: follow the first pointer move. */
  const followPointer = useRef(false);
  const rotation = useRef(0);

  useEffect(() => applyTheme(themeById(themeId)), [themeId]);

  const load = useCallback(async () => {
    const [list, config] = await Promise.all([api.wheelItems(), api.getConfig()]);
    // The settings entry always sits at the bottom of the wheel.
    const arranged = arrangeWheel(list);
    setItems(arranged.items);
    setOffset(arranged.offset);
    setThemeId(config.theme);
  }, []);

  const hover = useCallback((index: number | null) => {
    if (index === latest.current.hovered) return;
    latest.current.hovered = index;
    setHovered(index);
    api.setHover(index === null ? null : latest.current.items[index].id);
  }, []);

  useEffect(() => {
    load();
    api.platformInfo().then((info) => setCombo(info.combo));
    const unlisten = [
      listen("config:changed", load),
      listen<{ center: Point | null }>("wheel:open", ({ payload }) => {
        latest.current.hovered = null;
        setHovered(null);
        followPointer.current = !payload.center;
        const c = payload.center ?? { x: innerWidth / 2, y: innerHeight / 2 };
        setCenter(clampCenter(c, innerWidth, innerHeight, latest.current.layout));
        setOpen(true);
      }),
      listen("wheel:close", () => {
        latest.current.hovered = null;
        setHovered(null);
        setOpen(false);
      }),
    ];
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && latest.current.open && api.dismiss();
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      unlisten.forEach((p) => p.then((f) => f()));
    };
  }, [load]);

  const onPointerMove = (e: React.PointerEvent) => {
    if (!open) return;
    let c = center;
    if (followPointer.current) {
      followPointer.current = false;
      c = clampCenter({ x: e.clientX, y: e.clientY }, innerWidth, innerHeight, layout);
      setCenter(c);
    }
    hover(hitTest(e.clientX - c.x, e.clientY - c.y, items.length, layout));
  };

  const onClick = (e: React.MouseEvent) => {
    if (!open || e.button !== 0) return;
    const index = hitTest(e.clientX - center.x, e.clientY - center.y, items.length, layout);
    if (index === null) api.dismiss();
    else api.launch(items[index].id);
  };

  const n = items.length;
  const outerR = layout.radius + layout.itemSize / 2 + 14;
  const hubSize = layout.deadZone * 2 + 64;
  if (hovered !== null && n > 0) rotation.current = nearestRotation(rotation.current, (hovered * 360) / n + (offset * 180) / Math.PI);
  const current = hovered !== null ? items[hovered] : null;

  return (
    <div className="screen" onPointerMove={onPointerMove} onClick={onClick} onContextMenu={(e) => e.preventDefault()}>
      <AnimatePresence onExitComplete={() => api.overlayClosed()}>
        {open && (
          <motion.div key="wheel" className="wheel-root" initial="hidden" animate="shown" exit="hidden">
            <motion.div className="scrim" variants={fade} />
            <motion.div className="wheel" style={{ left: center.x, top: center.y }} variants={wheelVariants}>
              <div className="disk" style={{ width: outerR * 2, height: outerR * 2 }} />

              <AnimatePresence>
                {hovered !== null && n > 0 && (
                  <motion.svg
                    key="slice"
                    className="slice"
                    viewBox={`${-outerR} ${-outerR} ${outerR * 2} ${outerR * 2}`}
                    style={{ width: outerR * 2, height: outerR * 2 }}
                    initial={{ opacity: 0, rotate: rotation.current }}
                    animate={{ opacity: 1, rotate: rotation.current }}
                    exit={{ opacity: 0 }}
                    transition={{ rotate: { type: "spring", stiffness: 600, damping: 40 }, opacity: { duration: 0.1 } }}
                  >
                    <path d={slicePath(0, n, layout.deadZone + 6, outerR)} />
                  </motion.svg>
                )}
              </AnimatePresence>

              {items.map((item, i) => {
                const p = itemPosition(i, n, layout.radius, offset);
                const active = hovered === i;
                return (
                  <motion.div
                    key={item.id}
                    className="spoke"
                    custom={{ ...p, i }}
                    variants={spokeVariants}
                    style={{ width: layout.itemSize, height: layout.itemSize, marginLeft: -layout.itemSize / 2, marginTop: -layout.itemSize / 2 }}
                  >
                    <motion.div
                      className={`item${active ? " active" : ""}${item.kind === "settings" ? " is-settings" : ""}`}
                      animate={{ scale: active ? 1.18 : 1 }}
                      transition={{ type: "spring", stiffness: 700, damping: 30 }}
                    >
                      <ItemIcon item={item} size={layout.itemSize - 16} />
                    </motion.div>
                  </motion.div>
                );
              })}

              <div className="hub" style={{ width: hubSize, height: hubSize }}>
                <AnimatePresence mode="popLayout" initial={false}>
                  <motion.div
                    key={current?.id ?? "__hint"}
                    className="hub-text"
                    initial={{ opacity: 0, y: 5 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -5 }}
                    transition={{ duration: 0.1 }}
                  >
                    {current ? (
                      <>
                        <span className="name">{current.name}</span>
                        <span className="hint">{hintFor(current)}</span>
                      </>
                    ) : (
                      <span className="hint">Point at an item, then release {combo || "the keys"} or click</span>
                    )}
                  </motion.div>
                </AnimatePresence>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
