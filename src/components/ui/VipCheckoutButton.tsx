import { useEffect, useState } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { apiJson } from "../../utils/api";
import { formatToman, toPersianDigits } from "../../utils/shamsi";
import { toast } from "./feedback";

interface VipOffer { enabled: boolean; sandbox: boolean; priceToman: number; days: number }

/**
 * Buys the VIP subscription through the Zarinpal gateway. VIP is only switched
 * on by the server after it verifies the payment (src/server/payments.ts), so
 * this button never changes the user locally; it sends them to the gateway.
 */
export function VipCheckoutButton({ label, className = "" }: { label: string; className?: string }) {
  const [offer, setOffer] = useState<VipOffer | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    apiJson<VipOffer>("/api/payments/vip").then(o => alive && setOffer(o)).catch(() => {});
    return () => { alive = false; };
  }, []);

  const start = async () => {
    setBusy(true);
    try {
      const { url } = await apiJson<{ url: string }>("/api/payments/vip", { method: "POST" });
      window.location.assign(url);
    } catch (err) {
      toast(err instanceof Error ? err.message : "اتصال به درگاه پرداخت ناموفق بود", "error");
      setBusy(false);
    }
  };

  if (offer && !offer.enabled) {
    return (
      <span className={`inline-flex items-center justify-center gap-2 min-h-11 px-6 rounded-xl text-sm font-bold bg-slate-100 text-slate-600 ${className}`}>
        اشتراک VIP به‌زودی
      </span>
    );
  }

  return (
    <div className="flex flex-col items-center gap-1">
      <button
        type="button"
        onClick={start}
        disabled={busy}
        className={`bg-gradient-to-r from-amber-500 to-yellow-500 hover:from-amber-600 hover:to-yellow-600 text-slate-950 font-bold min-h-11 px-6 py-3 rounded-xl text-sm shadow-md transition-all active:scale-95 cursor-pointer disabled:opacity-60 disabled:cursor-wait flex items-center justify-center gap-2 ${className}`}
      >
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
        {label}
      </button>
      {offer && (
        <span className="text-xs opacity-80 text-center">
          {formatToman(offer.priceToman)} برای {toPersianDigits(offer.days)} روز
          {offer.sandbox && " · درگاه آزمایشی (بدون پرداخت واقعی)"}
        </span>
      )}
    </div>
  );
}
