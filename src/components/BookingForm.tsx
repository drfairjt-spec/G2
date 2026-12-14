import React, { useMemo, useState } from "react";
import { User, ClientRequest } from "../types";
import { Check } from "lucide-react";
import { toPersianDigits, formatToman, isShamsiWeekend, getCurrentJalaliDateString, toEnglishDigits } from "../utils/shamsi";
import { BOOKABLE_SERVICES, SERVICE_CATALOG, serviceLocation, CLINIC_LABEL } from "../serviceCatalog";
import { serverAction } from "../utils/api";
import PersianDatePicker from "./PersianDatePicker";
import { toast } from "./ui/feedback";
import Modal from "./ui/Modal";
import { Button, Field, inputClass } from "./ui/primitives";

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
  /** Category filter for the long service list ("" = all categories). */
  const [categoryId, setCategoryId] = useState("");
  const [serviceType, setServiceType] = useState("");
  const [preferredDate, setPreferredDate] = useState(() => getCurrentJalaliDateString());
  const [preferredTime, setPreferredTime] = useState("");
  const [requestNote, setRequestNote] = useState("");
  const [isSending, setIsSending] = useState(false);
  /** Inline errors show after the first submit attempt and clear as fields are fixed. */
  const [submitted, setSubmitted] = useState(false);

  // Bookable services: an artist's assigned services when the salon set any, otherwise all.
  const services = useMemo(() => {
    const bookable = BOOKABLE_SERVICES;
    const assigned = target.assignedServiceIds || [];
    return assigned.length > 0 ? bookable.filter(s => assigned.includes(s.id)) : bookable;
  }, [target.assignedServiceIds]);
  const selectedService = services.find(s => s.id === serviceId);

  // The catalogue has ~150 services: group them by category and sub-group, and
  // only offer categories this artist/salon actually has services in.
  const offered = useMemo(() => new Set(services.map(s => s.id)), [services]);
  const categories = SERVICE_CATALOG.filter(c => c.groups.some(gr => gr.services.some(sv => offered.has(sv.id))));
  const shownGroups = categories
    .filter(c => !categoryId || c.id === categoryId)
    .flatMap(c => c.groups.map(gr => ({
      label: categoryId ? gr.name : `${c.label} › ${gr.name}`,
      services: gr.services.filter(sv => offered.has(sv.id)),
    })))
    .filter(gr => gr.services.length > 0);
  const chooseCategory = (id: string) => {
    setCategoryId(id);
    if (id && serviceId && serviceLocation(serviceId)?.category.id !== id) setServiceId("");
  };

  const isPastDate = normalizeShamsi(preferredDate) < today;
  const isSlotTaken = (slot: string) =>
    bookedSlots.some(b => b.targetId === target.id && b.preferredDate === preferredDate && b.preferredTime === slot) ||
    clientRequests.some(
      r => r.targetId === target.id && r.preferredDate === preferredDate && r.preferredTime === slot &&
        (r.status === "pending" || r.status === "accepted")
    );

  const errors = {
    date: isPastDate ? "این تاریخ گذشته است؛ امروز یا روزی بعد از آن را انتخاب کنید." : null,
    service: !selectedService && !serviceType.trim() ? "خدمت را از فهرست انتخاب کنید یا نام آن را بنویسید." : null,
    time: !preferredTime || isSlotTaken(preferredTime) ? "یک ساعت آزاد انتخاب کنید." : null,
  };
  const shown = (k: keyof typeof errors) => (submitted ? errors[k] : null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (currentUser.id === "guest") {
      toast("کاربر گرامی، برای ثبت نوبت و درخواست خدمات زیبایی ابتدا باید وارد حساب کاربری خود شوید یا ثبت‌نام کنید.");
      return;
    }
    if (isSending) return;
    setSubmitted(true);
    if (Object.values(errors).some(Boolean)) return;
    const service = selectedService?.name || serviceType.trim();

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
      toast((err as Error).message);
      return;
    } finally {
      setIsSending(false);
    }
    toast(`درخواست نوبت شما با موفقیت برای ${targetName} ارسال شد؛ وضعیت آن را در صندوق خود پیگیری کنید.`);
    onClose();
  };

  const dayNote = (() => {
    const parts = normalizeShamsi(preferredDate).split("/");
    const weekend = parts.length === 3 && isShamsiWeekend(+parts[0], +parts[1], +parts[2]);
    return weekend ? "پنج‌شنبه و جمعه: تایید نوبت به پذیرش آرتیست بستگی دارد." : null;
  })();

  return (
    <Modal
      onClose={onClose}
      size="lg"
      title="رزرو نوبت"
      description={<>برای <strong className="text-slate-800">{targetName}</strong>{target.title ? ` · ${target.title}` : ""}</>}
      leading={<img loading="lazy" decoding="async" src={target.avatar} alt="" className="w-11 h-11 rounded-full object-cover border border-slate-200" />}
      footer={
        <div className="flex gap-3">
          <Button type="submit" form="booking-form" loading={isSending} block>
            {!isSending && <Check className="w-4 h-4" />}
            {isSending ? "در حال ثبت..." : "ثبت درخواست نوبت"}
          </Button>
          <Button variant="secondary" onClick={onClose} block>انصراف</Button>
        </div>
      }
    >
      <form id="booking-form" onSubmit={handleSubmit} noValidate className="grid grid-cols-1 md:grid-cols-2 gap-5 items-start text-right">
        <fieldset className="space-y-2 min-w-0">
          <legend className="text-xs font-medium text-slate-700 mb-1.5">۱. تاریخ</legend>
          <PersianDatePicker
            value={preferredDate}
            minDate={today}
            onChange={newDate => {
              setPreferredDate(newDate);
              setPreferredTime("");
            }}
          />
          {shown("date") ? (
            <p role="alert" className="text-xs text-red-600 font-medium">{shown("date")}</p>
          ) : dayNote ? (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-2.5">{dayNote}</p>
          ) : null}
        </fieldset>

        <div className="space-y-4 min-w-0">
          {categories.length > 1 && (
            <Field label="۲. دسته‌بندی خدمت">
              {props => (
                <select {...props} value={categoryId} onChange={e => chooseCategory(e.target.value)} className={`${inputClass} cursor-pointer`}>
                  <option value="">همه دسته‌ها</option>
                  {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              )}
            </Field>
          )}
          <Field
            label={categories.length > 1 ? "خدمت" : "۲. خدمت"}
            error={shown("service")}
            hint={selectedService
              ? `مبلغ پیش‌فرض: ${formatToman(selectedService.price)} · ${toPersianDigits(selectedService.durationMinutes)} دقیقه${selectedService.clinicOnly ? ` · فقط ${CLINIC_LABEL}` : ""}`
              : "برای خدمات خارج از فهرست، مبلغ را آرتیست یا سالن تعیین می‌کند."}
          >
            {props => (
              <select {...props} value={serviceId} onChange={e => setServiceId(e.target.value)} className={`${inputClass} cursor-pointer`}>
                <option value="">سایر خدمات (نام را بنویسید)</option>
                {shownGroups.map(gr => (
                  <optgroup key={gr.label} label={gr.label}>
                    {gr.services.map(sv => (
                      <option key={sv.id} value={sv.id}>
                        {sv.name} — {formatToman(sv.price)}{sv.clinicOnly ? ` (${CLINIC_LABEL})` : ""}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            )}
          </Field>
          {!selectedService && (
            <div className="space-y-2">
              <input
                type="text"
                aria-label="نام خدمت"
                aria-invalid={shown("service") ? true : undefined}
                placeholder="مثال: لایت عسلی، کاشت مژه"
                value={serviceType}
                onChange={e => setServiceType(e.target.value)}
                className={inputClass}
              />
              {target.skills && target.skills.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {target.skills.map((skill, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setServiceType(skill.name)}
                      className="h-9 px-3 text-xs bg-white hover:bg-primary-soft border border-slate-200 text-slate-700 rounded-lg cursor-pointer"
                    >
                      {skill.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <fieldset className="space-y-2">
            <legend className="text-xs font-medium text-slate-700 mb-1.5">۳. ساعت</legend>
            <div role="radiogroup" aria-label="ساعت نوبت" className="grid grid-cols-4 gap-2">
              {TIME_SLOTS.map(slot => {
                const taken = isPastDate || isSlotTaken(slot);
                const isSelected = preferredTime === slot;
                return (
                  <button
                    key={slot}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    disabled={taken}
                    onClick={() => setPreferredTime(slot)}
                    className={`h-12 rounded-xl text-sm font-medium flex flex-col items-center justify-center cursor-pointer disabled:cursor-not-allowed ${
                      taken
                        ? "bg-slate-50 text-slate-400 border border-slate-100"
                        : isSelected
                          ? "bg-primary text-white border border-primary"
                          : "bg-white border border-slate-200 text-slate-700 hover:border-primary"
                    }`}
                  >
                    <span className={taken ? "line-through" : ""}>{toPersianDigits(slot)}</span>
                    {taken && !isPastDate && <span className="text-caption">رزرو شده</span>}
                  </button>
                );
              })}
            </div>
            {shown("time") && <p role="alert" className="text-xs text-red-600 font-medium">{shown("time")}</p>}
          </fieldset>

          <Field label="۴. توضیحات (اختیاری)">
            {props => (
              <textarea
                {...props}
                placeholder="قد مو، سابقه رنگ یا کراتین، حساسیت‌ها..."
                value={requestNote}
                onChange={e => setRequestNote(e.target.value)}
                rows={2}
                maxLength={1000}
                className={`${inputClass} h-auto py-2.5 resize-none`}
              />
            )}
          </Field>
        </div>
      </form>
    </Modal>
  );
}
