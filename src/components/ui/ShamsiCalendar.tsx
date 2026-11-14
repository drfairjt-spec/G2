import React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { PERSIAN_MONTHS, jalaliToGregorian, getCurrentJalaliDateString, toPersianDigits } from "../../utils/shamsi";

/** Saturday-first week, as used in Iran. Short labels fit a 390px phone. */
const WEEKDAYS = [
  { short: "ش", full: "شنبه" },
  { short: "ی", full: "یکشنبه" },
  { short: "د", full: "دوشنبه" },
  { short: "س", full: "سه‌شنبه" },
  { short: "چ", full: "چهارشنبه" },
  { short: "پ", full: "پنج‌شنبه" },
  { short: "ج", full: "جمعه" },
];

const pad = (n: number) => n.toString().padStart(2, "0");
export const shamsiKey = (y: number, m: number, d: number) => `${y}/${pad(m)}/${pad(d)}`;

export function daysInShamsiMonth(y: number, m: number) {
  if (m <= 6) return 31;
  if (m <= 11) return 30;
  // Esfand: 30 days in a leap year. Convert 1 Farvardin of the next year back
  // and see whether Esfand 30 exists (no 33-year table needed).
  const [gy, gm, gd] = jalaliToGregorian(y, 12, 30);
  const [ny, nm, nd] = jalaliToGregorian(y + 1, 1, 1);
  return new Date(gy, gm - 1, gd).getTime() < new Date(ny, nm - 1, nd).getTime() ? 30 : 29;
}

/** Index 0..6 of day 1 in a Saturday-first week. */
function firstDayOffset(y: number, m: number) {
  const [gy, gm, gd] = jalaliToGregorian(y, m, 1);
  return (new Date(gy, gm - 1, gd).getDay() + 1) % 7;
}

/** Current Shamsi year and month, for opening a calendar on today. */
export function currentShamsiMonth(): { year: number; month: number } {
  const [y, m] = getCurrentJalaliDateString().split("/").map(Number);
  return { year: y, month: m };
}

export interface DayDecoration {
  /** Extra content under the number (e.g. booking dots). */
  extra?: React.ReactNode;
  /** Tint for days with something on them. */
  tone?: "leave";
  /** Accessible description added to the day's label. */
  label?: string;
}

interface Props {
  year: number;
  month: number;
  onMonthChange: (year: number, month: number) => void;
  /** Selected date as "YYYY/MM/DD". */
  selected?: string | null;
  onSelect: (date: string) => void;
  /** Days before this "YYYY/MM/DD" are disabled. */
  minDate?: string;
  decorate?: (date: string) => DayDecoration | undefined;
  /** Shown under the grid (e.g. a colour legend). */
  footer?: React.ReactNode;
  /** Taller cells for calendars that show markers. */
  tall?: boolean;
  /** No own card (when placed inside one). */
  bare?: boolean;
}

/**
 * The one light calendar: Saturday first, only Friday in red, a ring on
 * today, past days disabled when minDate is set.
 */
export default function ShamsiCalendar({ year, month, onMonthChange, selected, onSelect, minDate, decorate, footer, tall, bare }: Props) {
  const today = getCurrentJalaliDateString();
  const offset = firstDayOffset(year, month);
  const count = daysInShamsiMonth(year, month);
  const cells: (number | null)[] = [...Array(offset).fill(null), ...Array.from({ length: count }, (_, i) => i + 1)];

  const prev = () => (month === 1 ? onMonthChange(year - 1, 12) : onMonthChange(year, month - 1));
  const next = () => (month === 12 ? onMonthChange(year + 1, 1) : onMonthChange(year, month + 1));
  const prevDisabled = !!minDate && shamsiKey(year, month, 1) <= minDate;

  return (
    <div className={`space-y-3 w-full ${bare ? "" : "bg-white border border-slate-200 rounded-2xl p-3 sm:p-4"}`} dir="rtl">
      <div className="flex items-center justify-between">
        <button type="button" onClick={prev} disabled={prevDisabled} aria-label="ماه قبل" className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 disabled:opacity-30 disabled:hover:bg-transparent cursor-pointer">
          <ChevronRight className="w-5 h-5" />
        </button>
        <div className="text-sm font-bold text-slate-800" aria-live="polite">
          {PERSIAN_MONTHS[month - 1]} {toPersianDigits(year)}
        </div>
        <button type="button" onClick={next} aria-label="ماه بعد" className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer">
          <ChevronLeft className="w-5 h-5" />
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1 text-center text-xs font-medium text-slate-500" aria-hidden>
        {WEEKDAYS.map((w, i) => (
          <div key={w.full} title={w.full} className={i === 6 ? "text-rose-500" : ""}>
            <span className="sm:hidden">{w.short}</span>
            <span className="hidden sm:inline">{w.full}</span>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-1">
        {cells.map((day, idx) => {
          if (day === null) return <div key={`e${idx}`} />;
          const key = shamsiKey(year, month, day);
          const isFriday = idx % 7 === 6;
          const isToday = key === today;
          const isSelected = key === selected;
          const disabled = !!minDate && key < minDate;
          const deco = decorate?.(key);
          return (
            <button
              key={key}
              type="button"
              disabled={disabled}
              onClick={() => onSelect(key)}
              aria-pressed={isSelected}
              aria-label={`${toPersianDigits(day)} ${PERSIAN_MONTHS[month - 1]}${isToday ? "، امروز" : ""}${deco?.label ? `، ${deco.label}` : ""}`}
              className={`${tall ? "h-12" : "h-10"} rounded-xl flex flex-col items-center justify-center gap-0.5 text-sm transition-colors cursor-pointer disabled:cursor-not-allowed disabled:text-slate-300 ${
                isSelected
                  ? "bg-primary text-white font-bold"
                  : deco?.tone === "leave"
                    ? "bg-violet-50 text-violet-800 hover:bg-violet-100"
                    : isFriday
                      ? "text-rose-600 hover:bg-rose-50"
                      : "text-slate-700 hover:bg-slate-100"
              } ${isToday && !isSelected ? "ring-2 ring-primary/50 font-bold" : ""}`}
            >
              <span>{toPersianDigits(day)}</span>
              {deco?.extra}
            </button>
          );
        })}
      </div>
      {footer}
    </div>
  );
}
