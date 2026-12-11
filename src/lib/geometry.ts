import type { Point, WheelItem } from "./api";

export interface WheelLayout {
  /** Distance from the centre to each item's centre. */
  radius: number;
  /** Diameter of one item. */
  itemSize: number;
  /** No item is selected closer to the centre than this. */
  deadZone: number;
  /** No item is selected farther from the centre than this (Infinity: the whole screen). */
  outer: number;
  /** Clockwise turn (radians) of the whole wheel; 0 puts item 0 at the top. */
  offset: number;
}

export function layoutFor(count: number, offset = 0): WheelLayout {
  const itemSize = 76;
  // Room for every item plus a label-sized gap, within sensible bounds.
  const radius = Math.min(300, Math.max(200, (count * itemSize * 1.9) / (2 * Math.PI)));
  // Selection is full-bleed: only the hub in the middle selects nothing.
  return { radius, itemSize, deadZone: 90, outer: Infinity, offset };
}

/** Shrink the wheel so it and its labels fit a small screen. */
export function fitRadius(layout: WheelLayout, width: number, height: number): number {
  const room = Math.min(width, height) / 2 - layout.itemSize - 40;
  return Math.max(layout.deadZone + layout.itemSize / 2 + 16, Math.min(layout.radius, room));
}

/** Angle of item `i` of `n`: item 0 is at the top (turned by `offset`), then clockwise. */
export function itemAngle(i: number, n: number, offset = 0): number {
  return -Math.PI / 2 + offset + (i * 2 * Math.PI) / n;
}

export function itemPosition(i: number, n: number, radius: number, offset = 0): Point {
  const a = itemAngle(i, n, offset);
  return { x: Math.cos(a) * radius, y: Math.sin(a) * radius };
}

/**
 * Order the wheel so the settings entry sits at the bottom (6 o'clock).
 * It goes in the middle of the list, and the wheel turns just enough to put
 * that slot at the bottom: no turn for an even count, half a step for an odd
 * one. The other items keep their order, clockwise from the top.
 */
export function arrangeWheel(items: WheelItem[]): { items: WheelItem[]; offset: number } {
  const others = items.filter((i) => i.kind !== "settings");
  const settings = items.find((i) => i.kind === "settings");
  if (!settings) return { items: others, offset: 0 };
  const n = others.length + 1;
  const k = Math.floor(n / 2);
  const ordered = [...others.slice(0, k), settings, ...others.slice(k)];
  // Slot k is at -π/2 + k·step; turn it to +π/2 (the bottom).
  return { items: ordered, offset: Math.PI - (k * 2 * Math.PI) / n };
}

/**
 * Which item the pointer points at, given its offset from the wheel centre.
 * Selection is by direction, so the pointer doesn't have to be on the icon.
 */
export function hitTest(dx: number, dy: number, n: number, layout: WheelLayout): number | null {
  if (n === 0) return null;
  const dist = Math.hypot(dx, dy);
  if (dist < layout.deadZone || dist > layout.outer) return null;
  // Angle measured clockwise from item 0's slot, in [0, 2π).
  let a = (Math.atan2(dy, dx) + Math.PI / 2 - layout.offset) % (2 * Math.PI);
  if (a < 0) a += 2 * Math.PI;
  const step = (2 * Math.PI) / n;
  return Math.round(a / step) % n;
}

/** Pointer direction in degrees, clockwise from straight up, in [0, 360). */
export function aimAngle(dx: number, dy: number): number {
  return ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
}

/**
 * Like {@link hitTest}, but only items in `allowed` can be picked (the ones
 * left by a search): the pointer selects the allowed item closest in direction.
 */
export function aimAt(dx: number, dy: number, n: number, layout: WheelLayout, allowed?: ReadonlySet<number>): number | null {
  const hit = hitTest(dx, dy, n, layout);
  if (hit === null || !allowed || allowed.has(hit)) return hit;
  if (allowed.size === 0) return null;
  const a = Math.atan2(dy, dx);
  let best: number | null = null;
  let bestDelta = Infinity;
  for (const i of allowed) {
    const d = Math.abs(((((a - itemAngle(i, n, layout.offset)) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
    if (d < bestDelta) {
      bestDelta = d;
      best = i;
    }
  }
  return best;
}

/** Move the centre so the whole wheel stays on screen. */
export function clampCenter(c: Point, width: number, height: number, layout: WheelLayout): Point {
  const r = layout.radius + layout.itemSize / 2 + 16;
  const clamp = (v: number, max: number) => (max < 2 * r ? max / 2 : Math.min(max - r, Math.max(r, v)));
  return { x: clamp(c.x, width), y: clamp(c.y, height) };
}

/** SVG path of the pie slice for item `i`, used to highlight the hovered direction. */
export function slicePath(i: number, n: number, inner: number, outer: number): string {
  if (n === 1) {
    // A full ring.
    return [
      `M ${outer} 0 A ${outer} ${outer} 0 1 1 ${-outer} 0 A ${outer} ${outer} 0 1 1 ${outer} 0 Z`,
      `M ${inner} 0 A ${inner} ${inner} 0 1 0 ${-inner} 0 A ${inner} ${inner} 0 1 0 ${inner} 0 Z`,
    ].join(" ");
  }
  const half = Math.PI / n;
  const a0 = itemAngle(i, n) - half;
  const a1 = itemAngle(i, n) + half;
  const p = (r: number, a: number) => `${(Math.cos(a) * r).toFixed(2)} ${(Math.sin(a) * r).toFixed(2)}`;
  const large = 2 * half > Math.PI ? 1 : 0;
  return `M ${p(inner, a0)} L ${p(outer, a0)} A ${outer} ${outer} 0 ${large} 1 ${p(outer, a1)} L ${p(inner, a1)} A ${inner} ${inner} 0 ${large} 0 ${p(inner, a0)} Z`;
}

/**
 * The rotation (degrees) equal to `target` modulo 360 that is closest to
 * `previous`, so an animated highlight takes the short way around the wheel.
 */
export function nearestRotation(previous: number, target: number): number {
  const delta = ((((target - previous) % 360) + 540) % 360) - 180;
  return previous + delta;
}

// ---------------------------------------------------------------------------
// Split wheel: open apps down the right half, configured apps down the left,
// settings at the bottom. Angles are radians clockwise from straight up.
// ---------------------------------------------------------------------------

export type Side = "right" | "left" | "bottom" | "top";

export interface Slot {
  angle: number;
  side: Side;
  /** Angular width of the slot, for the highlight wedge. */
  width: number;
}

/**
 * Slots for `right` items (top to bottom down the right half), `left` items
 * (top to bottom down the left half) and, if `settings`, one at the bottom.
 * Each half spaces its items evenly; with settings, half a slot is kept free
 * next to it so the gaps around settings match the others.
 */
export function splitSlots(right: number, left: number, settings: boolean): { right: Slot[]; left: Slot[]; settings: Slot | null } {
  const pad = settings ? 0.5 : 0;
  const step = (k: number) => Math.PI / (k + pad);
  const r = step(right);
  const l = step(left);
  return {
    right: Array.from({ length: right }, (_, i) => ({ angle: r * (i + 0.5), side: "right" as const, width: r })),
    left: Array.from({ length: left }, (_, j) => ({ angle: 2 * Math.PI - l * (j + 0.5), side: "left" as const, width: l })),
    settings: settings
      ? { angle: Math.PI, side: "bottom", width: Math.min(right ? r : Math.PI / 2, left ? l : Math.PI / 2) }
      : null,
  };
}

/** Position of a slot at `radius`, relative to the centre (y grows downwards). */
export function slotPosition(angle: number, radius: number): Point {
  return { x: Math.sin(angle) * radius, y: -Math.cos(angle) * radius };
}

/** Smallest difference between two angles, in [0, π]. */
export function angleDistance(a: number, b: number): number {
  const d = Math.abs(a - b) % (2 * Math.PI);
  return d > Math.PI ? 2 * Math.PI - d : d;
}

/**
 * The slot the pointer points at: the one closest in direction, anywhere on
 * screen, except inside the hub (`deadZone`) and in an empty stretch of the
 * ring (more than a slot's width from any item, e.g. the right half when no
 * other apps are open). With `allowed` (the items left by a search) only those
 * can be picked, and the closest one always is.
 */
export function pickSlot(
  dx: number,
  dy: number,
  slots: readonly Pick<Slot, "angle" | "width">[],
  deadZone: number,
  allowed?: ReadonlySet<number>,
): number | null {
  if (Math.hypot(dx, dy) < deadZone) return null;
  const a = (Math.atan2(dx, -dy) + 2 * Math.PI) % (2 * Math.PI);
  let best = -1;
  let bestDelta = Infinity;
  slots.forEach((slot, i) => {
    if (allowed && !allowed.has(i)) return;
    const d = angleDistance(a, slot.angle);
    if (d < bestDelta) {
      bestDelta = d;
      best = i;
    }
  });
  if (best < 0) return null;
  if (!allowed && bestDelta > slots[best].width) return null;
  return best;
}

/** SVG path of a wedge pointing straight up, `width` radians wide. Rotate it into place. */
export function wedgePath(width: number, inner: number, outer: number): string {
  const p = (r: number, a: number) => `${(Math.sin(a) * r).toFixed(2)} ${(-Math.cos(a) * r).toFixed(2)}`;
  const h = Math.min(width, 2 * Math.PI - 0.001) / 2;
  const large = 2 * h > Math.PI ? 1 : 0;
  return `M ${p(inner, -h)} L ${p(outer, -h)} A ${outer} ${outer} 0 ${large} 1 ${p(outer, h)} L ${p(inner, h)} A ${inner} ${inner} 0 ${large} 0 ${p(inner, -h)} Z`;
}

export interface SplitLayout {
  radius: number;
  itemSize: number;
  deadZone: number;
  /** How far above the screen's centre the hub sits; negative moves it down (the bottom arc: −height/2, on the bottom edge). */
  lift: number;
}

/**
 * Wheel size for the busier half (`perSide` items): big enough that 76 px
 * items keep a gap, but small enough to clear the header above and the hint
 * bar below. Crowded wheels get smaller items instead.
 */
export function splitLayout(perSide: number, settings: boolean, width: number, height: number): SplitLayout {
  const deadZone = 90;
  const gap = 18;
  const slot = Math.PI / (Math.max(1, perSide) + (settings ? 0.5 : 0));
  const want = (76 + gap) / slot;
  // Top items must stay below the header (~100 px from the top); keep 40 px for the item itself.
  const room = Math.min((height / 2 - 100 - 38) / Math.cos(slot / 2), height / 2 - 140, width / 2 - 220);
  const radius = Math.max(deadZone + 70, Math.min(Math.max(220, want), room));
  const itemSize = Math.max(40, Math.min(76, Math.floor(radius * slot - gap)));
  return { radius, itemSize, deadZone, lift: 0 };
}

/**
 * Slots for a wheel of configured items only: `count` items clockwise from the
 * top around the whole ring, with settings (if any) at the bottom. Returns
 * the item slots in order, and the settings slot.
 */
export function fullSlots(count: number, settings: boolean): { items: Slot[]; settings: Slot | null } {
  const total = count + (settings ? 1 : 0);
  if (total === 0) return { items: [], settings: null };
  const step = (2 * Math.PI) / total;
  // Settings takes the middle slot, turned to the bottom (as arrangeWheel does).
  const k = settings ? Math.floor(total / 2) : 0;
  const turn = settings ? Math.PI - k * step : 0;
  const at = (slot: number): Slot => {
    const angle = (((turn + slot * step) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    const side: Side = Math.abs(angle - Math.PI) < 1e-6 ? "bottom" : angle < Math.PI ? "right" : "left";
    return { angle, side, width: step };
  };
  const items = Array.from({ length: count }, (_, i) => at(settings && i >= k ? i + 1 : i));
  return { items, settings: settings ? { ...at(k), side: "bottom" } : null };
}

// ---------------------------------------------------------------------------
// Bottom arc: a half circle rising from the bottom edge of the screen, its
// centre (and the hub) on that edge. Configured apps fill the left quarter,
// open apps the right one, settings sits at the top of the arc between them.
// Angles stay clockwise from straight up, so the arc spans 9 → 12 → 3 o'clock.
// ---------------------------------------------------------------------------

/**
 * Slots for the bottom arc. `left` items run from the top of the arc down to
 * the left screen edge, `right` items from the top down to the right edge; the
 * first item of each sits next to settings (if any) at 12 o'clock. As in
 * {@link splitSlots}, half a slot is kept free at each outer end, and with
 * settings the gaps around it match the others.
 */
export function arcSlots(left: number, right: number, settings: boolean): { left: Slot[]; right: Slot[]; settings: Slot | null } {
  const pad = settings ? 0.5 : 0;
  const quarter = Math.PI / 2;
  const l = quarter / (left + pad || 1);
  const r = quarter / (right + pad || 1);
  return {
    left: Array.from({ length: left }, (_, j) => ({ angle: 2 * Math.PI - l * (j + 0.5 + pad), side: "left" as const, width: l })),
    right: Array.from({ length: right }, (_, i) => ({ angle: r * (i + 0.5 + pad), side: "right" as const, width: r })),
    settings: settings ? { angle: 0, side: "top", width: Math.min(right ? r : quarter / 2, left ? l : quarter / 2) } : null,
  };
}

/** The hint pill at the top of the screen, and the margin kept below it. */
const ARC_TOP = 24 + 38 + 30;

/**
 * Size of the bottom arc for the busier quarter (`perQuarter` items). The hub
 * sits on the bottom edge (`lift` = −height/2). The arc stays below ~62 % of
 * the screen's height so the desktop above stays in view, below the hint pill,
 * and inside the screen's sides; crowded arcs get smaller items instead.
 */
export function arcLayout(perQuarter: number, settings: boolean, width: number, height: number): SplitLayout {
  const gap = 18;
  const slot = Math.PI / 2 / (Math.max(1, perQuarter) + (settings ? 0.5 : 0));
  // As large as the screen allows: the arc is the whole shell.
  const radius = Math.max(260, Math.min(height * 0.62, height - ARC_TOP - 34, width / 2 - 80, 640));
  const deadZone = Math.round(Math.min(150, radius * 0.28));
  const itemSize = Math.max(40, Math.min(68, Math.floor(radius * slot - gap)));
  return { radius, itemSize, deadZone, lift: -height / 2 };
}

/**
 * Where a label goes so it points away from the centre: `gap` px past the
 * item's edge in the direction of `angle`, anchored on the side facing the item.
 */
export function radialLabelStyle(angle: number, gap: number): { left: string; top: string; translate: string } {
  const sx = Math.sin(angle);
  const sy = -Math.cos(angle);
  const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
  return {
    left: `calc(50% + ${pct(sx / 2)} + ${(sx * gap).toFixed(1)}px)`,
    top: `calc(50% + ${pct(sy / 2)} + ${(sy * gap).toFixed(1)}px)`,
    translate: `${pct((sx - 1) / 2)} ${pct((sy - 1) / 2)}`,
  };
}
