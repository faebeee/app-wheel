import { motion } from "motion/react";
import { THEMES, themeById } from "../lib/themes";

const DOTS = 6;

/** Radio group of themes, each shown as a small wheel in its own colours. */
export function ThemePicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const selected = themeById(value).id;
  return (
    <div className="themes" role="radiogroup" aria-label="Wheel theme">
      {THEMES.map((theme) => (
        <label key={theme.id} className={`theme${theme.id === selected ? " selected" : ""}`}>
          <input
            type="radio"
            name="theme"
            value={theme.id}
            checked={theme.id === selected}
            onChange={() => onChange(theme.id)}
            className="sr-only"
          />
          <span className="theme-preview" style={theme.vars as React.CSSProperties} aria-hidden="true">
            <span className="mini-disk">
              {Array.from({ length: DOTS }, (_, i) => {
                const a = -Math.PI / 2 + (i * 2 * Math.PI) / DOTS;
                return (
                  <span
                    key={i}
                    className={`mini-dot${i === 1 ? " active" : ""}`}
                    style={{ left: `${50 + Math.cos(a) * 33}%`, top: `${50 + Math.sin(a) * 33}%` }}
                  />
                );
              })}
              <span className="mini-hub" />
            </span>
          </span>
          <span className="theme-name">{theme.name}</span>
          <span className="theme-desc">{theme.description}</span>
          {theme.id === selected && (
            <motion.span
              layoutId="theme-ring"
              className="theme-ring"
              transition={{ type: "spring", stiffness: 500, damping: 38 }}
            />
          )}
        </label>
      ))}
    </div>
  );
}
