import { AnimatePresence, motion } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import "./Modal.css";

interface Props {
  open: boolean;
  onClose: () => void;
  title: string;
  id: string;
  children: ReactNode;
}

/**
 * A native modal <dialog> (focus containment, inert page, Esc) whose
 * backdrop and panel animate in and out. The dialog stays open until the exit
 * animation has finished, so Esc and outside clicks go through `onClose`.
 */
export function Modal({ open, onClose, title, id, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(open);
  const pressedOutside = useRef(false);

  useEffect(() => {
    if (open) setMounted(true);
  }, [open]);

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (mounted && open && dialog && !dialog.open) {
      dialog.showModal();
      // React's autoFocus doesn't set the attribute the dialog looks for.
      dialog.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    }
  }, [mounted, open]);

  const outside = (e: React.PointerEvent) => {
    const r = panel.current?.getBoundingClientRect();
    return !r || e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };

  if (!mounted) return null;
  return (
    <dialog
      ref={ref}
      className="modal"
      aria-labelledby={`${id}-title`}
      onCancel={(e) => {
        e.preventDefault(); // animate out instead of closing at once
        onClose();
      }}
      onPointerDown={(e) => (pressedOutside.current = outside(e))}
      onPointerUp={(e) => pressedOutside.current && outside(e) && onClose()}
    >
      <AnimatePresence
        onExitComplete={() => {
          ref.current?.close();
          setMounted(false);
        }}
      >
        {open && (
          <motion.div
            key="backdrop"
            className="modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
          />
        )}
        {open && (
          <motion.div
            key="panel"
            ref={panel}
            className="modal-panel"
            initial={{ opacity: 0, y: 12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 520, damping: 36 }}
          >
            <header>
              <h1 id={`${id}-title`}>{title}</h1>
              <button type="button" className="modal-close" aria-label="Close" onClick={onClose}>
                ✕
              </button>
            </header>
            {children}
          </motion.div>
        )}
      </AnimatePresence>
    </dialog>
  );
}
