import React, { useEffect, useRef, useState } from "react";
import {
  Inbox, Users, Wallet, HeartHandshake, Store, MessagesSquare, Briefcase, Award,
  Percent, Sparkles, UserCircle, MoreHorizontal, CalendarCheck, Home, X,
} from "lucide-react";
import { toPersianDigits } from "../utils/shamsi";

export type TabId =
  | "feed" | "hiring" | "leaderboard" | "inbox" | "profile" | "assistant"
  | "discount" | "finance" | "staff" | "community" | "crm";

type Role = "client" | "artist" | "manager" | "service-staff";

interface NavItem {
  id: TabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: boolean;
}

/**
 * Navigation per role: at most four primary items plus "بیشتر" (more), the
 * same on desktop and phone. Before, each role had its own hand-written tab
 * row twice (desktop and mobile), the manager had ten tabs wrapping onto two
 * rows and no inbox on phones, and labels mixed in English.
 */
const NAV: Record<Role, { primary: NavItem[]; more: NavItem[] }> = {
  manager: {
    primary: [
      { id: "inbox", label: "نوبت‌ها", icon: Inbox, badge: true },
      { id: "staff", label: "پرسنل", icon: Users },
      { id: "finance", label: "مالی", icon: Wallet },
      { id: "crm", label: "مشتریان", icon: HeartHandshake },
    ],
    more: [
      { id: "feed", label: "انجمن", icon: MessagesSquare },
      { id: "hiring", label: "استخدام آرتیست", icon: Briefcase },
      { id: "leaderboard", label: "برترین‌ها", icon: Award },
      { id: "discount", label: "نوبت‌های تخفیف‌دار", icon: Percent },
      { id: "assistant", label: "دستیار هوشمند", icon: Sparkles },
      { id: "profile", label: "پروفایل سالن", icon: UserCircle },
    ],
  },
  artist: {
    primary: [
      { id: "inbox", label: "نوبت‌ها", icon: Inbox, badge: true },
      { id: "finance", label: "درآمد من", icon: Wallet },
      { id: "feed", label: "خانه", icon: Home },
      { id: "profile", label: "پروفایل", icon: UserCircle },
    ],
    more: [
      { id: "discount", label: "نوبت‌های تخفیف‌دار", icon: Percent },
      { id: "assistant", label: "دستیار هوشمند", icon: Sparkles },
    ],
  },
  "service-staff": {
    primary: [
      { id: "inbox", label: "نوبت‌ها", icon: Inbox, badge: true },
      { id: "finance", label: "درآمد من", icon: Wallet },
      { id: "feed", label: "انجمن", icon: MessagesSquare },
      { id: "profile", label: "پروفایل", icon: UserCircle },
    ],
    more: [{ id: "assistant", label: "دستیار هوشمند", icon: Sparkles }],
  },
  client: {
    primary: [
      { id: "feed", label: "سالن‌ها", icon: Store },
      { id: "inbox", label: "نوبت‌های من", icon: CalendarCheck, badge: true },
      { id: "discount", label: "تخفیف‌ها", icon: Percent },
      { id: "community", label: "انجمن", icon: MessagesSquare },
    ],
    more: [
      { id: "profile", label: "پروفایل من", icon: UserCircle },
      { id: "hiring", label: "فرصت‌های شغلی", icon: Briefcase },
      { id: "leaderboard", label: "برترین آرتیست‌ها", icon: Award },
      { id: "assistant", label: "دستیار هوشمند", icon: Sparkles },
    ],
  },
};

export function defaultTabFor(role: string): TabId {
  if (role === "manager" || role === "artist" || role === "service-staff") return "inbox";
  return "feed";
}

interface AppNavProps {
  role: Role;
  activeTab: TabId;
  /** True when the profile tab shows the signed-in user's own profile. */
  ownProfileActive: boolean;
  inboxCount: number;
  onNavigate: (tab: TabId) => void;
}

function useNav(role: Role) {
  return NAV[role] ?? NAV.client;
}

function isActive(item: NavItem, activeTab: TabId, ownProfileActive: boolean) {
  return item.id === "profile" ? activeTab === "profile" && ownProfileActive : activeTab === item.id;
}

function CountBadge({ n, className = "" }: { n: number; className?: string }) {
  if (n <= 0) return null;
  return (
    <span className={`min-w-5 h-5 px-1 rounded-full bg-rose-500 text-white text-caption font-bold flex items-center justify-center leading-none ${className}`}>
      {toPersianDigits(n > 99 ? "99+" : n)}
    </span>
  );
}

/** Desktop tab row (lg and up). */
export function DesktopNav({ role, activeTab, ownProfileActive, inboxCount, onNavigate }: AppNavProps) {
  const { primary, more } = useNav(role);
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const moreActive = more.some(i => isActive(i, activeTab, ownProfileActive));

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!menuRef.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  const itemClass = (active: boolean) =>
    `relative flex items-center gap-2 h-11 px-4 rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${
      active ? "bg-primary-soft text-primary-hover font-bold" : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
    }`;

  return (
    <nav aria-label="بخش‌های اصلی" className="hidden lg:block bg-white border-b border-slate-200">
      <div className="max-w-7xl mx-auto px-6 flex items-center gap-1 py-1.5">
        {primary.map(item => {
          const active = isActive(item, activeTab, ownProfileActive);
          return (
            <button key={item.id} type="button" onClick={() => onNavigate(item.id)} aria-current={active ? "page" : undefined} className={itemClass(active)}>
              <item.icon className="w-4.5 h-4.5" />
              {item.label}
              {item.badge && <CountBadge n={inboxCount} />}
            </button>
          );
        })}
        <div className="relative" ref={menuRef}>
          <button type="button" onClick={() => setOpen(o => !o)} aria-haspopup="menu" aria-expanded={open} className={itemClass(moreActive)}>
            <MoreHorizontal className="w-4.5 h-4.5" />
            بیشتر
          </button>
          {open && (
            <div role="menu" className="absolute top-full mt-1 right-0 z-50 w-60 bg-white border border-slate-200 rounded-2xl shadow-lg p-1.5 animate-toast-in">
              {more.map(item => {
                const active = isActive(item, activeTab, ownProfileActive);
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="menuitem"
                    onClick={() => { setOpen(false); onNavigate(item.id); }}
                    aria-current={active ? "page" : undefined}
                    className={`w-full flex items-center gap-2.5 h-11 px-3 rounded-xl text-sm text-right ${active ? "bg-primary-soft text-primary-hover font-bold" : "text-slate-700 hover:bg-slate-50"}`}
                  >
                    <item.icon className="w-4.5 h-4.5 text-slate-500" />
                    {item.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </nav>
  );
}

/** Phone bottom bar (below lg): four items plus a "more" sheet. */
export function BottomNav({ role, activeTab, ownProfileActive, inboxCount, onNavigate }: AppNavProps) {
  const { primary, more } = useNav(role);
  const [open, setOpen] = useState(false);
  const moreActive = more.some(i => isActive(i, activeTab, ownProfileActive));

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const cell = (active: boolean) =>
    `relative flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 min-h-14 rounded-xl transition-colors ${
      active ? "text-primary" : "text-slate-500 active:bg-slate-100"
    }`;

  return (
    <>
      {open && (
        <div className="lg:hidden fixed inset-0 z-40 bg-slate-900/40" onClick={() => setOpen(false)}>
          <div
            role="menu"
            aria-label="بخش‌های بیشتر"
            onClick={e => e.stopPropagation()}
            className="absolute bottom-0 inset-x-0 bg-white rounded-t-2xl shadow-xl p-3 pb-24 animate-toast-in"
          >
            <div className="flex items-center justify-between px-2 pb-2">
              <span className="text-sm font-bold text-slate-800">بخش‌های بیشتر</span>
              <button type="button" onClick={() => setOpen(false)} aria-label="بستن" className="w-10 h-10 rounded-full flex items-center justify-center text-slate-500 hover:bg-slate-100">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {more.map(item => {
                const active = isActive(item, activeTab, ownProfileActive);
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="menuitem"
                    onClick={() => { setOpen(false); onNavigate(item.id); }}
                    className={`flex flex-col items-center justify-center gap-1.5 h-20 rounded-2xl border text-xs font-medium ${active ? "border-primary bg-primary-soft text-primary-hover" : "border-slate-200 text-slate-700 active:bg-slate-50"}`}
                  >
                    <item.icon className="w-5 h-5" />
                    <span className="text-center leading-tight px-1">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
      <nav aria-label="بخش‌های اصلی" className="lg:hidden fixed bottom-0 inset-x-0 z-50 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe">
        <div className="flex items-stretch gap-1 px-2 py-1">
          {primary.map(item => {
            const active = isActive(item, activeTab, ownProfileActive);
            return (
              <button key={item.id} type="button" onClick={() => onNavigate(item.id)} aria-current={active ? "page" : undefined} className={cell(active)}>
                <span className="relative">
                  <item.icon className="w-5.5 h-5.5" />
                  {item.badge && <CountBadge n={inboxCount} className="absolute -top-1.5 -left-2.5" />}
                </span>
                <span className={`text-caption leading-tight truncate max-w-full ${active ? "font-bold" : "font-medium"}`}>{item.label}</span>
              </button>
            );
          })}
          <button type="button" onClick={() => setOpen(o => !o)} aria-haspopup="menu" aria-expanded={open} className={cell(moreActive || open)}>
            <MoreHorizontal className="w-5.5 h-5.5" />
            <span className={`text-caption leading-tight ${moreActive ? "font-bold" : "font-medium"}`}>بیشتر</span>
          </button>
        </div>
      </nav>
    </>
  );
}
