/**
 * Wheel themes. Each theme is a set of CSS custom properties applied to the
 * overlay; the settings window borrows the accent colour.
 */
export interface Theme {
  id: string;
  name: string;
  description: string;
  vars: {
    /** Dims the screen behind the wheel. */
    "--scrim": string;
    "--disk-bg": string;
    "--disk-ring": string;
    "--disk-shadow": string;
    "--slice-fill": string;
    "--slice-stroke": string;
    "--item-active-bg": string;
    "--item-active-ring": string;
    "--hub-bg": string;
    "--hub-ring": string;
    "--text": string;
    "--text-muted": string;
    "--icon-fg": string;
    "--letter-bg": string;
    "--accent": string;
    /** Extra glow around the hovered item; "none" for flat themes. */
    "--glow": string;
  };
}

export const THEMES: Theme[] = [
  {
    id: "orbital",
    name: "Orbital",
    description: "Holographic HUD with a cyan glow",
    vars: {
      "--scrim": "rgb(4 6 10 / 0.88)",
      "--disk-bg": "radial-gradient(circle, rgb(92 242 255 / 0.08), transparent 65%), rgb(6 10 16 / 0.9)",
      "--disk-ring": "rgb(92 242 255 / 0.22)",
      "--disk-shadow": "0 0 60px rgb(92 242 255 / 0.12)",
      "--slice-fill": "rgb(92 242 255 / 0.09)",
      "--slice-stroke": "rgb(92 242 255 / 0.45)",
      "--item-active-bg": "rgb(92 242 255 / 0.14)",
      "--item-active-ring": "#5cf2ff",
      "--hub-bg": "rgb(6 10 16 / 0.86)",
      "--hub-ring": "rgb(92 242 255 / 0.25)",
      "--text": "#e8f7ff",
      "--text-muted": "#8aa4b4",
      "--icon-fg": "#b9d3e0",
      "--letter-bg": "#12303a",
      "--accent": "#5cf2ff",
      "--glow": "0 0 32px rgb(92 242 255 / 0.4)",
    },
  },
  {
    id: "midnight",
    name: "Midnight",
    description: "Deep navy with a calm blue highlight",
    vars: {
      "--scrim": "rgb(8 10 14 / 0.38)",
      "--disk-bg": "radial-gradient(circle, rgb(255 255 255 / 0.05), transparent 62%), rgb(22 24 31 / 0.84)",
      "--disk-ring": "rgb(255 255 255 / 0.08)",
      "--disk-shadow": "0 30px 80px rgb(0 0 0 / 0.45)",
      "--slice-fill": "rgb(120 160 255 / 0.16)",
      "--slice-stroke": "rgb(140 175 255 / 0.35)",
      "--item-active-bg": "rgb(255 255 255 / 0.1)",
      "--item-active-ring": "rgb(140 175 255 / 0.85)",
      "--hub-bg": "rgb(12 13 18 / 0.72)",
      "--hub-ring": "rgb(255 255 255 / 0.06)",
      "--text": "#ffffff",
      "--text-muted": "rgb(255 255 255 / 0.55)",
      "--icon-fg": "#dbe4ff",
      "--letter-bg": "#39405a",
      "--accent": "#6d8dff",
      "--glow": "none",
    },
  },
  {
    id: "frost",
    name: "Frost",
    description: "Bright frosted glass for light desktops",
    vars: {
      "--scrim": "rgb(240 244 250 / 0.35)",
      "--disk-bg": "radial-gradient(circle, rgb(255 255 255 / 0.9), rgb(255 255 255 / 0.7) 70%), rgb(250 251 253 / 0.8)",
      "--disk-ring": "rgb(20 30 60 / 0.1)",
      "--disk-shadow": "0 30px 70px rgb(40 60 100 / 0.22)",
      "--slice-fill": "rgb(45 110 255 / 0.12)",
      "--slice-stroke": "rgb(45 110 255 / 0.3)",
      "--item-active-bg": "rgb(255 255 255 / 0.95)",
      "--item-active-ring": "rgb(45 110 255 / 0.9)",
      "--hub-bg": "rgb(255 255 255 / 0.92)",
      "--hub-ring": "rgb(20 30 60 / 0.08)",
      "--text": "#0f172a",
      "--text-muted": "rgb(15 23 42 / 0.55)",
      "--icon-fg": "#2a4fb8",
      "--letter-bg": "#dbe4f5",
      "--accent": "#2d6eff",
      "--glow": "0 8px 24px rgb(45 110 255 / 0.25)",
    },
  },
  {
    id: "neon",
    name: "Neon",
    description: "Black glass with magenta and cyan glow",
    vars: {
      "--scrim": "rgb(5 0 12 / 0.5)",
      "--disk-bg": "radial-gradient(circle, rgb(255 0 200 / 0.08), transparent 65%), rgb(8 4 16 / 0.9)",
      "--disk-ring": "rgb(0 240 255 / 0.35)",
      "--disk-shadow": "0 0 40px rgb(255 0 200 / 0.25), 0 0 90px rgb(0 240 255 / 0.15)",
      "--slice-fill": "rgb(255 0 200 / 0.18)",
      "--slice-stroke": "rgb(255 60 220 / 0.7)",
      "--item-active-bg": "rgb(255 0 200 / 0.14)",
      "--item-active-ring": "rgb(0 240 255 / 0.95)",
      "--hub-bg": "rgb(10 0 20 / 0.85)",
      "--hub-ring": "rgb(255 0 200 / 0.4)",
      "--text": "#f6f0ff",
      "--text-muted": "rgb(0 240 255 / 0.7)",
      "--icon-fg": "#7df9ff",
      "--letter-bg": "#3a0a4a",
      "--accent": "#ff3cd2",
      "--glow": "0 0 18px rgb(0 240 255 / 0.65)",
    },
  },
  {
    id: "sunset",
    name: "Sunset",
    description: "Warm plum fading into amber",
    vars: {
      "--scrim": "rgb(30 8 20 / 0.35)",
      "--disk-bg": "radial-gradient(circle at 50% 30%, rgb(255 170 90 / 0.25), transparent 60%), linear-gradient(160deg, rgb(70 20 60 / 0.9), rgb(40 12 40 / 0.9))",
      "--disk-ring": "rgb(255 190 120 / 0.2)",
      "--disk-shadow": "0 30px 80px rgb(60 10 30 / 0.5)",
      "--slice-fill": "rgb(255 150 70 / 0.2)",
      "--slice-stroke": "rgb(255 180 110 / 0.5)",
      "--item-active-bg": "rgb(255 200 150 / 0.14)",
      "--item-active-ring": "rgb(255 170 90 / 0.95)",
      "--hub-bg": "rgb(40 10 35 / 0.8)",
      "--hub-ring": "rgb(255 190 120 / 0.15)",
      "--text": "#fff4ea",
      "--text-muted": "rgb(255 220 190 / 0.65)",
      "--icon-fg": "#ffd2a8",
      "--letter-bg": "#6b2a4f",
      "--accent": "#ff9a4d",
      "--glow": "0 0 22px rgb(255 150 70 / 0.4)",
    },
  },
  {
    id: "forest",
    name: "Forest",
    description: "Dark moss green with a mint accent",
    vars: {
      "--scrim": "rgb(4 12 8 / 0.4)",
      "--disk-bg": "radial-gradient(circle, rgb(120 255 190 / 0.05), transparent 62%), rgb(14 26 20 / 0.88)",
      "--disk-ring": "rgb(150 255 200 / 0.1)",
      "--disk-shadow": "0 30px 80px rgb(0 0 0 / 0.45)",
      "--slice-fill": "rgb(90 230 160 / 0.15)",
      "--slice-stroke": "rgb(110 240 175 / 0.4)",
      "--item-active-bg": "rgb(150 255 200 / 0.1)",
      "--item-active-ring": "rgb(110 240 175 / 0.9)",
      "--hub-bg": "rgb(8 18 13 / 0.78)",
      "--hub-ring": "rgb(150 255 200 / 0.08)",
      "--text": "#eafff3",
      "--text-muted": "rgb(200 255 225 / 0.55)",
      "--icon-fg": "#b8f5d4",
      "--letter-bg": "#24493a",
      "--accent": "#3ccf8e",
      "--glow": "none",
    },
  },
  {
    id: "contrast",
    name: "High contrast",
    description: "Solid black and white, easiest to read",
    vars: {
      "--scrim": "rgb(0 0 0 / 0.55)",
      "--disk-bg": "#000000",
      "--disk-ring": "#ffffff",
      "--disk-shadow": "none",
      "--slice-fill": "rgb(255 255 0 / 0.22)",
      "--slice-stroke": "#ffff00",
      "--item-active-bg": "#1a1a1a",
      "--item-active-ring": "#ffff00",
      "--hub-bg": "#000000",
      "--hub-ring": "#ffffff",
      "--text": "#ffffff",
      "--text-muted": "#e6e6e6",
      "--icon-fg": "#ffffff",
      "--letter-bg": "#333333",
      "--accent": "#ffd400",
      "--glow": "none",
    },
  },
];

export const DEFAULT_THEME = THEMES[0];

export function themeById(id: string | undefined): Theme {
  return THEMES.find((t) => t.id === id) ?? DEFAULT_THEME;
}

/** How much the theme dims the screen behind the shell, 0–1 (the alpha of its scrim). */
export function scrimOpacity(theme: Theme): number {
  const m = theme.vars["--scrim"].match(/\/\s*([\d.]+)\s*\)\s*$/);
  return m ? Number(m[1]) : 1;
}

/** The theme's scrim colour with its alpha replaced by `opacity` (0–1). */
export function scrimWithOpacity(theme: Theme, opacity: number): string {
  const a = Math.min(1, Math.max(0, opacity));
  const m = theme.vars["--scrim"].match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/);
  return m ? `rgb(${m[1]} ${m[2]} ${m[3]} / ${a})` : theme.vars["--scrim"];
}

/**
 * Apply a theme's variables to an element (the document root by default).
 * `backgroundOpacity` (0–100) overrides how much the theme dims the screen.
 */
export function applyTheme(theme: Theme, el: HTMLElement = document.documentElement, backgroundOpacity?: number | null) {
  for (const [key, value] of Object.entries(theme.vars)) el.style.setProperty(key, value);
  if (backgroundOpacity != null) el.style.setProperty("--scrim", scrimWithOpacity(theme, backgroundOpacity / 100));
  el.dataset.theme = theme.id;
}
