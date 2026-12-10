import { useEffect, useRef, useState } from "react";
import { normalizeUrl } from "../lib/api";
import { Modal } from "./Modal";

interface Props {
  open: boolean;
  onClose: () => void;
  onAdd: (name: string, url: string) => void;
}

export function AddUrlDialog({ open, onClose, onAdd }: Props) {
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const urlInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setName("");
    setUrl("");
    setError("");
  }, [open]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const href = normalizeUrl(url);
    if (!href) {
      setError("Enter a web address, for example github.com.");
      urlInput.current?.focus();
      return;
    }
    let fallback = href;
    try {
      fallback = new URL(href).hostname.replace(/^www\./, "") || href;
    } catch {
      /* keep href */
    }
    onAdd(name.trim() || fallback, href);
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose} title="Add a website" id="add-url">
      <form className="dialog-body url-form" onSubmit={submit} noValidate>
        <label>
          <span>Address</span>
          <input
            ref={urlInput}
            type="url"
            placeholder="https://example.com"
            autoComplete="url"
            required
            data-autofocus
            value={url}
            aria-invalid={error ? true : undefined}
            aria-describedby="add-url-error"
            onChange={(e) => {
              setUrl(e.target.value);
              setError("");
            }}
          />
        </label>
        <p id="add-url-error" className="field-error" aria-live="polite">
          {error}
        </p>
        <label>
          <span>
            Name <small>(optional)</small>
          </span>
          <input type="text" placeholder="Shown on the wheel" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="dialog-actions">
          <button type="button" className="secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary">
            Add website
          </button>
        </div>
      </form>
    </Modal>
  );
}
