import { useEffect, useState } from "react";
import { cachedIcon, iconFor, type WheelItem } from "../lib/api";
import "./ItemIcon.css";

type IconItem = Pick<WheelItem, "kind" | "name" | "app">;

export function ItemIcon({ item, size = 40 }: { item: IconItem; size?: number }) {
  // Start from the cache: an icon that has loaded once shows on the first frame.
  const [src, setSrc] = useState<string | null>(() => (item.kind === "app" ? (cachedIcon(item.app) ?? null) : null));
  const appKey = item.kind === "app" ? JSON.stringify(item.app ?? null) : "";

  useEffect(() => {
    let current = true;
    const known = item.kind === "app" ? cachedIcon(item.app) : null;
    setSrc(known ?? null);
    if (item.kind === "app" && known === undefined) iconFor(item.app).then((url) => current && setSrc(url));
    return () => {
      current = false;
    };
    // appKey stands in for item.app, which is a new object on every config load.
  }, [item.kind, appKey]);

  return (
    <span className="item-icon" style={{ "--size": `${size}px` } as React.CSSProperties} aria-hidden="true">
      {src ? (
        <img src={src} alt="" draggable={false} />
      ) : item.kind === "url" ? (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
          <circle cx="12" cy="12" r="9" />
          <path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z" />
        </svg>
      ) : item.kind === "settings" ? (
        <GearIcon />
      ) : (
        <span className="letter">{item.name.slice(0, 1).toUpperCase()}</span>
      )}
    </span>
  );
}

export function GearIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
      <circle cx="12" cy="12" r="3.2" />
      <path d="M12 2.8l1.6 2.3 2.7-.6.7 2.7 2.6 1-.6 2.7L21.2 12l-2.2 1.6.6 2.7-2.6 1-.7 2.7-2.7-.6L12 21.2l-1.6-2.3-2.7.6-.7-2.7-2.6-1 .6-2.7L2.8 12 5 10.4l-.6-2.7 2.6-1 .7-2.7 2.7.6z" />
    </svg>
  );
}
