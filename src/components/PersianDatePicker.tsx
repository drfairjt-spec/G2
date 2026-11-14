import React, { useEffect, useState } from "react";
import ShamsiCalendar, { currentShamsiMonth } from "./ui/ShamsiCalendar";
import { isShamsiWeekend, toEnglishDigits } from "../utils/shamsi";

interface PersianDatePickerProps {
  value: string; // "YYYY/MM/DD"
  onChange: (newValue: string, isWeekend: boolean) => void;
  /** Days before this "YYYY/MM/DD" cannot be picked. */
  minDate?: string;
}

/** Date picker built on the shared light calendar; opens on the chosen month. */
export default function PersianDatePicker({ value, onChange, minDate }: PersianDatePickerProps) {
  const parse = (v: string) => {
    const [y, m] = toEnglishDigits(v || "").split("/").map(Number);
    return y && m ? { year: y, month: m } : currentShamsiMonth();
  };
  const [view, setView] = useState(() => parse(value));
  useEffect(() => setView(parse(value)), [value]);

  return (
    <ShamsiCalendar
      year={view.year}
      month={view.month}
      onMonthChange={(year, month) => setView({ year, month })}
      selected={value}
      minDate={minDate}
      onSelect={date => {
        const [y, m, d] = date.split("/").map(Number);
        onChange(date, isShamsiWeekend(y, m, d));
      }}
    />
  );
}
