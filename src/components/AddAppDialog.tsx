import { useEffect, useMemo, useState } from "react";
import { api, type CatalogApp } from "../lib/api";
import { ItemIcon } from "./ItemIcon";
import { Modal } from "./Modal";

interface Props {
  open: boolean;
  onClose: () => void;
  onPick: (app: CatalogApp) => void;
}

let catalog: Promise<CatalogApp[]> | null = null;

export function AddAppDialog({ open, onClose, onPick }: Props) {
  const [apps, setApps] = useState<CatalogApp[] | null>(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!open) return;
    setQuery("");
    catalog ??= api.listApps();
    catalog.then(setApps).catch(() => setApps([]));
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (apps ?? []).filter((a) => !q || a.name.toLowerCase().includes(q) || a.detail.toLowerCase().includes(q));
  }, [apps, query]);

  const pick = (app: CatalogApp) => {
    onPick(app);
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose} title="Add an app" id="add-app">
      <div className="dialog-body">
        <input
          type="search"
          placeholder="Search apps"
          aria-label="Search apps"
          data-autofocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && filtered[0] && pick(filtered[0])}
        />
        {apps === null ? (
          <p className="empty">Looking for installed apps…</p>
        ) : filtered.length === 0 ? (
          <p className="empty">No apps match “{query}”.</p>
        ) : (
          <ul className="app-list">
            {filtered.map((app) => (
              <li key={app.detail}>
                <button type="button" onClick={() => pick(app)}>
                  <ItemIcon item={{ kind: "app", name: app.name, app: app.app }} size={32} />
                  <span className="text">
                    <span className="name">{app.name}</span>
                    <span className="detail">{app.detail}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}
