/**
 * Hotkeys as stored in the config: modifiers plus, optionally, one key.
 * Key names are physical positions on a US layout and match the backend's
 * `config::KEY_NAMES`, so the same config works on macOS and Linux.
 * `meta` is ⌘ Command on macOS and Super on Linux.
 */

export interface Hotkey {
  ctrl?: boolean;
  alt?: boolean;
  shift?: boolean;
  meta?: boolean;
  /** A name from KEY_NAMES; null/missing for a modifier-only hotkey. */
  key?: string | null;
}

export type Activation = "hold" | "toggle";

export const DEFAULT_HOTKEY: Hotkey = { alt: true, meta: true, key: null };

export const MODIFIERS = ["ctrl", "alt", "shift", "meta"] as const;
export type Modifier = (typeof MODIFIERS)[number];

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
const DIGITS = "0123456789".split("");
const FKEYS = Array.from({ length: 15 }, (_, i) => `F${i + 1}`);

/** Every key a hotkey can use, in the order the picker lists them. */
export const KEY_NAMES: string[] = [
  "Space",
  ...LETTERS,
  ...DIGITS,
  ...FKEYS,
  "Tab",
  "Return",
  "Backspace",
  "Left",
  "Right",
  "Up",
  "Down",
  "Grave",
  "Minus",
  "Equal",
  "LeftBracket",
  "RightBracket",
  "Backslash",
  "Semicolon",
  "Quote",
  "Comma",
  "Period",
  "Slash",
];

const SPECIAL_CODES: Record<string, string> = {
  Space: "Space",
  Tab: "Tab",
  Enter: "Return",
  Escape: "Escape",
  Backspace: "Backspace",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  ArrowUp: "Up",
  ArrowDown: "Down",
  Backquote: "Grave",
  Minus: "Minus",
  Equal: "Equal",
  BracketLeft: "LeftBracket",
  BracketRight: "RightBracket",
  Backslash: "Backslash",
  Semicolon: "Semicolon",
  Quote: "Quote",
  Comma: "Comma",
  Period: "Period",
  Slash: "Slash",
};

const MODIFIER_CODES = new Set([
  "ShiftLeft",
  "ShiftRight",
  "ControlLeft",
  "ControlRight",
  "AltLeft",
  "AltRight",
  "MetaLeft",
  "MetaRight",
  "OSLeft",
  "OSRight",
]);

/**
 * Key name for a KeyboardEvent.code: null for a modifier key, undefined for a
 * key a hotkey can't use.
 */
export function keyFromCode(code: string): string | null | undefined {
  if (MODIFIER_CODES.has(code)) return null;
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  if (/^F([1-9]|1[0-5])$/.test(code)) return code;
  return SPECIAL_CODES[code];
}

const MAC_SYMBOLS: Record<Modifier, string> = { ctrl: "⌃", alt: "⌥", shift: "⇧", meta: "⌘" };
const MAC_NAMES: Record<Modifier, string> = { ctrl: "Control", alt: "Option", shift: "Shift", meta: "Command" };
const LINUX_NAMES: Record<Modifier, string> = { ctrl: "Ctrl", alt: "Alt", shift: "Shift", meta: "Super" };

const KEY_LABELS: Record<string, string> = {
  Return: "Return",
  Backspace: "Backspace",
  Left: "←",
  Right: "→",
  Up: "↑",
  Down: "↓",
  Grave: "`",
  Minus: "-",
  Equal: "=",
  LeftBracket: "[",
  RightBracket: "]",
  Backslash: "\\",
  Semicolon: ";",
  Quote: "'",
  Comma: ",",
  Period: ".",
  Slash: "/",
};

export function keyLabel(key: string): string {
  return KEY_LABELS[key] ?? key;
}

export function modifierLabel(m: Modifier, os: string): string {
  return os === "macos" ? `${MAC_SYMBOLS[m]} ${MAC_NAMES[m]}` : LINUX_NAMES[m];
}

/** The parts of a hotkey as the user sees them, e.g. ["⌥ Option", "⌘ Command"]. */
export function hotkeyParts(h: Hotkey | undefined, os: string): string[] {
  const hk = h ?? DEFAULT_HOTKEY;
  const parts = MODIFIERS.filter((m) => hk[m]).map((m) => modifierLabel(m, os));
  if (hk.key) parts.push(keyLabel(hk.key));
  return parts;
}

/** e.g. "⌥ Option + ⌘ Command" or "Alt + Space". */
export function formatHotkey(h: Hotkey | undefined, os: string): string {
  return hotkeyParts(h, os).join(" + ");
}

/** Why a hotkey can't be used, or null if it can (same rules as the backend). */
export function hotkeyProblem(h: Hotkey): string | null {
  const mods = MODIFIERS.filter((m) => h[m]).length;
  if (!h.key) return mods >= 1 ? null : "Choose at least one modifier.";
  if (h.key === "Escape") return "Esc closes the shell, so it can't open it.";
  if (!KEY_NAMES.includes(h.key)) return "That key can't be used.";
  if (mods === 0 && !/^F\d+$/.test(h.key)) return "Add a modifier, or it would fire while you type.";
  return null;
}

export function sameHotkey(a: Hotkey | undefined, b: Hotkey | undefined): boolean {
  const x = a ?? DEFAULT_HOTKEY;
  const y = b ?? DEFAULT_HOTKEY;
  return MODIFIERS.every((m) => !!x[m] === !!y[m]) && (x.key ?? null) === (y.key ?? null);
}
