import { describe, expect, it } from "vitest";
import {
  aimAngle,
  aimAt,
  angleDistance,
  arrangeWheel,
  clampCenter,
  fitRadius,
  hitTest,
  itemPosition,
  layoutFor,
  nearestRotation,
  fullSlots,
  pickSlot,
  slotPosition,
  splitLayout,
  splitSlots,
} from "./geometry";
import type { WheelItem } from "./api";
import { THEMES, themeById } from "./themes";
import { normalizeUrl } from "./api";

describe("hitTest", () => {
  const layout = layoutFor(4);

  it("picks items clockwise from the top", () => {
    expect(hitTest(0, -100, 4, layout)).toBe(0); // up
    expect(hitTest(100, 0, 4, layout)).toBe(1); // right
    expect(hitTest(0, 100, 4, layout)).toBe(2); // down
    expect(hitTest(-100, 0, 4, layout)).toBe(3); // left
  });

  it("wraps around just left of the top", () => {
    expect(hitTest(-10, -100, 4, layout)).toBe(0);
    expect(hitTest(-100, -90, 4, layout)).toBe(3);
  });

  it("selects nothing in the dead zone or far away", () => {
    expect(hitTest(10, 10, 4, layout)).toBeNull();
    // Full-bleed: far out still points at an item.
    expect(hitTest(0, -5000, 4, layout)).toBe(0);
  });

  it("handles one item and no items", () => {
    expect(hitTest(0, 100, 1, layout)).toBe(0);
    expect(hitTest(0, 100, 0, layout)).toBeNull();
  });

  it("agrees with item positions", () => {
    for (const n of [3, 5, 8, 12]) {
      const l = layoutFor(n);
      for (let i = 0; i < n; i++) {
        const p = itemPosition(i, n, l.radius);
        expect(hitTest(p.x, p.y, n, l)).toBe(i);
      }
    }
  });
});

describe("aimAt", () => {
  const layout = layoutFor(4);

  it("matches hitTest when every item is allowed", () => {
    expect(aimAt(100, 0, 4, layout)).toBe(1);
    expect(aimAt(100, 0, 4, layout, new Set([0, 1, 2, 3]))).toBe(1);
  });

  it("picks the closest allowed item by direction", () => {
    // Pointing right (item 1), but only 0 and 2 are left: right-and-up picks 0.
    expect(aimAt(100, -20, 4, layout, new Set([0, 2]))).toBe(0);
    expect(aimAt(100, 20, 4, layout, new Set([0, 2]))).toBe(2);
  });

  it("selects nothing in the hub or when nothing is allowed", () => {
    expect(aimAt(5, 5, 4, layout, new Set([0]))).toBeNull();
    expect(aimAt(0, -300, 4, layout, new Set())).toBeNull();
  });

  it("measures the aim angle clockwise from the top", () => {
    expect(aimAngle(0, -1)).toBeCloseTo(0);
    expect(aimAngle(1, 0)).toBeCloseTo(90);
    expect(aimAngle(0, 1)).toBeCloseTo(180);
    expect(aimAngle(-1, 0)).toBeCloseTo(270);
  });

  it("shrinks the wheel on small screens only", () => {
    const l = layoutFor(12);
    expect(fitRadius(l, 2560, 1440)).toBe(l.radius);
    expect(fitRadius(l, 1024, 600)).toBeLessThan(l.radius);
  });
});

describe("clampCenter", () => {
  it("keeps the wheel on screen", () => {
    const l = layoutFor(6);
    const c = clampCenter({ x: 0, y: 2000 }, 1440, 900, l);
    const r = l.radius + l.itemSize / 2;
    expect(c.x).toBeGreaterThanOrEqual(r);
    expect(c.y).toBeLessThanOrEqual(900 - r);
  });

  it("leaves a centre that fits alone", () => {
    expect(clampCenter({ x: 700, y: 450 }, 1440, 900, layoutFor(6))).toEqual({ x: 700, y: 450 });
  });
});

describe("normalizeUrl", () => {
  it("adds https to bare hosts", () => {
    expect(normalizeUrl("github.com")).toBe("https://github.com/");
  });
  it("keeps other schemes", () => {
    expect(normalizeUrl("mailto:me@example.com")).toBe("mailto:me@example.com");
  });
  it("rejects junk", () => {
    expect(normalizeUrl("")).toBeNull();
    expect(normalizeUrl("hello")).toBeNull();
  });
});

describe("nearestRotation", () => {
  it("takes the short way across 0°", () => {
    expect(nearestRotation(350, 10)).toBe(370);
    expect(nearestRotation(10, 350)).toBe(-10);
  });
  it("keeps accumulated turns", () => {
    expect(nearestRotation(725, 90)).toBe(810);
  });
});

describe("themes", () => {
  it("falls back to the default theme", () => {
    expect(themeById("nope").id).toBe("orbital");
    expect(themeById("neon").name).toBe("Neon");
  });
  it("all define the same variables", () => {
    const keys = Object.keys(THEMES[0].vars).sort();
    for (const t of THEMES) expect(Object.keys(t.vars).sort()).toEqual(keys);
  });
});

describe("arrangeWheel", () => {
  const settings: WheelItem = { id: "__settings__", name: "Settings", kind: "settings" };
  const user = (n: number): WheelItem[] =>
    Array.from({ length: n }, (_, i) => ({ id: `u${i}`, name: `u${i}`, kind: "url", url: "https://x.y" }));

  it("always puts the settings entry at the bottom", () => {
    for (let count = 0; count <= 12; count++) {
      const { items, offset } = arrangeWheel([...user(count), settings]);
      const n = items.length;
      const k = items.findIndex((i) => i.kind === "settings");
      const p = itemPosition(k, n, 100, offset);
      expect(p.x).toBeCloseTo(0);
      expect(p.y).toBeCloseTo(100); // straight down
      // Pointing straight down selects it.
      expect(hitTest(0, 100, n, layoutFor(n, offset))).toBe(k);
    }
  });

  it("keeps the other items in order, clockwise from the top", () => {
    const { items, offset } = arrangeWheel([...user(4), settings]);
    expect(items.filter((i) => i.kind !== "settings").map((i) => i.id)).toEqual(["u0", "u1", "u2", "u3"]);
    // With 5 slots the first item is just right of the top.
    const first = itemPosition(0, items.length, 100, offset);
    expect(first.y).toBeLessThan(-80);
    expect(first.x).toBeGreaterThan(0);
  });

  it("leaves even counts unturned", () => {
    const { items, offset } = arrangeWheel([...user(3), settings]);
    expect(offset).toBeCloseTo(0);
    expect(items[0].id).toBe("u0");
  });

  it("hit testing agrees with turned positions", () => {
    for (const n of [3, 5, 8, 13]) {
      const { offset } = arrangeWheel([...user(n - 1), settings]);
      const l = layoutFor(n, offset);
      for (let i = 0; i < n; i++) {
        const p = itemPosition(i, n, l.radius, offset);
        expect(hitTest(p.x, p.y, n, l)).toBe(i);
      }
    }
  });
});

describe("split wheel", () => {
  it("puts open apps on the right, configured apps on the left and settings at the bottom", () => {
    const { right, left, settings } = splitSlots(3, 4, true);
    for (const s of right) expect(slotPosition(s.angle, 100).x).toBeGreaterThan(0);
    for (const s of left) expect(slotPosition(s.angle, 100).x).toBeLessThan(0);
    const bottom = slotPosition(settings!.angle, 100);
    expect(bottom.x).toBeCloseTo(0);
    expect(bottom.y).toBeCloseTo(100);
  });

  it("orders both halves from the top down", () => {
    const { right, left } = splitSlots(3, 3, true);
    const ys = (slots: { angle: number }[]) => slots.map((s) => slotPosition(s.angle, 100).y);
    for (const list of [ys(right), ys(left)]) for (let i = 1; i < list.length; i++) expect(list[i]).toBeGreaterThan(list[i - 1]);
  });

  it("keeps a single open app at 3 o'clock without settings", () => {
    const { right } = splitSlots(1, 0, false);
    expect(right[0].angle).toBeCloseTo(Math.PI / 2);
  });

  it("spaces settings like its neighbours", () => {
    const { right, settings } = splitSlots(4, 4, true);
    const gapToSettings = angleDistance(right[3].angle, settings!.angle);
    const gapBetween = angleDistance(right[2].angle, right[3].angle);
    expect(gapToSettings).toBeCloseTo(gapBetween);
  });

  it("picks the slot closest in direction, anywhere outside the hub", () => {
    const { right, left, settings } = splitSlots(2, 2, true);
    const slots = [...right, settings!, ...left];
    expect(pickSlot(0, 2000, slots, 90)).toBe(2); // far below: settings
    expect(pickSlot(400, -300, slots, 90)).toBe(0); // up-right: first open app
    expect(pickSlot(-400, -300, slots, 90)).toBe(3); // up-left: first configured app
    expect(pickSlot(10, 10, slots, 90)).toBeNull();
    expect(pickSlot(400, -300, slots, 90, new Set([1]))).toBe(1);
  });

  it("selects nothing in an empty right half, unless searching", () => {
    const { left, settings } = splitSlots(0, 3, true);
    const slots = [settings!, ...left];
    expect(pickSlot(300, -40, slots, 90)).toBeNull(); // pointing right, nothing open
    expect(pickSlot(300, -40, slots, 90, new Set([0, 1, 2, 3]))).not.toBeNull();
  });

  it("shrinks items rather than running off a small screen", () => {
    const big = splitLayout(6, true, 1728, 1117);
    expect(big.itemSize).toBe(76);
    const crowded = splitLayout(12, true, 1440, 900);
    expect(crowded.itemSize).toBeLessThan(76);
    expect(crowded.radius + crowded.itemSize / 2).toBeLessThan(900 / 2 - 100);
  });
});

describe("configured-only wheel", () => {
  it("goes around the whole ring with settings at the bottom", () => {
    const { items, settings } = fullSlots(5, true);
    expect(settings!.angle).toBeCloseTo(Math.PI);
    const all = [...items.map((s) => s.angle), settings!.angle].sort((a, b) => a - b);
    for (let i = 1; i < all.length; i++) expect(all[i] - all[i - 1]).toBeCloseTo((2 * Math.PI) / 6);
    // Items keep their order clockwise, skipping the settings slot.
    for (let i = 1; i < items.length; i++) {
      const prev = (items[i - 1].angle - items[0].angle + 2 * Math.PI) % (2 * Math.PI);
      const cur = (items[i].angle - items[0].angle + 2 * Math.PI) % (2 * Math.PI);
      expect(cur).toBeGreaterThan(prev);
    }
  });

  it("starts at the top without settings", () => {
    const { items, settings } = fullSlots(4, false);
    expect(settings).toBeNull();
    expect(items[0].angle).toBeCloseTo(0);
    expect(items[1].side).toBe("right");
    expect(items[3].side).toBe("left");
  });
});
