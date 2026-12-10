import { describe, expect, it } from "vitest";
import { arrangeWheel, clampCenter, hitTest, itemPosition, layoutFor, nearestRotation } from "./geometry";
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
    expect(hitTest(0, -(layout.outer + 1), 4, layout)).toBeNull();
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
    expect(themeById("nope").id).toBe("midnight");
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
