import type { Point, WheelItem } from "./api";

export interface WheelLayout {
  /** Distance from the centre to each item's centre. */
  radius: number;
  /** Diameter of one item. */
  itemSize: number;
  /** No item is selected closer to the centre than this. */
  deadZone: number;
  /** No item is selected farther from the centre than this. */
  outer: number;
  /** Clockwise turn (radians) of the whole wheel; 0 puts item 0 at the top. */
  offset: number;
}

export function layoutFor(count: number, offset = 0): WheelLayout {
  const itemSize = 76;
  // Enough circumference for every item plus a gap, within sensible bounds.
  const radius = Math.min(260, Math.max(130, (count * itemSize * 1.35) / (2 * Math.PI)));
  return { radius, itemSize, deadZone: 44, outer: radius + itemSize * 1.5, offset };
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
