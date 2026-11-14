import React, { useEffect, useRef, useState } from "react";
import { ChevronDown, LogOut, UserCircle } from "lucide-react";
import type { User } from "../types";

const ROLE_LABEL: Record<string, string> = {
  manager: "مدیر سالن",
  artist: "آرتیست",
  "service-staff": "پرسنل خدمات",
  client: "مشتری",
};

interface Props {
  user: User;
  onOpenProfile: () => void;
  onLogout: () => void;
}

/** Avatar button that opens a small menu with profile and logout. */
export function AccountMenu({ user, onOpenProfile, onLogout }: Props) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  const roleLabel = ROLE_LABEL[user.role] ?? "";

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`حساب کاربری ${user.name}`}
        className="flex items-center gap-2 h-11 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl px-1.5 sm:px-2.5 cursor-pointer transition-colors"
      >
        <img loading="lazy" decoding="async" src={user.avatar} alt="" className="w-8 h-8 rounded-full object-cover border border-slate-200" />
        <span className="text-right hidden sm:block">
          <span className="block text-xs font-bold text-slate-800 leading-tight">{user.name}</span>
          <span className="block text-caption text-slate-500 font-medium">{roleLabel}</span>
        </span>
        <ChevronDown className={`w-4 h-4 text-slate-400 hidden sm:block transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div role="menu" className="absolute top-full mt-1.5 left-0 z-50 w-56 bg-white border border-slate-200 rounded-2xl shadow-lg p-1.5 animate-toast-in">
          <div className="px-3 py-2 sm:hidden border-b border-slate-100 mb-1">
            <div className="text-xs font-bold text-slate-800">{user.name}</div>
            <div className="text-caption text-slate-500">{roleLabel}</div>
          </div>
          <button
            type="button"
            role="menuitem"
            onClick={() => { setOpen(false); onOpenProfile(); }}
            className="w-full flex items-center gap-2.5 h-11 px-3 rounded-xl text-sm text-right text-slate-700 hover:bg-slate-50"
          >
            <UserCircle className="w-4.5 h-4.5 text-slate-500" />
            پروفایل من
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => { setOpen(false); onLogout(); }}
            className="w-full flex items-center gap-2.5 h-11 px-3 rounded-xl text-sm text-right text-rose-700 hover:bg-rose-50"
          >
            <LogOut className="w-4.5 h-4.5" />
            خروج از حساب
          </button>
        </div>
      )}
    </div>
  );
}
