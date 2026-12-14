/**
 * The one service catalogue (owner's tree, Dec 2026): main category → group →
 * bookable service. Home category chips, booking form, staff service
 * assignment, artist specialities and the community skill tabs all read it,
 * and the server copies it into the `services` table on start
 * (src/server/serviceCatalogSync.ts).
 *
 * Prices are default Tehran prices in toman (a starting point; a salon can
 * still set a custom price on a booking). Each service appears once.
 *
 * IDs are `<group>-<n>` in list order: append new services at the end of a
 * group, never reorder, or stored bookings and staff assignments would point
 * at the wrong service. The 8 services that existed before keep their old ids
 * (s1–s8) so earlier bookings and ledger rows stay valid.
 *
 * clinicOnly: medical/injectable or surgical work that in Iran only a
 * physician may perform. Shown with a «کلینیک و پزشک» label.
 */
import type { Service } from "./types";

export interface CatalogService {
  id: string;
  name: string;
  price: number; // toman
  minutes: number;
  clinicOnly?: boolean;
}
export interface CatalogGroup { id: string; name: string; services: CatalogService[] }
export interface CatalogCategory {
  id: string;
  /** Full name, e.g. «خدمات مو». */
  name: string;
  /** Short label for chips and selects. */
  label: string;
  /** lucide icon name; components map it to a component. */
  icon: "Scissors" | "Droplets" | "Hand" | "Eye" | "Brush" | "PenTool" | "Zap" | "User" | "Footprints";
  /** Words that identify this category in free-text artist skills/titles (older profiles). */
  keywords: string[];
  groups: CatalogGroup[];
}

// [name, price in thousand toman, minutes, flags]
type Row = [string, number, number, ("clinic" | `id:${string}`)?];
const g = (id: string, name: string, rows: Row[]): CatalogGroup => ({
  id,
  name,
  services: rows.map(([n, priceK, minutes, flag], i) => ({
    id: flag?.startsWith("id:") ? flag.slice(3) : `${id}-${i + 1}`,
    name: n,
    price: priceK * 1000,
    minutes,
    ...(flag === "clinic" ? { clinicOnly: true } : {}),
  })),
});

export const SERVICE_CATALOG: CatalogCategory[] = [
  {
    id: "c-hair", name: "خدمات مو", label: "مو", icon: "Scissors",
    keywords: ["رنگ مو", "سلامت مو", "استایل مو", "کوتاهی", "بالیاژ", "کراتین", "شینیون", "براشینگ", "مش", "لایت"],
    groups: [
      g("hair-cut", "کوتاهی و اصلاح مو", [
        ["کوتاهی مو بانوان", 450, 45], ["کوپ و مدل‌سازی مو", 700, 60], ["اصلاح مو کودک", 150, 20],
      ]),
      g("hair-color", "رنگ و تکنیک‌های رنگ مو", [
        ["رنگ کامل مو", 1500, 120], ["ریشه‌گیری", 800, 75], ["رنگساژ", 900, 60], ["مش و هایلایت", 2200, 180],
        ["لولایت", 2000, 150], ["آمبره", 2400, 180], ["سامبره", 2400, 180], ["بالیاژ", 2500, 180, "id:s1"],
        ["دکلره", 1800, 120], ["رنگ فانتزی و ترکیبی", 2600, 180],
      ]),
      g("hair-repair", "احیا و صافی مو", [
        ["کراتینه مو", 1800, 120, "id:s2"], ["بوتاکس مو", 1500, 120], ["پروتئین‌تراپی", 1300, 90], ["پلکس‌تراپی", 1200, 75],
        ["احیای مو", 1100, 75], ["صافی ژاپنی", 2500, 180], ["ریباندینگ", 2300, 180], ["ویتامینه مو", 700, 45],
      ]),
      g("hair-style", "حالت‌دهی و آرایش مو", [
        ["براشینگ", 400, 45], ["سشوار", 250, 30], ["شینیون", 1500, 90], ["بافت مو", 500, 60],
        ["فر کردن مو", 600, 60], ["ویو مو", 450, 45], ["اکستنشن مو", 4000, 180], ["نصب موی اضافه", 1200, 90],
      ]),
      g("hair-care", "مراقبت و درمان مو", [
        ["اسکراب پوست سر", 400, 30], ["پاکسازی پوست سر", 600, 45], ["ماسک مو", 400, 30],
        ["آبرسانی مو", 500, 45], ["مراقبت از موهای آسیب‌دیده", 800, 60],
      ]),
    ],
  },
  {
    id: "c-skin", name: "خدمات پوست و صورت", label: "پوست و صورت", icon: "Droplets",
    keywords: ["پوست", "فیشیال", "پاکسازی", "هیدرا"],
    groups: [
      g("skin-clean", "پاکسازی و مراقبت پوست", [
        ["فیشیال صورت", 900, 60], ["پاکسازی عمیق", 1000, 75], ["هیدرافیشیال", 1200, 75, "id:s8"], ["آبرسانی پوست", 800, 60],
        ["ماسک‌تراپی", 500, 45], ["لایه‌برداری سطحی", 900, 45], ["تخلیه کومدون", 600, 45], ["مراقبت پوست چرب، خشک و مختلط", 800, 60],
      ]),
      g("skin-rejuv", "جوانسازی و بهبود کیفیت پوست", [
        ["میکرونیدلینگ", 1800, 60], ["مزوتراپی پوست", 2500, 45, "clinic"], ["مزونیدلینگ", 2000, 60, "clinic"],
        ["کربوکسی‌تراپی", 1500, 45, "clinic"], ["میکرودرم ابریژن", 900, 45], ["لیزرهای جوانسازی", 3000, 45, "clinic"],
      ]),
      g("skin-medical", "خدمات پزشکی و تزریقی زیبایی", [
        ["تزریق بوتاکس", 6000, 30, "clinic"], ["تزریق فیلر", 9000, 45, "clinic"], ["تزریق ژل لب", 8000, 45, "clinic"],
        ["فیلر گونه و چانه", 10000, 45, "clinic"], ["تزریق فیلر خط خنده", 9000, 45, "clinic"], ["مزوژل", 4000, 30, "clinic"],
        ["اسکین‌بوستر", 5000, 45, "clinic"], ["PRP صورت", 3500, 45, "clinic"],
      ]),
      g("skin-special", "خدمات تخصصی پوست", [
        ["درمان آکنه", 1200, 60], ["درمان لک و تیرگی", 1500, 60], ["درمان ملاسما", 1800, 60], ["درمان اسکار و جای جوش", 2000, 60],
        ["درمان منافذ باز", 1300, 60], ["درمان قرمزی و مشکلات عروقی پوست", 2500, 45, "clinic"],
      ]),
    ],
  },
  {
    id: "c-nails", name: "خدمات ناخن", label: "ناخن", icon: "Hand",
    keywords: ["ناخن", "مانیکور", "ژلیش", "کاشت"],
    groups: [
      g("nail-basic", "خدمات پایه", [
        ["مانیکور", 350, 45], ["پدیکور", 450, 60], ["لاک معمولی", 150, 20], ["لاک ژل", 350, 45],
        ["ژلیش", 400, 45, "id:s4"], ["ریموو لاک و ژل", 150, 20],
      ]),
      g("nail-ext", "کاشت و افزایش طول ناخن", [
        ["کاشت پودر", 800, 90], ["کاشت ژل", 800, 90, "id:s3"], ["کاشت پلی‌ژل", 900, 90], ["کاشت قالب", 750, 75],
        ["کاشت با فرمر", 850, 90], ["کاور ناخن طبیعی", 700, 60, "id:s5"],
      ]),
      g("nail-repair", "ترمیم و نگهداری", [
        ["ترمیم کاشت", 550, 60], ["ترمیم شکستگی", 150, 20], ["ریموو کاشت", 300, 30], ["مانیکور روسی", 500, 60],
      ]),
      g("nail-art", "طراحی ناخن", [
        ["طراحی دستی", 300, 30], ["فرنچ", 200, 20], ["آمبره ناخن", 250, 30], ["طراحی سه‌بعدی", 400, 45],
        ["دیزاین نگین", 300, 30], ["کروم و آینه‌ای", 250, 20], ["طراحی فانتزی", 350, 40],
      ]),
    ],
  },
  {
    id: "c-brow-lash", name: "خدمات ابرو و مژه", label: "ابرو و مژه", icon: "Eye",
    keywords: ["ابرو", "مژه"],
    groups: [
      g("brow", "خدمات ابرو", [
        ["اصلاح ابرو", 150, 20], ["قرینه‌سازی ابرو", 250, 30], ["رنگ ابرو", 200, 30], ["لیفت ابرو", 700, 60],
        ["لمینت ابرو", 700, 60], ["هاشور ابرو", 2500, 120],
      ]),
      g("lash", "خدمات مژه", [
        ["اکستنشن مژه", 1500, 120], ["کاشت مژه", 1200, 90], ["لیفت مژه", 800, 60], ["لمینت مژه", 800, 60],
        ["رنگ مژه", 200, 20], ["ترمیم اکستنشن", 700, 60], ["ریموو اکستنشن", 250, 30],
      ]),
    ],
  },
  {
    id: "c-makeup", name: "خدمات آرایش و میکاپ", label: "آرایش و میکاپ", icon: "Brush",
    keywords: ["میکاپ", "گریم", "آرایش", "عروس"],
    groups: [
      g("mu-face", "آرایش صورت", [
        ["میکاپ روزانه", 800, 45], ["میکاپ مجلسی", 2000, 90], ["میکاپ لایت", 1000, 60], ["میکاپ حرفه‌ای", 2500, 90],
        ["گریم تخصصی", 3000, 120], ["کانتورینگ", 1500, 90, "id:s7"], ["گریم سینمایی و عکاسی", 3500, 120],
      ]),
      g("mu-bride", "خدمات عروس", [
        ["میکاپ عروس", 5000, 240, "id:s6"], ["شینیون عروس", 3500, 150], ["پکیج کامل عروس", 12000, 360],
        ["گریم و میکاپ فرمالیته", 4000, 180], ["گریم مادر عروس و داماد", 2500, 120],
      ]),
      g("mu-extra", "خدمات تکمیلی", [
        ["خودآرایی", 900, 90], ["آموزش میکاپ", 2500, 180], ["اصلاح و طراحی فرم صورت", 400, 30], ["نصب مژه موقت", 250, 20],
      ]),
    ],
  },
  {
    id: "c-pmu", name: "خدمات آرایش دائم", label: "آرایش دائم", icon: "PenTool",
    keywords: ["تاتو", "میکروبلیدینگ", "فیبروز", "آرایش دائم", "میکروپیگمنتیشن", "شیدینگ"],
    groups: [
      g("pmu", "آرایش دائم", [
        ["میکروبلیدینگ ابرو", 3500, 150], ["میکروپیگمنتیشن ابرو", 3500, 150], ["فیبروز ابرو", 3000, 150], ["شیدینگ لب", 3500, 150],
        ["رژلب دائم", 3500, 150], ["خط چشم دائم", 2500, 90], ["بن مژه دائم", 2000, 90], ["تاتو خطی و ظریف", 1500, 60],
        ["ریموو تاتو", 2000, 45], ["اصلاح و ترمیم آرایش دائم", 1500, 90],
      ]),
    ],
  },
  {
    id: "c-laser", name: "لیزر و حذف موهای زائد", label: "لیزر و موهای زائد", icon: "Zap",
    keywords: ["لیزر", "اپیلاسیون", "وکس", "موهای زائد", "بند"],
    groups: [
      g("laser", "لیزر", [
        ["لیزر صورت", 700, 20], ["لیزر زیر بغل", 500, 15], ["لیزر دست", 1000, 30], ["لیزر پا", 1500, 45],
        ["لیزر بیکینی", 900, 20], ["لیزر فول بادی", 4500, 120], ["لیزر نواحی محدود", 400, 15],
      ]),
      g("depil", "روش‌های غیرلیزری", [
        ["اپیلاسیون", 500, 45], ["وکس", 600, 45], ["بند انداختن", 200, 20], ["اصلاح با تیغ", 150, 20], ["الکترولیز", 800, 45],
      ]),
    ],
  },
  {
    id: "c-men", name: "خدمات زیبایی مردانه", label: "آقایان", icon: "User",
    keywords: ["مردانه", "آقایان", "فید", "ریش", "داماد"],
    groups: [
      g("men", "زیبایی مردانه", [
        ["اصلاح و کوتاهی مو آقایان", 300, 40], ["فید و اسکین‌فید", 350, 45], ["فرم‌دهی ریش و سبیل", 200, 25], ["رنگ مو و ریش", 800, 60],
        ["کراتین و احیای مو آقایان", 1200, 90], ["پاکسازی پوست مردانه", 900, 60], ["فیشیال مردانه", 800, 60],
        ["لیزر موهای زائد مردانه", 1500, 45], ["مانیکور و پدیکور مردانه", 600, 60], ["کاشت مو و ابرو", 25000, 360, "clinic"],
      ]),
    ],
  },
  {
    id: "c-care", name: "خدمات تخصصی و مکمل", label: "دست و پا", icon: "Footprints",
    keywords: ["پدیکور", "پارافین", "پودولوژی", "میخچه", "دست و پا"],
    groups: [
      g("handfoot", "خدمات زیبایی دست و پا", [
        ["پارافین‌تراپی دست و پا", 450, 40], ["لاک ژل ناخن پا", 400, 45], ["پدیکور درمانی", 700, 75], ["پدیکور کلاسیک", 450, 60],
        ["مراقبت پوست دست", 350, 30], ["مراقبت پوست پا", 400, 40],
      ]),
      g("podology", "پودولوژی", [
        ["درمان زگیل پا", 900, 45], ["رسیدگی به ناخن فرورفته در گوشت", 800, 45],
        ["رسیدگی به ناخن بیمار و آسیب‌دیده", 700, 45], ["رسیدگی و درمان میخچه پا", 700, 45],
      ]),
    ],
  },
];

/** Every catalogue row as a `Service`: categories and groups (price 0) plus bookable services. */
export const CATALOG_SERVICES: Service[] = SERVICE_CATALOG.flatMap(c => [
  { id: c.id, name: c.name, durationMinutes: 0, price: 0, currency: "تومان" as const },
  ...c.groups.flatMap(gr => [
    { id: gr.id, parentServiceId: c.id, name: gr.name, durationMinutes: 0, price: 0, currency: "تومان" as const },
    ...gr.services.map(s => ({
      id: s.id, parentServiceId: gr.id, name: s.name, durationMinutes: s.minutes, price: s.price, currency: "تومان" as const,
      ...(s.clinicOnly ? { clinicOnly: true } : {}),
    })),
  ]),
]);

/** Services a client can book (the leaves). */
export const BOOKABLE_SERVICES: Service[] = CATALOG_SERVICES.filter(s => s.durationMinutes > 0);

const groupOf = new Map<string, { category: CatalogCategory; group: CatalogGroup }>();
for (const c of SERVICE_CATALOG) for (const gr of c.groups) for (const s of gr.services) groupOf.set(s.id, { category: c, group: gr });

/** Category and group of a bookable service id. */
export function serviceLocation(serviceId: string) {
  return groupOf.get(serviceId);
}

export const CLINIC_LABEL = "کلینیک و پزشک";

/** True when free text (an artist's skill, title or speciality) belongs to the category. */
export function textMatchesCategory(text: string | undefined, category: CatalogCategory): boolean {
  if (!text) return false;
  return text === category.label || text === category.name || category.keywords.some(k => text.includes(k));
}

/** Whether an artist (by skills, title or speciality) works in the category. */
export function artistInCategory(artist: { title?: string; skills?: { name: string; category: string }[] }, category: CatalogCategory): boolean {
  return textMatchesCategory(artist.title, category) ||
    (artist.skills || []).some(s => textMatchesCategory(s.category, category) || textMatchesCategory(s.name, category));
}
