import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  Inbox, Users, Wallet, HeartHandshake, Store, MessagesSquare, Briefcase, Award,
  Percent, Sparkles, UserCircle, MoreHorizontal, CalendarCheck, Home, X, LogIn, LogOut, Crown,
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
  /** False hides the AI assistant entry (Gemini unreachable or not configured). */
  assistantAvailable?: boolean;
}

function useNav(role: Role, assistantAvailable = true) {
  const nav = NAV[role] ?? NAV.client;
  if (assistantAvailable) return nav;
  return { primary: nav.primary, more: nav.more.filter(i => i.id !== "assistant") };
}

function isActive(item: NavItem, activeTab: TabId, ownProfileActive: boolean) {
  return item.id === "profile" ? activeTab === "profile" && ownProfileActive : activeTab === item.id;
}

function CountBadge({ n, className = "" }: { n: number; className?: string }) {
  if (n <= 0) return null;
  return (
    <span className={`min-w-5 h-5 px-1 rounded-full bg-red-500 text-white text-caption font-bold flex items-center justify-center leading-none ${className}`}>
      {toPersianDigits(n > 99 ? "99+" : n)}
    </span>
  );
}

/** Desktop tab row (lg and up). */
export function DesktopNav({ role, activeTab, ownProfileActive, inboxCount, onNavigate, assistantAvailable }: AppNavProps) {
  const { primary, more } = useNav(role, assistantAvailable);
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
export function BottomNav({ role, activeTab, ownProfileActive, inboxCount, onNavigate, assistantAvailable }: AppNavProps) {
  const { primary, more } = useNav(role, assistantAvailable);
  const [open, setOpen] = useState(false);
  const reduce = useReducedMotion();
  const moreActive = more.some(i => isActive(i, activeTab, ownProfileActive));

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  // v2: floating dark bar; the active item gets a pink pill that slides between tabs.
  const cell = (active: boolean) =>
    `relative flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 min-h-14 rounded-2xl transition-colors ${
      active ? "text-white" : "text-slate-400 active:bg-white/10"
    }`;
  const pill = (
    <motion.span
      layoutId="bottom-nav-active"
      transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 34 }}
      className="absolute inset-x-1 inset-y-1 rounded-2xl bg-primary/90 -z-10"
      aria-hidden
    />
  );

  return (
    <>
      {open && (
        <div className="lg:hidden fixed inset-0 z-40 bg-slate-900/40" onClick={() => setOpen(false)}>
          <div
            role="menu"
            aria-label="بخش‌های بیشتر"
            onClick={e => e.stopPropagation()}
            className="absolute bottom-0 inset-x-0 bg-white rounded-t-3xl shadow-xl p-3 pb-28 animate-toast-in"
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
      <nav aria-label="بخش‌های اصلی" className="lg:hidden fixed bottom-3 inset-x-3 z-50 rounded-3xl bg-slate-900/95 backdrop-blur-md shadow-[0_20px_40px_rgba(15,23,42,.3)] pb-safe">
        <div className="relative isolate flex items-stretch gap-1 px-1.5 py-1.5">
          {primary.map(item => {
            const active = isActive(item, activeTab, ownProfileActive);
            return (
              <button key={item.id} type="button" onClick={() => onNavigate(item.id)} aria-current={active ? "page" : undefined} className={cell(active)}>
                {active && pill}
                <span className="relative">
                  <item.icon className="w-5.5 h-5.5" />
                  {item.badge && <CountBadge n={inboxCount} className="absolute -top-1.5 -left-2.5" />}
                </span>
                <span className={`text-caption leading-tight truncate max-w-full ${active ? "font-bold" : "font-medium"}`}>{item.label}</span>
              </button>
            );
          })}
          <button type="button" onClick={() => setOpen(o => !o)} aria-haspopup="menu" aria-expanded={open} className={cell(moreActive || open)}>
            {moreActive && !open && pill}
            <MoreHorizontal className="w-5.5 h-5.5" />
            <span className={`text-caption leading-tight ${moreActive ? "font-bold" : "font-medium"}`}>بیشتر</span>
          </button>
        </div>
      </nav>
    </>
  );
}

interface SideMenuProps {
  open: boolean;
  onClose: () => void;
  /** Null for a guest. */
  user: { name: string; avatar?: string; role: string; salonName?: string; title?: string } | null;
  activeTab: TabId;
  inboxCount: number;
  assistantAvailable: boolean;
  onNavigate: (tab: TabId) => void;
  onLogin: () => void;
  onLogout: () => void;
}

const GUEST_LINKS: NavItem[] = [
  { id: "feed", label: "کشف سالن‌ها", icon: Store },
  { id: "discount", label: "نوبت‌های تخفیف‌دار", icon: Percent },
  { id: "community", label: "انجمن زیبایی", icon: MessagesSquare },
  { id: "leaderboard", label: "برترین آرتیست‌ها", icon: Award },
  { id: "hiring", label: "فرصت‌های شغلی", icon: Briefcase },
];

const ROLE_LABEL: Record<string, string> = { manager: "مدیر سالن", artist: "آرتیست", "service-staff": "پرسنل خدمات", client: "مشتری" };

/**
 * v2 slide-out menu (Figma "Mobile · slide menu"): slides in from the right,
 * lists every section for the role (or the public sections for a guest),
 * and closes on scrim tap, Escape or navigation.
 */
export function SideMenu({ open, onClose, user, activeTab, inboxCount, assistantAvailable, onNavigate, onLogin, onLogout }: SideMenuProps) {
  const reduce = useReducedMotion();
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panelRef.current?.querySelector<HTMLElement>("button")?.focus();
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [open, onClose]);

  const nav = user ? navItemsFor(user.role as Role, assistantAvailable) : GUEST_LINKS;
  const go = (id: TabId) => { onClose(); onNavigate(id); };
  const spring = reduce ? { duration: 0 } : { type: "spring" as const, stiffness: 380, damping: 34 };

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[60]" dir="rtl">
          <motion.div
            className="absolute inset-0 bg-slate-900/55"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            transition={{ duration: reduce ? 0 : 0.2 }}
            onClick={onClose}
          />
          <motion.div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-label="منوی اصلی"
            initial={{ x: "100%" }} animate={{ x: 0 }} exit={{ x: "100%" }}
            transition={spring}
            className="absolute top-0 right-0 bottom-0 w-[86%] max-w-80 bg-white rounded-l-[1.75rem] shadow-[-30px_0_60px_rgba(15,23,42,.35)] flex flex-col overflow-y-auto"
          >
            <div className="flex items-center justify-between px-5 pt-5">
              <span className="flex items-center gap-2 text-base font-black text-slate-900"><img src="/logo.jpg" alt="" aria-hidden="true" className="h-10 w-10 rounded-lg object-contain" />لجندین</span>
              <button type="button" onClick={onClose} aria-label="بستن منو" className="w-10 h-10 rounded-full flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-4 pt-3">
              {user ? (
                <div className="flex items-center gap-3 p-3.5 rounded-2xl bg-linear-to-br from-primary to-berry-deep text-white">
                  {user.avatar
                    ? <img src={user.avatar} alt="" className="w-12 h-12 rounded-2xl object-cover border-2 border-white/40" />
                    : <span className="w-12 h-12 rounded-2xl bg-white/20 flex items-center justify-center font-black">{user.name.slice(0, 1)}</span>}
                  <div className="min-w-0">
                    <div className="font-black truncate">{user.name}</div>
                    <div className="text-caption text-white/80 truncate">{ROLE_LABEL[user.role] || ""}{user.salonName ? ` · ${user.salonName}` : ""}</div>
                  </div>
                </div>
              ) : (
                <div className="p-4 rounded-2xl bg-linear-to-br from-primary to-berry-deep text-white space-y-3">
                  <div className="font-black">به لجندین خوش آمدید</div>
                  <p className="text-caption text-white/85">برای رزرو و پیگیری نوبت وارد شوید.</p>
                  <button type="button" onClick={() => { onClose(); onLogin(); }} className="w-full h-11 rounded-xl bg-white text-primary-hover text-sm font-black flex items-center justify-center gap-2 cursor-pointer">
                    <LogIn className="w-4 h-4" />ورود به حساب
                  </button>
                </div>
              )}
            </div>

            <nav aria-label="بخش‌ها" className="px-3 pt-4 space-y-1">
              {nav.map((item, i) => {
                const active = activeTab === item.id;
                return (
                  <motion.button
                    key={item.id}
                    type="button"
                    onClick={() => go(item.id)}
                    aria-current={active ? "page" : undefined}
                    initial={reduce ? false : { opacity: 0, x: 24 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: reduce ? 0 : 0.05 + i * 0.04, duration: 0.25 }}
                    className={`w-full flex items-center gap-3 h-12 px-3 rounded-2xl text-sm text-right cursor-pointer ${active ? "bg-primary-soft text-primary-hover font-black" : "text-slate-700 font-semibold hover:bg-slate-50"}`}
                  >
                    <span className={`w-9 h-9 rounded-xl flex items-center justify-center ${active ? "bg-primary text-white" : "bg-slate-100 text-slate-500"}`}>
                      <item.icon className="w-4.5 h-4.5" />
                    </span>
                    {item.label}
                    {item.badge && inboxCount > 0 && <CountBadge n={inboxCount} className="mr-auto" />}
                  </motion.button>
                );
              })}
            </nav>

            <div className="mt-auto p-4 space-y-3">
              <div className="rounded-2xl p-4 bg-vip text-amber-950">
                <div className="flex items-center gap-2 font-black"><Crown className="w-4 h-4" />لجندین VIP</div>
                <p className="text-caption mt-1">نوبت‌های ویژه و تخفیف اختصاصی برای اعضای VIP.</p>
              </div>
              {user && (
                <button type="button" onClick={() => { onClose(); onLogout(); }} className="w-full h-11 rounded-xl border border-slate-200 text-slate-600 text-sm font-bold flex items-center justify-center gap-2 hover:bg-slate-50 cursor-pointer">
                  <LogOut className="w-4 h-4" />خروج از حساب کاربری
                </button>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

/** Every section for a role, primary first. */
function navItemsFor(role: Role, assistantAvailable: boolean): NavItem[] {
  const nav = NAV[role] ?? NAV.client;
  return [...nav.primary, ...nav.more].filter(i => assistantAvailable || i.id !== "assistant");
}
