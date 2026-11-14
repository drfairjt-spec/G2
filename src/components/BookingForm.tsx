import React, { useMemo, useState } from "react";
import { User, ClientRequest } from "../types";
import { Check } from "lucide-react";
import { toPersianDigits, formatToman, isShamsiWeekend, getCurrentJalaliDateString, toEnglishDigits } from "../utils/shamsi";
import { seedServices } from "../data";
import { serverAction } from "../utils/api";
import PersianDatePicker from "./PersianDatePicker";

const TIME_SLOTS = ["09:00", "10:30", "12:00", "13:30", "15:00", "16:30", "18:00", "19:30"];

/** "1405/4/9" or "۱۴۰۵/۰۴/۰۹" -> "1405/04/09", so dates compare as strings. */
function normalizeShamsi(date: string): string {
  const parts = toEnglishDigits(date || "").split("/");
  if (parts.length !== 3) return "";
  return `${parts[0]}/${parts[1].padStart(2, "0")}/${parts[2].padStart(2, "0")}`;
}

interface BookingFormProps {
  currentUser: User;
  /** The artist, or the salon manager for a salon booking. */
  target: User;
  clientRequests: ClientRequest[];
  bookedSlots: { targetId: string; preferredDate: string; preferredTime: string }[];
  onClose: () => void;
}

/**
 * Booking request form (client -> artist or salon). The request is sent to the
 * server directly so a rejection (slot taken, artist not accepting) is shown
 * here; the price comes from the chosen service on the server, never from the
 * browser.
 */
export default function BookingForm({ currentUser, target, clientRequests, bookedSlots, onClose }: BookingFormProps) {
  const isSalon = target.role === "manager";
  const targetName = isSalon ? target.salonName || target.name : target.name;
  const today = normalizeShamsi(getCurrentJalaliDateString());

  const [serviceId, setServiceId] = useState("");
  const [serviceType, setServiceType] = useState("");
  const [preferredDate, setPreferredDate] = useState(() => getCurrentJalaliDateString());
  const [preferredTime, setPreferredTime] = useState("");
  const [requestNote, setRequestNote] = useState("");
  const [isSending, setIsSending] = useState(false);

  // Bookable services: an artist's assigned services when the salon set any, otherwise all.
  const services = useMemo(() => {
    const bookable = seedServices.filter(s => s.parentServiceId !== undefined);
    const assigned = target.assignedServiceIds || [];
    return assigned.length > 0 ? bookable.filter(s => assigned.includes(s.id)) : bookable;
  }, [target.assignedServiceIds]);
  const selectedService = services.find(s => s.id === serviceId);

  const isPastDate = normalizeShamsi(preferredDate) < today;
  const isSlotTaken = (slot: string) =>
    bookedSlots.some(b => b.targetId === target.id && b.preferredDate === preferredDate && b.preferredTime === slot) ||
    clientRequests.some(
      r => r.targetId === target.id && r.preferredDate === preferredDate && r.preferredTime === slot &&
        (r.status === "pending" || r.status === "accepted")
    );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (currentUser.id === "guest") {
      alert("کاربر گرامی، برای ثبت نوبت و درخواست خدمات زیبایی ابتدا باید وارد حساب کاربری خود شوید یا ثبت‌نام کنید.");
      return;
    }
    if (isSending) return;
    if (isPastDate) {
      alert("تاریخ انتخاب‌شده گذشته است؛ لطفاً یک روز از امروز به بعد انتخاب کنید.");
      return;
    }
    if (!preferredTime || isSlotTaken(preferredTime)) {
      alert("لطفاً یک ساعت آزاد برای نوبت انتخاب کنید.");
      return;
    }
    const service = selectedService?.name || serviceType.trim();
    if (!service) {
      alert("لطفاً خدمت مورد نظر را انتخاب یا وارد کنید.");
      return;
    }

    const request: Partial<ClientRequest> = {
      clientId: currentUser.id,
      clientName: currentUser.name,
      clientPhone: currentUser.phone,
      targetId: target.id,
      targetName,
      targetType: isSalon ? "salon" : "artist",
      serviceType: service,
      serviceId: selectedService?.id,
      preferredDate,
      preferredTime,
      note: requestNote.trim(),
      status: "pending",
      createdAt: getCurrentJalaliDateString()
    };

    setIsSending(true);
    try {
      await serverAction("/api/client-requests", request);
    } catch (err) {
      alert((err as Error).message);
      return;
    } finally {
      setIsSending(false);
    }
    alert(`درخواست نوبت شما با موفقیت برای ${targetName} ارسال شد و پس از تایید، در صندوق شما نمایش داده می‌شود.`);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto" dir="rtl">
      <div className="bg-white rounded-3xl max-w-2xl w-full p-6 md:p-8 space-y-5 border border-slate-100 shadow-2xl text-right my-8 max-h-[95vh] flex flex-col">

        <div className="flex items-center gap-3 border-b border-slate-100 pb-3">
          <img src={target.avatar} alt={target.name} className="w-12 h-12 rounded-full object-cover border border-slate-200" />
          <div className="space-y-0.5">
            <h3 className="text-sm font-black text-slate-900">رزرو نوبت خدمات زیبایی</h3>
            <p className="text-[11px] text-slate-500">
              در حال ثبت درخواست نوبت برای <strong className="text-[#0284c7]">{targetName}</strong>{target.title ? ` (${target.title})` : ""}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto space-y-4 pr-1">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-start">

            <div className="space-y-3.5 bg-slate-50/60 border border-slate-200/50 p-4 rounded-2xl">
              <span className="block text-[11px] text-slate-500 font-black mb-1">۱. تاریخ حضور مورد نظر را روی تقویم انتخاب کنید:</span>
              <PersianDatePicker
                value={preferredDate}
                onChange={(newDate) => {
                  setPreferredDate(newDate);
                  setPreferredTime("");
                }}
              />
              {(() => {
                if (isPastDate) {
                  return (
                    <div className="bg-rose-50 text-rose-700 border border-rose-200/60 text-[10px] font-bold p-3 rounded-xl leading-relaxed">
                      این تاریخ گذشته است؛ لطفاً امروز یا یک روز بعد از آن را انتخاب کنید.
                    </div>
                  );
                }
                const parts = normalizeShamsi(preferredDate).split("/");
                const isW = parts.length === 3 ? isShamsiWeekend(parseInt(parts[0]), parseInt(parts[1]), parseInt(parts[2])) : false;
                return isW ? (
                  <div className="bg-amber-50 text-amber-800 border border-amber-200/60 text-[10px] font-bold p-3 rounded-xl leading-relaxed flex items-start gap-1.5">
                    <span>⚠️</span>
                    <span>توجه: روز انتخابی شما آخر هفته (پنج‌شنبه یا جمعه) است. تایید نهایی نوبت منوط به پذیرش آرتیست زیبایی خواهد بود.</span>
                  </div>
                ) : (
                  <div className="bg-[#0284c7]/5 text-[#0284c7] border border-[#0284c7]/15 text-[10px] font-bold p-3 rounded-xl leading-relaxed flex items-start gap-1.5">
                    <span>📅</span>
                    <span>نوبت شما برای روز غیرتعطیل ثبت می‌شود. شانس پذیرش سریع‌تر درخواست بیشتر است.</span>
                  </div>
                );
              })()}
            </div>

            <div className="space-y-4">
              <div className="space-y-2">
                <label className="block text-[11px] text-slate-500 font-black mb-1">۲. خدمات زیبایی مورد نیاز:</label>
                <select
                  value={serviceId}
                  onChange={(e) => setServiceId(e.target.value)}
                  className="w-full bg-white border border-slate-200 rounded-xl p-2.5 text-xs text-slate-700 outline-none focus:ring-1 focus:ring-[#0284c7] focus:border-[#0284c7] font-bold cursor-pointer"
                >
                  <option value="">سایر خدمات (توضیح در کادر زیر)</option>
                  {services.map(s => (
                    <option key={s.id} value={s.id}>
                      {s.name} — {formatToman(s.price)} تومان
                    </option>
                  ))}
                </select>
                {!selectedService && (
                  <input
                    type="text"
                    placeholder="مثال: لایت عسلی، کاشت مژه، میکاپ ویژه"
                    value={serviceType}
                    onChange={(e) => setServiceType(e.target.value)}
                    className="w-full bg-white border border-slate-200 rounded-xl p-2.5 text-xs text-slate-700 outline-none focus:ring-1 focus:ring-[#0284c7] focus:border-[#0284c7] transition-all font-bold"
                  />
                )}
                <p className="text-[9.5px] text-slate-400 font-bold">
                  {selectedService
                    ? `مبلغ این خدمت: ${formatToman(selectedService.price)} تومان (${toPersianDigits(selectedService.durationMinutes)} دقیقه)`
                    : "برای خدمات خارج از فهرست، مبلغ پس از بررسی توسط آرتیست یا سالن تعیین می‌شود."}
                </p>
                {!selectedService && target.skills && target.skills.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {target.skills.map((skill, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setServiceType(skill.name)}
                        className="text-[9.5px] bg-white hover:bg-[#0284c7] hover:text-white border border-slate-200 text-slate-600 font-bold px-2 py-1 rounded-lg transition-all cursor-pointer shadow-2xs"
                      >
                        {skill.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <label className="block text-[11px] text-slate-500 font-black mb-1">۳. ساعت حضور پیشنهادی را انتخاب کنید:</label>
                <div className="grid grid-cols-4 gap-2">
                  {TIME_SLOTS.map((slot) => {
                    const taken = isPastDate || isSlotTaken(slot);
                    const isSelected = preferredTime === slot;
                    return (
                      <button
                        key={slot}
                        type="button"
                        disabled={taken}
                        onClick={() => setPreferredTime(slot)}
                        className={`py-2 px-1 rounded-xl text-xs font-bold transition-all text-center flex flex-col items-center justify-center cursor-pointer ${
                          taken
                            ? "bg-rose-50 text-rose-400 border border-rose-100/70 cursor-not-allowed opacity-60 line-through"
                            : isSelected
                            ? "bg-[#0284c7] text-white shadow-md shadow-[#0284c7]/20 border border-[#0284c7]"
                            : "bg-white border border-slate-200 text-slate-700 hover:border-[#0284c7] hover:bg-[#0284c7]/5"
                        }`}
                      >
                        <span>{toPersianDigits(slot)}</span>
                        {taken && !isPastDate && <span className="text-[7.5px] text-rose-500 font-black mt-0.5">رزرو شده</span>}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-slate-500 font-black mb-1">۴. توضیحات تکمیلی یا شرایط مو/ناخن:</label>
                <textarea
                  placeholder="قد مو، سابقه رنگ تیره یا کراتین، حساسیت‌ها یا هر توضیحی که به هماهنگی بهتر آرتیست کمک می‌کند..."
                  value={requestNote}
                  onChange={(e) => setRequestNote(e.target.value)}
                  rows={2}
                  maxLength={1000}
                  className="w-full bg-white border border-slate-200 rounded-xl p-2.5 text-xs text-slate-700 outline-none focus:ring-1 focus:ring-[#0284c7] focus:border-[#0284c7] transition-all resize-none font-medium"
                />
              </div>
            </div>
          </div>

          <div className="flex gap-3 border-t border-slate-100 pt-4 mt-2">
            <button
              type="submit"
              disabled={isSending}
              className="flex-1 bg-[#0284c7] hover:bg-[#0369a1] disabled:opacity-60 text-white text-xs font-black py-3 rounded-xl shadow-md transition-all cursor-pointer active:scale-95 flex items-center justify-center gap-1.5"
            >
              <Check className="w-4 h-4" />
              <span>{isSending ? "در حال ثبت..." : "ثبت نهایی درخواست نوبت"}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-bold py-3 rounded-xl transition-all cursor-pointer active:scale-95"
            >
              انصراف و بستن
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
