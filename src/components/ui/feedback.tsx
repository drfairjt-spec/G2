import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { CheckCircle2, AlertCircle, Info, X, AlertTriangle } from "lucide-react";

/**
 * In-app feedback: toasts and a confirm dialog, replacing the browser's
 * alert / confirm / prompt (native popups titled "127.0.0.1 says", which
 * block the page and cannot be styled or read well in RTL).
 *
 * Both work from anywhere, including plain event handlers and non-component
 * code: `toast.success("...")`, `await confirmDialog({...})`. <FeedbackHost/>
 * is rendered once in App.
 */

export type ToastKind = "success" | "error" | "info";
interface ToastItem { id: number; kind: ToastKind; message: string }

let toasts: ToastItem[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(l => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

function dismiss(id: number) {
  toasts = toasts.filter(t => t.id !== id);
  emit();
}

function push(kind: ToastKind, message: string) {
  const id = nextId++;
  toasts = [...toasts.slice(-3), { id, kind, message }];
  emit();
  setTimeout(() => dismiss(id), kind === "error" ? 7000 : 4500);
}

/** Error-sounding Persian messages are shown as errors when no kind is given. */
const ERROR_HINTS = ["لطفا", "لطفاً", "خطا", "نشد", "نامعتبر", "ناموفق", "امکان", "نمی‌توان", "باید", "اجازه", "ابتدا"];

/** Shows a message; the kind is guessed from the text unless given. */
export function toast(message: string, kind?: ToastKind) {
  const guessed = kind ?? (ERROR_HINTS.some(h => message.includes(h)) ? "error" : "success");
  push(guessed, message);
}
toast.success = (message: string) => push("success", message);
toast.error = (message: string) => push("error", message);
toast.info = (message: string) => push("info", message);

// ---------------------------------------------------------------------------
// Confirm dialog (also replaces prompt via `input`)
// ---------------------------------------------------------------------------

export interface ConfirmOptions {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  /** Ask for a value; the promise then resolves to the text (or null if cancelled). */
  input?: { label: string; placeholder?: string; inputMode?: "numeric" | "text"; initial?: string };
}

interface PendingConfirm extends ConfirmOptions { resolve: (v: any) => void }
let pending: PendingConfirm | null = null;
const confirmListeners = new Set<() => void>();
const emitConfirm = () => confirmListeners.forEach(l => l());

export function confirmDialog(opts: ConfirmOptions & { input: NonNullable<ConfirmOptions["input"]> }): Promise<string | null>;
export function confirmDialog(opts: ConfirmOptions): Promise<boolean>;
export function confirmDialog(opts: ConfirmOptions): Promise<any> {
  return new Promise(resolve => {
    pending?.resolve(opts.input ? null : false);
    pending = { ...opts, resolve };
    emitConfirm();
  });
}

function closeConfirm(value: any) {
  const p = pending;
  pending = null;
  emitConfirm();
  p?.resolve(value);
}

const KIND_STYLE: Record<ToastKind, { box: string; icon: React.ReactNode }> = {
  success: { box: "bg-white border-emerald-200 text-slate-800", icon: <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" aria-hidden /> },
  error: { box: "bg-white border-rose-200 text-slate-800", icon: <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" aria-hidden /> },
  info: { box: "bg-white border-sky-200 text-slate-800", icon: <Info className="w-5 h-5 text-primary shrink-0" aria-hidden /> },
};

function ConfirmView({ p }: { p: PendingConfirm }) {
  const [value, setValue] = useState(p.input?.initial ?? "");
  const confirmRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const titleId = "confirm-dialog-title";

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    (p.input ? inputRef.current : confirmRef.current)?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeConfirm(p.input ? null : false);
    };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, [p]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    closeConfirm(p.input ? value : true);
  };

  return (
    <div className="fixed inset-0 z-[120] bg-slate-900/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4" onMouseDown={e => { if (e.target === e.currentTarget) closeConfirm(p.input ? null : false); }}>
      <form
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onSubmit={submit}
        dir="rtl"
        className="bg-white w-full sm:max-w-sm rounded-t-2xl sm:rounded-2xl shadow-xl p-5 space-y-4 text-right animate-toast-in pb-safe"
      >
        <div className="flex items-start gap-3">
          <span className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${p.danger ? "bg-rose-50 text-rose-600" : "bg-primary-soft text-primary"}`}>
            {p.danger ? <AlertTriangle className="w-5 h-5" aria-hidden /> : <Info className="w-5 h-5" aria-hidden />}
          </span>
          <div className="space-y-1 pt-1.5 min-w-0">
            <h2 id={titleId} className="text-sm font-bold text-slate-900">{p.title}</h2>
            {p.message && <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-line">{p.message}</p>}
          </div>
        </div>
        {p.input && (
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-700">{p.input.label}</span>
            <input
              ref={inputRef}
              value={value}
              onChange={e => setValue(e.target.value)}
              inputMode={p.input.inputMode}
              placeholder={p.input.placeholder}
              className="w-full h-11 rounded-xl border border-slate-300 px-3 text-sm focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none"
            />
          </label>
        )}
        <div className="flex gap-2">
          <button
            ref={confirmRef}
            type="submit"
            className={`flex-1 h-11 rounded-xl text-sm font-bold text-white transition-colors ${p.danger ? "bg-rose-600 hover:bg-rose-700" : "bg-primary hover:bg-primary-hover"}`}
          >
            {p.confirmLabel || "تایید"}
          </button>
          <button
            type="button"
            onClick={() => closeConfirm(p.input ? null : false)}
            className="flex-1 h-11 rounded-xl text-sm font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors"
          >
            {p.cancelLabel || "انصراف"}
          </button>
        </div>
      </form>
    </div>
  );
}

/** Renders the toasts and the confirm dialog; mount once at the app root. */
export function FeedbackHost() {
  const items = useSyncExternalStore(subscribe, () => toasts);
  const current = useSyncExternalStore(
    l => { confirmListeners.add(l); return () => confirmListeners.delete(l); },
    () => pending,
  );
  return (
    <>
      <div
        className="fixed z-[130] inset-x-0 bottom-20 lg:bottom-auto lg:top-4 flex flex-col items-center gap-2 px-4 pointer-events-none"
        role="status"
        aria-live="polite"
        dir="rtl"
      >
        {items.map(t => (
          <div
            key={t.id}
            className={`pointer-events-auto w-full max-w-md border rounded-xl shadow-lg px-4 py-3 flex items-start gap-3 animate-toast-in ${KIND_STYLE[t.kind].box}`}
          >
            {KIND_STYLE[t.kind].icon}
            <p className="flex-1 text-sm leading-relaxed">{t.message}</p>
            <button type="button" onClick={() => dismiss(t.id)} aria-label="بستن پیام" className="text-slate-400 hover:text-slate-700 p-0.5 -m-0.5 rounded">
              <X className="w-4 h-4" aria-hidden />
            </button>
          </div>
        ))}
      </div>
      {current && <ConfirmView key={String(current.title) + String(current.message)} p={current} />}
    </>
  );
}
