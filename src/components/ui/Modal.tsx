import React, { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

interface ModalProps {
  open?: boolean;
  onClose: () => void;
  title: React.ReactNode;
  /** Optional line under the title. */
  description?: React.ReactNode;
  /** Extra content beside the title (e.g. an avatar), shown before it in RTL. */
  leading?: React.ReactNode;
  size?: "sm" | "md" | "lg" | "xl";
  children: React.ReactNode;
  /** Sticky footer (actions). */
  footer?: React.ReactNode;
}

/**
 * Dialog behaviour shared by Modal and DialogShell: focus moved in and
 * restored on close, Escape closes, Tab stays inside, body scroll locked.
 */
/** Open dialogs, newest last: only the top one reacts to keys. */
const dialogStack: object[] = [];

export function useDialogBehaviour(open: boolean, panelRef: React.RefObject<HTMLElement | null>, onClose: () => void) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    const token = {};
    dialogStack.push(token);
    const focusables = () =>
      Array.from(panel?.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      ) ?? []);
    (focusables().find(el => el.dataset.autofocus !== undefined) ?? panel)?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (dialogStack[dialogStack.length - 1] !== token) return;
      if (e.key === "Escape") {
        e.stopPropagation();
        onCloseRef.current();
      } else if (e.key === "Tab") {
        const els = focusables();
        if (els.length === 0) return;
        const first = els[0];
        const last = els[els.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      dialogStack.splice(dialogStack.indexOf(token), 1);
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, [open]);
}

/**
 * Accessible wrapper for older overlays that keep their own panel markup:
 * pass the overlay's classes; children are the panel. Gives role="dialog",
 * Escape, backdrop close, focus trap and scroll lock.
 */
export function DialogShell({ onClose, label, className, children, closeOnBackdrop = true }: {
  onClose: () => void;
  /** Accessible name when the panel has no obvious heading. */
  label: string;
  className: string;
  children: React.ReactNode;
  closeOnBackdrop?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useDialogBehaviour(true, ref, onClose);
  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-modal="true"
      aria-label={label}
      tabIndex={-1}
      dir="rtl"
      className={`${className} outline-none overflow-y-auto`}
      onMouseDown={e => { if (closeOnBackdrop && e.target === e.currentTarget) onClose(); }}
    >
      {children}
    </div>,
    document.body,
  );
}

const SIZES = { sm: "sm:max-w-md", md: "sm:max-w-lg", lg: "sm:max-w-2xl", xl: "sm:max-w-4xl" };

/**
 * Accessible dialog: rendered in a portal with role="dialog", a labelled
 * title, Escape and backdrop close, focus moved in and restored on close, a
 * simple focus trap and body scroll lock. A bottom sheet on phones.
 */
export default function Modal({ open = true, onClose, title, description, leading, size = "md", children, footer }: ModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descId = useId();

  useDialogBehaviour(open, panelRef, onClose);

  if (!open) return null;
  return createPortal(
    <div
      className="fixed inset-0 z-[100] bg-slate-900/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center sm:p-4"
      onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        tabIndex={-1}
        dir="rtl"
        className={`bg-white w-full ${SIZES[size]} rounded-t-2xl sm:rounded-2xl shadow-xl text-right flex flex-col max-h-[92dvh] outline-none animate-toast-in`}
      >
        <header className="flex items-start gap-3 px-5 pt-5 pb-3 border-b border-slate-100">
          {leading}
          <div className="flex-1 min-w-0 space-y-0.5">
            <h2 id={titleId} className="text-base font-bold text-slate-900 leading-snug">{title}</h2>
            {description && <p id={descId} className="text-xs text-slate-500 leading-relaxed">{description}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن"
            className="w-9 h-9 -m-1 rounded-full flex items-center justify-center text-slate-500 hover:bg-slate-100 hover:text-slate-800 shrink-0"
          >
            <X className="w-5 h-5" aria-hidden />
          </button>
        </header>
        <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-4">{children}</div>
        {footer && <footer className="px-5 py-3 border-t border-slate-100 pb-safe">{footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}
