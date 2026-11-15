import { useState } from "react";
import { Star, Loader2 } from "lucide-react";
import { serverAction } from "../utils/api";
import { toast } from "./ui/feedback";
import { toPersianDigits } from "../utils/shamsi";

/**
 * Lets a client rate one of their own accepted bookings after its date.
 * The server checks ownership, status, date and one-review-per-booking
 * (src/server/reviews.ts); this form only collects the rating and comment.
 */
export function ReviewBookingForm({ bookingId, targetName, onDone }: { bookingId: string; targetName: string; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="w-full mt-2.5 min-h-11 py-2 bg-primary text-white hover:bg-primary-hover text-xs font-bold rounded-xl cursor-pointer flex items-center justify-center gap-1.5"
      >
        <Star className="w-4 h-4" /> ثبت نظر و امتیاز
      </button>
    );
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rating) { toast("یک امتیاز از ۱ تا ۵ انتخاب کنید", "error"); return; }
    setBusy(true);
    try {
      await serverAction("/api/reviews", { bookingId, rating, comment: comment.trim() });
      toast(`نظر شما برای ${targetName} ثبت شد`);
      onDone();
    } catch (err) {
      toast((err as Error).message, "error");
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="mt-2.5 space-y-2.5 border-t border-slate-100 pt-3">
      <fieldset>
        <legend className="text-xs font-bold text-slate-700 mb-1">امتیاز شما به {targetName}</legend>
        <div className="flex gap-1" role="radiogroup" aria-label="امتیاز">
          {[1, 2, 3, 4, 5].map(n => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={rating === n}
              aria-label={`${toPersianDigits(n)} ستاره`}
              onClick={() => setRating(n)}
              className="w-11 h-11 flex items-center justify-center rounded-lg hover:bg-amber-50 cursor-pointer"
            >
              <Star className={`w-6 h-6 ${n <= rating ? "fill-amber-400 stroke-amber-400" : "stroke-slate-300"}`} />
            </button>
          ))}
        </div>
      </fieldset>
      <label className="block text-xs font-bold text-slate-700">
        نظر شما (اختیاری)
        <textarea
          id={`review-${bookingId}`}
          value={comment}
          onChange={e => setComment(e.target.value)}
          maxLength={1000}
          rows={3}
          className="mt-1 w-full rounded-xl border border-slate-200 p-2.5 text-sm font-normal focus:outline-none focus:ring-2 focus:ring-primary/30"
          placeholder="از کیفیت خدمت، رفتار و نظم سالن بنویسید"
        />
      </label>
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={busy}
          className="flex-1 min-h-11 bg-primary text-white hover:bg-primary-hover text-xs font-bold rounded-xl cursor-pointer disabled:opacity-60 flex items-center justify-center gap-1.5"
        >
          {busy && <Loader2 className="w-4 h-4 animate-spin" />} ثبت نظر
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="min-h-11 px-4 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
        >
          انصراف
        </button>
      </div>
    </form>
  );
}
