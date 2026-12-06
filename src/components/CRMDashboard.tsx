import React, { useCallback, useEffect, useMemo, useState } from "react";
import { DialogShell } from "./ui/Modal";
import {
  HeartHandshake, Users, TrendingUp, AlertTriangle, Repeat, Wallet, CalendarClock, Cake,
  RefreshCw, X, Send, Copy, Check, Phone, MessageSquare, StickyNote, Gift, Tag, Plus, Megaphone,
  CheckCircle2, Circle, Trash2, Star
} from "lucide-react";
import { User } from "../types";
import { apiJson } from "../utils/api";
import { toPersianDigits, formatToman, gregorianToJalali } from "../utils/shamsi";

type Segment = "champions" | "loyal" | "new" | "promising" | "at_risk" | "hibernating" | "lost" | "prospect";

interface SegmentMeta {
  key: Segment;
  label: string;
  action: string;
  template: string;
}

interface Summary {
  salonName: string;
  totalCustomers: number;
  activeCustomers: number;
  repeatRate: number;
  averageLifetimeValue: number;
  revenueLast365: number;
  revenueAtRisk: number;
  atRiskCount: number;
  rebookingOverdueCount: number;
  upcomingBirthdays: number;
  openFollowUps: number;
  overdueFollowUps: number;
  consentedCustomers: number;
  segments: Record<Segment, number>;
  segmentMeta: SegmentMeta[];
}

interface Customer {
  id: string;
  name: string;
  phone: string;
  avatar: string | null;
  city: string | null;
  segment: Segment;
  segmentLabel: string;
  nextBestAction: string;
  totalVisits: number;
  lifetimeSpend: number;
  spendLast365: number;
  lastVisit?: string;
  daysSinceLastVisit?: number;
  avgVisitIntervalDays?: number;
  nextVisitDue?: string;
  rebookingOverdue: boolean;
  upcomingBookings: number;
  openRequests: number;
  cancellationRate: number;
  favoriteService?: string;
  favoriteArtistName?: string;
  points: number;
  tier: string;
  tags: string[];
  birthday: string | null;
  daysUntilBirthday: number | null;
  marketingConsent: boolean;
  openFollowUps: number;
  overdueFollowUps: number;
}

interface Interaction {
  id: string;
  type: "note" | "call" | "sms" | "visit" | "follow_up" | "campaign";
  content: string;
  due_date: string | null;
  completed_at: string | null;
  created_at: string;
}

interface CustomerDetail extends Customer {
  notes: string;
  preferredArtistId: string | null;
  suggestedMessage: string;
  staff: { id: string; name: string }[];
  history: { id: string; serviceType: string; preferredDate: string; status: string; price: number; staffName: string }[];
  interactions: Interaction[];
  loyaltyLedger: { id: string; points: number; reason: string; created_at: string }[];
}

const SEGMENT_STYLE: Record<Segment, string> = {
  champions: "bg-amber-50 text-amber-700 border-amber-200",
  loyal: "bg-emerald-50 text-emerald-700 border-emerald-200",
  new: "bg-primary-soft text-primary-hover border-primary/25",
  promising: "bg-primary-soft text-primary-hover border-primary/25",
  at_risk: "bg-red-50 text-red-700 border-red-200",
  hibernating: "bg-slate-100 text-slate-600 border-slate-200",
  lost: "bg-zinc-100 text-zinc-500 border-zinc-200",
  prospect: "bg-violet-50 text-violet-700 border-violet-200",
};

const INTERACTION_LABEL: Record<Interaction["type"], { label: string; icon: React.ElementType }> = {
  note: { label: "یادداشت", icon: StickyNote },
  call: { label: "تماس تلفنی", icon: Phone },
  sms: { label: "پیامک", icon: MessageSquare },
  visit: { label: "مراجعه", icon: Users },
  follow_up: { label: "پیگیری", icon: CalendarClock },
  campaign: { label: "کمپین", icon: Megaphone },
};

const fa = (n: number | string) => toPersianDigits(n);
const percent = (x: number) => `${fa(Math.round(x * 100))}٪`;

function shamsiInDays(days: number): string {
  const d = new Date(Date.now() + days * 86_400_000);
  const [y, m, dd] = gregorianToJalali(d.getFullYear(), d.getMonth() + 1, d.getDate());
  return `${y}/${String(m).padStart(2, "0")}/${String(dd).padStart(2, "0")}`;
}

function Kpi({ icon: Icon, label, value, hint, tone = "sky" }: { icon: React.ElementType; label: string; value: string; hint?: string; tone?: "sky" | "rose" | "amber" | "emerald" }) {
  const tones = {
    sky: "bg-primary-soft text-primary",
    rose: "bg-red-50 text-red-600",
    amber: "bg-amber-50 text-amber-600",
    emerald: "bg-emerald-50 text-emerald-600",
  };
  return (
    <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-xs flex items-start gap-3">
      <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${tones[tone]}`}>
        <Icon className="w-4.5 h-4.5" />
      </div>
      <div className="min-w-0">
        <p className="text-xs font-bold text-slate-500">{label}</p>
        <p className="text-sm font-black text-slate-900 mt-0.5 truncate">{value}</p>
        {hint && <p className="text-caption font-bold text-slate-400 mt-0.5">{hint}</p>}
      </div>
    </div>
  );
}

export default function CRMDashboard({ currentUser }: { currentUser: User }) {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [segmentFilter, setSegmentFilter] = useState<Segment | "all" | "attention">("all");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [campaignOpen, setCampaignOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [s, c] = await Promise.all([
        apiJson<Summary>("/api/crm/summary"),
        apiJson<Customer[]>("/api/crm/customers"),
      ]);
      setSummary(s);
      setCustomers(c);
    } catch (e: any) {
      setError(e.message || "خطا در دریافت اطلاعات CRM");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, currentUser.id]);

  const visible = useMemo(() => {
    const q = search.trim();
    return customers.filter(c => {
      if (segmentFilter === "attention" && !(c.rebookingOverdue || c.overdueFollowUps > 0 || (c.daysUntilBirthday ?? 99) <= 14)) return false;
      if (segmentFilter !== "all" && segmentFilter !== "attention" && c.segment !== segmentFilter) return false;
      if (q && !c.name.includes(q) && !c.phone.includes(q) && !c.tags.some(t => t.includes(q))) return false;
      return true;
    });
  }, [customers, segmentFilter, search]);

  if (loading && !summary) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center text-xs font-bold text-slate-500">
        <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-3 text-primary" />
        در حال بارگذاری باشگاه مشتریان...
      </div>
    );
  }

  if (error && !summary) {
    return (
      <div className="bg-white border border-red-200 rounded-2xl p-8 text-center space-y-3">
        <AlertTriangle className="w-6 h-6 text-red-500 mx-auto" />
        <p className="text-xs font-bold text-red-700">{error}</p>
        <button onClick={load} className="text-xs font-bold text-primary cursor-pointer">تلاش مجدد</button>
      </div>
    );
  }

  const s = summary!;
  const attentionCount = customers.filter(c => c.rebookingOverdue || c.overdueFollowUps > 0 || (c.daysUntilBirthday ?? 99) <= 14).length;

  return (
    <div className="space-y-5 animate-fade-in" dir="rtl">
      {/* Header */}
      <div className="bg-gradient-to-l from-primary to-primary-hover rounded-2xl p-5 text-white flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-white/15 flex items-center justify-center">
            <HeartHandshake className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-black">باشگاه مشتریان</h1>
            <p className="text-xs font-bold text-primary-soft mt-0.5">{s.salonName} • بخش‌بندی هوشمند RFM، وفاداری و پیگیری مشتریان</p>
          </div>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => setCampaignOpen(true)}
            className="bg-white text-primary-hover font-bold text-xs px-4 py-2.5 rounded-xl flex items-center gap-1.5 shadow-md cursor-pointer active:scale-95 transition-all"
          >
            <Megaphone className="w-4 h-4" /> کمپین هدفمند
          </button>
          <button
            onClick={load}
            className="bg-white/15 hover:bg-white/25 text-white font-bold text-xs px-3 py-2.5 rounded-xl flex items-center gap-1.5 cursor-pointer"
            title="به‌روزرسانی"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Kpi icon={Users} label="کل مشتریان" value={`${fa(s.totalCustomers)} نفر`} hint={`${fa(s.activeCustomers)} نفر فعال در ۹۰ روز اخیر`} />
        <Kpi icon={Repeat} label="نرخ بازگشت مشتری" value={percent(s.repeatRate)} hint="مشتریان با ۲ مراجعه یا بیشتر" tone="emerald" />
        <Kpi icon={Wallet} label="ارزش طول عمر میانگین (CLV)" value={formatToman(s.averageLifetimeValue)} hint={`درآمد ۱۲ ماه: ${formatToman(s.revenueLast365)}`} tone="amber" />
        <Kpi icon={AlertTriangle} label="درآمد در معرض ریزش" value={formatToman(s.revenueAtRisk)} hint={`${fa(s.atRiskCount)} مشتری در معرض ریزش`} tone="rose" />
      </div>

      {/* Alerts strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="bg-white border border-slate-200/80 rounded-2xl p-3.5 flex items-center gap-2.5 text-xs font-bold text-slate-700">
          <CalendarClock className="w-4 h-4 text-red-500" />
          <span>{fa(s.rebookingOverdueCount)} مشتری از چرخه مراجعه همیشگی خود عقب افتاده‌اند</span>
        </div>
        <div className="bg-white border border-slate-200/80 rounded-2xl p-3.5 flex items-center gap-2.5 text-xs font-bold text-slate-700">
          <CheckCircle2 className="w-4 h-4 text-primary" />
          <span>{fa(s.openFollowUps)} پیگیری باز{s.overdueFollowUps > 0 && <b className="text-red-600"> ({fa(s.overdueFollowUps)} مورد سررسید گذشته)</b>}</span>
        </div>
        <div className="bg-white border border-slate-200/80 rounded-2xl p-3.5 flex items-center gap-2.5 text-xs font-bold text-slate-700">
          <Cake className="w-4 h-4 text-amber-500" />
          <span>{fa(s.upcomingBirthdays)} تولد در ۱۴ روز آینده • {fa(s.consentedCustomers)} مشتری با رضایت دریافت پیامک</span>
        </div>
      </div>

      {/* Segment filter */}
      <div className="bg-white border border-slate-200/80 rounded-2xl p-3 shadow-xs space-y-3">
        <div className="flex flex-wrap gap-1.5">
          <button
            onClick={() => setSegmentFilter("all")}
            className={`text-xs font-bold px-3 py-1.5 rounded-lg border cursor-pointer ${segmentFilter === "all" ? "bg-primary text-white border-primary" : "bg-white text-slate-600 border-slate-200"}`}
          >
            همه ({fa(customers.length)})
          </button>
          <button
            onClick={() => setSegmentFilter("attention")}
            className={`text-xs font-bold px-3 py-1.5 rounded-lg border cursor-pointer ${segmentFilter === "attention" ? "bg-red-600 text-white border-red-600" : "bg-white text-red-600 border-red-200"}`}
          >
            نیازمند اقدام امروز ({fa(attentionCount)})
          </button>
          {s.segmentMeta.map(m => (
            <button
              key={m.key}
              onClick={() => setSegmentFilter(m.key)}
              title={m.action}
              className={`text-xs font-bold px-3 py-1.5 rounded-lg border cursor-pointer transition-all ${segmentFilter === m.key ? "ring-2 ring-primary/40 " : ""}${SEGMENT_STYLE[m.key]}`}
            >
              {m.label} ({fa(s.segments[m.key] || 0)})
            </button>
          ))}
        </div>
        {segmentFilter !== "all" && segmentFilter !== "attention" && (
          <p className="text-xs font-bold text-slate-600 bg-slate-50 rounded-xl px-3 py-2">
            <b className="text-primary">اقدام پیشنهادی: </b>
            {s.segmentMeta.find(m => m.key === segmentFilter)?.action}
          </p>
        )}
        <input
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="جستجو با نام، شماره یا برچسب..."
          className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-primary/30"
        />
      </div>

      {/* Customer list */}
      <div className="bg-white border border-slate-200/80 rounded-2xl shadow-xs divide-y divide-slate-100">
        {visible.length === 0 && (
          <p className="p-8 text-center text-xs font-bold text-slate-400">مشتری‌ای با این فیلتر یافت نشد.</p>
        )}
        {visible.map(c => (
          <button
            key={c.id}
            onClick={() => setSelectedId(c.id)}
            className="w-full text-right p-3.5 flex items-center gap-3 hover:bg-slate-50 transition-colors cursor-pointer"
          >
            <img loading="lazy" decoding="async" src={c.avatar || "/default-avatar.svg"} alt="" className="w-10 h-10 rounded-full object-cover bg-slate-100 shrink-0" />
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-xs font-bold text-slate-900">{c.name}</span>
                <span className={`text-caption font-bold px-1.5 py-0.5 rounded-md border ${SEGMENT_STYLE[c.segment]}`}>{c.segmentLabel}</span>
                {c.rebookingOverdue && <span className="text-caption font-bold px-1.5 py-0.5 rounded-md bg-red-600 text-white">موعد مراجعه گذشته</span>}
                {c.overdueFollowUps > 0 && <span className="text-caption font-bold px-1.5 py-0.5 rounded-md bg-orange-100 text-orange-700">پیگیری معوق</span>}
                {c.daysUntilBirthday !== null && c.daysUntilBirthday <= 14 && (
                  <span className="text-caption font-bold px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-700 flex items-center gap-0.5">
                    <Cake className="w-3 h-3" /> {c.daysUntilBirthday === 0 ? "تولد امروز" : `${fa(c.daysUntilBirthday)} روز تا تولد`}
                  </span>
                )}
              </div>
              <p className="text-xs font-bold text-slate-500 mt-1 truncate">
                {c.totalVisits > 0
                  ? `${fa(c.totalVisits)} مراجعه • آخرین: ${fa(c.daysSinceLastVisit ?? 0)} روز پیش${c.favoriteService ? ` • ${c.favoriteService}` : ""}`
                  : `${fa(c.openRequests)} درخواست باز • هنوز مراجعه‌ای ثبت نشده`}
              </p>
            </div>
            <div className="text-left shrink-0 hidden sm:block">
              <p className="text-xs font-bold text-slate-900">{formatToman(c.lifetimeSpend)}</p>
              <p className="text-xs font-bold text-amber-600 mt-0.5 flex items-center gap-0.5 justify-end">
                <Star className="w-3 h-3" /> {fa(c.points)} امتیاز • {c.tier}
              </p>
            </div>
          </button>
        ))}
      </div>

      <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4 text-xs font-bold text-slate-500 leading-relaxed">
        <b className="text-slate-700">روش بخش‌بندی:</b> هر مشتری بر اساس تازگی آخرین مراجعه (R)، تعداد مراجعات ۱۲ ماه اخیر (F) و میزان خرید (M) امتیاز می‌گیرد و در یکی از گروه‌های چرخه عمر قرار می‌گیرد.
        «موعد مراجعه گذشته» یعنی مشتری بیش از ۲۰٪ از فاصله همیشگی بین مراجعاتش عقب افتاده و نوبت آینده‌ای ندارد. هر ۱۰۰٬۰۰۰ تومان خرید = ۱ امتیاز باشگاه.
      </div>

      {selectedId && (
        <CustomerDrawer clientId={selectedId} onClose={() => setSelectedId(null)} onChanged={load} />
      )}
      {campaignOpen && (
        <CampaignModal segments={s.segmentMeta} counts={s.segments} onClose={() => setCampaignOpen(false)} onSent={load} />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Customer 360° drawer
// ---------------------------------------------------------------------------

function CustomerDrawer({ clientId, onClose, onChanged }: { clientId: string; onClose: () => void; onChanged: () => void }) {
  const [detail, setDetail] = useState<CustomerDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);

  const [notes, setNotes] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState("");
  const [birthday, setBirthday] = useState("");
  const [consent, setConsent] = useState(false);
  const [preferredArtistId, setPreferredArtistId] = useState("");

  const [interactionType, setInteractionType] = useState<"note" | "call" | "sms" | "follow_up">("follow_up");
  const [interactionText, setInteractionText] = useState("");
  const [dueInDays, setDueInDays] = useState(3);

  const [pointsDelta, setPointsDelta] = useState("");
  const [pointsReason, setPointsReason] = useState("");

  const refresh = useCallback(async () => {
    try {
      const d = await apiJson<CustomerDetail>(`/api/crm/customers/${encodeURIComponent(clientId)}`);
      setDetail(d);
      setNotes(d.notes || "");
      setTags(d.tags || []);
      setBirthday(d.birthday || "");
      setConsent(d.marketingConsent);
      setPreferredArtistId(d.preferredArtistId || "");
    } catch (e: any) {
      setError(e.message);
    }
  }, [clientId]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const run = async (fn: () => Promise<unknown>) => {
    setSaving(true);
    setError(null);
    try {
      await fn();
      await refresh();
      onChanged();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const saveProfile = () =>
    run(() =>
      apiJson(`/api/crm/customers/${encodeURIComponent(clientId)}/profile`, {
        method: "PUT",
        body: JSON.stringify({ notes, tags, birthday: birthday.trim(), marketingConsent: consent, preferredArtistId }),
      })
    );

  const addInteraction = () => {
    if (!interactionText.trim()) return;
    run(async () => {
      await apiJson(`/api/crm/customers/${encodeURIComponent(clientId)}/interactions`, {
        method: "POST",
        body: JSON.stringify({
          type: interactionType,
          content: interactionText,
          dueDate: interactionType === "follow_up" ? shamsiInDays(dueInDays) : undefined,
        }),
      });
      setInteractionText("");
    });
  };

  const adjustPoints = (sign: 1 | -1) => {
    const n = parseInt(pointsDelta.replace(/[^\d]/g, ""), 10);
    if (!n || !pointsReason.trim()) {
      setError("تعداد امتیاز و علت را وارد کنید.");
      return;
    }
    run(async () => {
      await apiJson(`/api/crm/customers/${encodeURIComponent(clientId)}/loyalty`, {
        method: "POST",
        body: JSON.stringify({ points: sign * n, reason: pointsReason, idempotencyKey: crypto.randomUUID() }),
      });
      setPointsDelta("");
      setPointsReason("");
    });
  };

  const copyMessage = async () => {
    if (!detail) return;
    try {
      await navigator.clipboard.writeText(detail.suggestedMessage);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable */
    }
  };

  return (
    <DialogShell onClose={onClose} label="پرونده مشتری" className="fixed inset-0 z-50 bg-slate-950/40 backdrop-blur-sm flex justify-start">
      <div
        className="bg-[#F7F5F0] w-full max-w-xl h-full overflow-y-auto shadow-2xl animate-fade-in"
        dir="rtl"
        onClick={e => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 bg-white border-b border-slate-200 px-5 py-3.5 flex items-center justify-between">
          <h3 className="text-sm font-black text-slate-900">پرونده ۳۶۰ درجه مشتری</h3>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer" aria-label="بستن">
            <X className="w-4 h-4" />
          </button>
        </div>

        {!detail && !error && <p className="p-8 text-center text-xs font-bold text-slate-500">در حال بارگذاری...</p>}
        {error && <p className="m-4 p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-bold text-red-700">{error}</p>}

        {detail && (
          <div className="p-4 space-y-4">
            {/* Identity */}
            <div className="bg-white rounded-2xl border border-slate-200/80 p-4 flex items-center gap-3">
              <img loading="lazy" decoding="async" src={detail.avatar || "/default-avatar.svg"} alt="" className="w-14 h-14 rounded-full object-cover bg-slate-100" />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <p className="text-sm font-black text-slate-900">{detail.name}</p>
                  <span className={`text-caption font-bold px-1.5 py-0.5 rounded-md border ${SEGMENT_STYLE[detail.segment]}`}>{detail.segmentLabel}</span>
                </div>
                <p className="text-xs font-bold text-slate-500 mt-0.5" dir="ltr" style={{ textAlign: "right" }}>{fa(detail.phone)}</p>
                <p className="text-xs font-bold text-amber-600 mt-0.5">{fa(detail.points)} امتیاز • سطح {detail.tier}</p>
              </div>
            </div>

            {/* Metrics */}
            <div className="grid grid-cols-3 gap-2">
              {[
                ["مراجعات", fa(detail.totalVisits)],
                ["کل خرید", formatToman(detail.lifetimeSpend)],
                ["آخرین مراجعه", detail.lastVisit ? fa(detail.lastVisit) : "—"],
                ["فاصله معمول", detail.avgVisitIntervalDays ? `${fa(detail.avgVisitIntervalDays)} روز` : "—"],
                ["مراجعه بعدی مورد انتظار", detail.nextVisitDue ? fa(detail.nextVisitDue) : "—"],
                ["نرخ لغو", percent(detail.cancellationRate)],
              ].map(([k, v]) => (
                <div key={k} className="bg-white rounded-xl border border-slate-200/80 p-2.5">
                  <p className="text-caption font-bold text-slate-400">{k}</p>
                  <p className="text-xs font-bold text-slate-800 mt-0.5">{v}</p>
                </div>
              ))}
            </div>

            {/* Next best action */}
            <div className="bg-primary-soft border border-primary/25 rounded-2xl p-4 space-y-2">
              <p className="text-xs font-bold text-primary-hover">اقدام پیشنهادی بعدی</p>
              <p className="text-xs font-bold text-slate-700 leading-relaxed">{detail.nextBestAction}</p>
              <div className="bg-white rounded-xl p-3 text-xs font-bold text-slate-600 leading-relaxed border border-primary-soft">{detail.suggestedMessage}</div>
              <button onClick={copyMessage} className="text-xs font-bold text-primary flex items-center gap-1 cursor-pointer">
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} {copied ? "کپی شد" : "کپی متن پیام"}
              </button>
            </div>

            {/* Profile */}
            <div className="bg-white rounded-2xl border border-slate-200/80 p-4 space-y-3">
              <p className="text-xs font-bold text-slate-800 flex items-center gap-1.5"><Tag className="w-4 h-4 text-primary" /> پروفایل و ترجیحات</p>
              <div className="flex flex-wrap gap-1.5">
                {tags.map(t => (
                  <span key={t} className="text-xs font-bold bg-slate-100 text-slate-700 px-2 py-1 rounded-lg flex items-center gap-1">
                    {t}
                    <button onClick={() => setTags(tags.filter(x => x !== t))} className="cursor-pointer" aria-label="حذف برچسب"><X className="w-3 h-3" /></button>
                  </span>
                ))}
                <input
                  value={tagInput}
                  onChange={e => setTagInput(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === "Enter" && tagInput.trim()) {
                      e.preventDefault();
                      if (!tags.includes(tagInput.trim())) setTags([...tags, tagInput.trim()]);
                      setTagInput("");
                    }
                  }}
                  placeholder="+ برچسب (Enter)"
                  className="text-xs font-bold border border-dashed border-slate-300 rounded-lg px-2 py-1 w-28 focus:outline-none"
                />
              </div>
              <textarea
                value={notes}
                onChange={e => setNotes(e.target.value)}
                rows={3}
                placeholder="یادداشت داخلی: حساسیت‌ها، فرمول رنگ، سلیقه..."
                className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-primary/30"
              />
              <div className="grid grid-cols-2 gap-2">
                <label className="text-xs font-bold text-slate-500 space-y-1">
                  <span>تاریخ تولد (شمسی)</span>
                  <input value={birthday} onChange={e => setBirthday(e.target.value)} placeholder="1375/06/21" dir="ltr"
                    className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold focus:outline-none" />
                </label>
                <label className="text-xs font-bold text-slate-500 space-y-1">
                  <span>آرتیست ترجیحی</span>
                  <select value={preferredArtistId} onChange={e => setPreferredArtistId(e.target.value)}
                    className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold focus:outline-none bg-white">
                    <option value="">— انتخاب —</option>
                    {detail.staff.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                </label>
              </div>
              <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                <input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} className="accent-primary" />
                مشتری با دریافت پیامک‌های تبلیغاتی موافقت کرده است
              </label>
              <button onClick={saveProfile} disabled={saving}
                className="bg-primary hover:bg-primary-hover disabled:opacity-60 text-white font-bold text-xs px-4 py-2 rounded-xl cursor-pointer">
                ذخیره پروفایل
              </button>
            </div>

            {/* Interactions */}
            <div className="bg-white rounded-2xl border border-slate-200/80 p-4 space-y-3">
              <p className="text-xs font-bold text-slate-800 flex items-center gap-1.5"><CalendarClock className="w-4 h-4 text-primary" /> تعاملات و پیگیری‌ها</p>
              <div className="flex gap-1.5 flex-wrap">
                {(["follow_up", "call", "sms", "note"] as const).map(t => (
                  <button key={t} onClick={() => setInteractionType(t)}
                    className={`text-xs font-bold px-2.5 py-1 rounded-lg border cursor-pointer ${interactionType === t ? "bg-primary text-white border-primary" : "bg-white text-slate-600 border-slate-200"}`}>
                    {INTERACTION_LABEL[t].label}
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                <input value={interactionText} onChange={e => setInteractionText(e.target.value)}
                  placeholder={interactionType === "follow_up" ? "مثلاً: تماس برای رزرو ترمیم کراتین" : "شرح..."}
                  className="flex-1 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold focus:outline-none" />
                {interactionType === "follow_up" && (
                  <select value={dueInDays} onChange={e => setDueInDays(Number(e.target.value))}
                    className="border border-slate-200 rounded-xl px-2 text-xs font-bold bg-white">
                    <option value={1}>فردا</option>
                    <option value={3}>۳ روز دیگر</option>
                    <option value={7}>یک هفته</option>
                    <option value={30}>یک ماه</option>
                  </select>
                )}
                <button onClick={addInteraction} disabled={saving}
                  className="bg-slate-900 text-white rounded-xl px-3 cursor-pointer disabled:opacity-60" aria-label="افزودن">
                  <Plus className="w-4 h-4" />
                </button>
              </div>
              <ul className="space-y-2">
                {detail.interactions.length === 0 && <li className="text-xs font-bold text-slate-400">هنوز تعاملی ثبت نشده است.</li>}
                {detail.interactions.map(i => {
                  const meta = INTERACTION_LABEL[i.type];
                  const Icon = meta.icon;
                  const done = Boolean(i.completed_at);
                  return (
                    <li key={i.id} className="flex items-start gap-2 bg-slate-50 rounded-xl p-2.5">
                      {i.type === "follow_up" ? (
                        <button
                          onClick={() => run(() => apiJson(`/api/crm/interactions/${i.id}`, { method: "PATCH", body: JSON.stringify({ completed: !done }) }))}
                          className="mt-0.5 cursor-pointer" aria-label="تغییر وضعیت انجام"
                        >
                          {done ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <Circle className="w-4 h-4 text-slate-400" />}
                        </button>
                      ) : (
                        <Icon className="w-4 h-4 text-slate-400 mt-0.5" />
                      )}
                      <div className="flex-1 min-w-0">
                        <p className={`text-xs font-bold ${done ? "line-through text-slate-400" : "text-slate-700"}`}>{i.content}</p>
                        <p className="text-caption font-bold text-slate-400 mt-0.5">
                          {meta.label}{i.due_date ? ` • سررسید ${fa(i.due_date)}` : ""}
                        </p>
                      </div>
                      {i.type !== "campaign" && (
                        <button onClick={() => run(() => apiJson(`/api/crm/interactions/${i.id}`, { method: "DELETE" }))}
                          className="text-slate-300 hover:text-red-500 cursor-pointer" aria-label="حذف">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>

            {/* Loyalty */}
            <div className="bg-white rounded-2xl border border-slate-200/80 p-4 space-y-3">
              <p className="text-xs font-bold text-slate-800 flex items-center gap-1.5"><Gift className="w-4 h-4 text-amber-500" /> باشگاه وفاداری</p>
              <p className="text-xs font-bold text-slate-500">موجودی: <b className="text-amber-600">{fa(detail.points)} امتیاز</b> (سطح {detail.tier})</p>
              <div className="flex gap-2">
                <input value={pointsDelta} onChange={e => setPointsDelta(e.target.value)} placeholder="امتیاز" inputMode="numeric"
                  className="w-20 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold focus:outline-none" />
                <input value={pointsReason} onChange={e => setPointsReason(e.target.value)} placeholder="علت (مثلاً هدیه تولد، استفاده در خرید)"
                  className="flex-1 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold focus:outline-none" />
              </div>
              <div className="flex gap-2">
                <button onClick={() => adjustPoints(1)} disabled={saving} className="flex-1 bg-emerald-600 text-white text-xs font-bold py-2 rounded-xl cursor-pointer disabled:opacity-60">افزودن امتیاز</button>
                <button onClick={() => adjustPoints(-1)} disabled={saving} className="flex-1 bg-amber-500 text-white text-xs font-bold py-2 rounded-xl cursor-pointer disabled:opacity-60">استفاده از امتیاز</button>
              </div>
              {detail.loyaltyLedger.length > 0 && (
                <ul className="text-xs font-bold text-slate-500 space-y-1">
                  {detail.loyaltyLedger.slice(0, 5).map(l => (
                    <li key={l.id} className="flex justify-between">
                      <span>{l.reason}</span>
                      <span className={l.points > 0 ? "text-emerald-600" : "text-amber-600"}>{l.points > 0 ? "+" : "−"}{fa(Math.abs(l.points))}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* History */}
            <div className="bg-white rounded-2xl border border-slate-200/80 p-4 space-y-2">
              <p className="text-xs font-bold text-slate-800">سابقه نوبت‌ها</p>
              {detail.history.length === 0 && <p className="text-xs font-bold text-slate-400">سابقه‌ای ثبت نشده است.</p>}
              {detail.history.map(h => (
                <div key={h.id} className="flex items-center justify-between text-xs font-bold border-b border-slate-100 last:border-0 py-1.5">
                  <div>
                    <p className="text-slate-800">{h.serviceType}</p>
                    <p className="text-caption text-slate-400">{fa(h.preferredDate || "")} • {h.staffName}</p>
                  </div>
                  <div className="text-left">
                    <p className="text-slate-700">{formatToman(h.price)}</p>
                    <p className={`text-caption ${h.status === "accepted" ? "text-emerald-600" : h.status === "cancelled" ? "text-red-500" : "text-slate-400"}`}>
                      {{ accepted: "انجام/تایید شده", pending: "در انتظار", declined: "رد شده", cancelled: "لغو شده" }[h.status] || h.status}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </DialogShell>
  );
}

// ---------------------------------------------------------------------------
// Targeted campaign modal
// ---------------------------------------------------------------------------

interface Preview {
  segmentSize: number;
  excludedNoConsent: number;
  template: string;
  recipients: { id: string; name: string; phone: string; message: string }[];
}

function CampaignModal({ segments, counts, onClose, onSent }: { segments: SegmentMeta[]; counts: Record<Segment, number>; onClose: () => void; onSent: () => void }) {
  const [segment, setSegment] = useState<Segment>("at_risk");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [message, setMessage] = useState("");
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    let alive = true;
    setResult(null);
    setError(null);
    apiJson<Preview>(`/api/crm/campaigns/preview?segment=${segment}`)
      .then(p => {
        if (!alive) return;
        setPreview(p);
        setMessage(p.template);
      })
      .catch(e => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [segment]);

  const send = async () => {
    setSending(true);
    setError(null);
    try {
      const r = await apiJson<{ recipientCount: number; provider: string }>("/api/crm/campaigns", {
        method: "POST",
        body: JSON.stringify({ segment, message, channel: "sms" }),
      });
      setResult(
        r.provider === "log-only"
          ? `کمپین برای ${fa(r.recipientCount)} مشتری ثبت شد. (سرویس پیامک هنوز متصل نیست؛ پیام‌ها فقط در سابقه مشتری و لاگ سرور ثبت شدند.)`
          : `پیامک برای ${fa(r.recipientCount)} مشتری ارسال شد.`
      );
      onSent();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSending(false);
    }
  };

  return (
    <DialogShell onClose={onClose} label="جزئیات مشتری" className="fixed inset-0 z-50 bg-slate-950/40 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl w-full max-w-lg max-h-[90vh] overflow-y-auto shadow-2xl p-5 space-y-4 animate-fade-in" dir="rtl" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-black text-slate-900 flex items-center gap-1.5"><Megaphone className="w-4 h-4 text-primary" /> کمپین هدفمند بر اساس بخش مشتری</h3>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer" aria-label="بستن"><X className="w-4 h-4" /></button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {segments.map(m => (
            <button key={m.key} onClick={() => setSegment(m.key)}
              className={`text-xs font-bold px-3 py-1.5 rounded-lg border cursor-pointer ${segment === m.key ? "ring-2 ring-primary/40 " : ""}${SEGMENT_STYLE[m.key]}`}>
              {m.label} ({fa(counts[m.key] || 0)})
            </button>
          ))}
        </div>

        <div className="space-y-1">
          <p className="text-xs font-bold text-slate-500">متن پیام — جای‌نگهدارها: {"{name}"} نام مشتری، {"{salon}"} نام سالن، {"{points}"} امتیاز</p>
          <textarea value={message} onChange={e => setMessage(e.target.value)} rows={4} maxLength={500}
            className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-primary/30" />
        </div>

        {preview && (
          <div className="bg-slate-50 rounded-xl p-3 text-xs font-bold text-slate-600 space-y-1">
            <p>{fa(preview.recipients.length)} گیرنده از {fa(preview.segmentSize)} مشتری این بخش</p>
            {preview.excludedNoConsent > 0 && (
              <p className="text-amber-700">{fa(preview.excludedNoConsent)} نفر به دلیل نداشتن رضایت دریافت پیامک حذف شدند (قابل تنظیم در پرونده مشتری).</p>
            )}
            {preview.recipients.slice(0, 3).map(r => (
              <p key={r.id} className="text-slate-400 truncate">• {r.name}</p>
            ))}
          </div>
        )}

        {error && <p className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-bold text-red-700">{error}</p>}
        {result && <p className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-700">{result}</p>}

        <button onClick={send} disabled={sending || !preview || preview.recipients.length === 0 || !message.trim()}
          className="w-full bg-primary hover:bg-primary-hover disabled:opacity-50 text-white font-bold text-xs py-3 rounded-xl flex items-center justify-center gap-1.5 cursor-pointer">
          <Send className="w-4 h-4" /> ارسال کمپین
        </button>
      </div>
    </DialogShell>
  );
}
