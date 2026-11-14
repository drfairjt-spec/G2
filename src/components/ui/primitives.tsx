import React, { useId, useState } from "react";
import { Loader2 } from "lucide-react";

/** Shared building blocks so screens stop hand-building every button and state. */

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "danger-outline" | "success";
const VARIANTS: Record<ButtonVariant, string> = {
  primary: "bg-primary text-white hover:bg-primary-hover shadow-sm",
  secondary: "bg-white text-slate-700 border border-slate-300 hover:bg-slate-50",
  ghost: "bg-transparent text-slate-600 hover:bg-slate-100",
  danger: "bg-rose-600 text-white hover:bg-rose-700 shadow-sm",
  "danger-outline": "bg-white text-rose-600 border border-rose-200 hover:bg-rose-50",
  success: "bg-emerald-600 text-white hover:bg-emerald-700 shadow-sm",
};

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: "sm" | "md";
  loading?: boolean;
  block?: boolean;
}

export function Button({ variant = "primary", size = "md", loading, block, className = "", children, disabled, type = "button", ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`inline-flex items-center justify-center gap-1.5 rounded-xl font-bold transition-colors disabled:opacity-55 whitespace-nowrap
        ${size === "sm" ? "h-9 px-3 text-xs" : "h-11 px-4 text-sm"} ${block ? "w-full" : ""} ${VARIANTS[variant]} ${className}`}
      {...rest}
    >
      {loading && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

/** Label + control + hint + inline error, with the label bound to the control. */
export function Field({ label, hint, error, children, className = "" }: {
  label: React.ReactNode;
  hint?: React.ReactNode;
  error?: string | null;
  className?: string;
  children: (props: { id: string; "aria-invalid"?: boolean; "aria-describedby"?: string }) => React.ReactNode;
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [error ? errorId : null, hint ? hintId : null].filter(Boolean).join(" ") || undefined;
  return (
    <div className={`space-y-1.5 ${className}`}>
      <label htmlFor={id} className="block text-xs font-medium text-slate-700">{label}</label>
      {children({ id, "aria-invalid": error ? true : undefined, "aria-describedby": describedBy })}
      {hint && !error && <p id={hintId} className="text-xs text-slate-500">{hint}</p>}
      {error && <p id={errorId} className="text-xs text-rose-600 font-medium">{error}</p>}
    </div>
  );
}

/** Standard text input styling (h-11, rounded-xl, visible focus). */
export const inputClass =
  "w-full h-11 rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-800 placeholder:text-slate-400 " +
  "focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none aria-[invalid=true]:border-rose-400";

export function EmptyState({ icon: Icon, title, hint, action }: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  hint?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center text-center gap-2 py-10 px-4">
      <span className="w-12 h-12 rounded-full bg-primary-soft text-primary flex items-center justify-center">
        <Icon className="w-6 h-6" />
      </span>
      <p className="text-sm font-bold text-slate-800">{title}</p>
      {hint && <p className="text-xs text-slate-500 max-w-xs leading-relaxed">{hint}</p>}
      {action && <div className="pt-2">{action}</div>}
    </div>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse bg-slate-200/80 rounded-xl ${className}`} aria-hidden />;
}

/** Full-screen-section loading placeholder used while a lazy screen loads. */
export function ScreenSkeleton() {
  return (
    <div className="space-y-4" role="status" aria-label="در حال بارگذاری">
      <Skeleton className="h-28" />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Skeleton className="h-40" />
        <Skeleton className="h-40" />
      </div>
      <Skeleton className="h-64" />
    </div>
  );
}

/**
 * An image that loads lazily and falls back to a neutral placeholder (or the
 * given fallback) when the URL is broken, instead of a broken-image icon.
 */
export function SafeImage({ src, alt, className = "", fallback, ...rest }: React.ImgHTMLAttributes<HTMLImageElement> & { fallback?: React.ReactNode }) {
  const [failed, setFailed] = useState(!src);
  if (failed) {
    return fallback ? <>{fallback}</> : <div className={`bg-slate-100 ${className}`} role="img" aria-label={alt} />;
  }
  return <img src={src} alt={alt} loading="lazy" decoding="async" onError={() => setFailed(true)} className={className} {...rest} />;
}

/** Round avatar with initials when there is no picture or it fails to load. */
export function Avatar({ src, name, className = "w-10 h-10" }: { src?: string; name: string; className?: string }) {
  const initials = (name || "؟").trim().split(/\s+/).slice(0, 2).map(w => w[0]).join("‌");
  return (
    <SafeImage
      src={src}
      alt={name}
      className={`rounded-full object-cover shrink-0 ${className}`}
      fallback={
        <span className={`rounded-full bg-primary-soft text-primary font-bold flex items-center justify-center shrink-0 text-xs ${className}`} role="img" aria-label={name}>
          {initials}
        </span>
      }
    />
  );
}

export function Badge({ tone = "neutral", children, className = "" }: { tone?: "neutral" | "primary" | "success" | "warning" | "danger" | "vip"; children: React.ReactNode; className?: string }) {
  const tones = {
    neutral: "bg-slate-100 text-slate-700",
    primary: "bg-primary-soft text-primary-hover",
    success: "bg-emerald-50 text-emerald-700",
    warning: "bg-amber-50 text-amber-800",
    danger: "bg-rose-50 text-rose-700",
    vip: "bg-amber-100 text-amber-900",
  };
  return <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-caption font-bold whitespace-nowrap ${tones[tone]} ${className}`}>{children}</span>;
}
