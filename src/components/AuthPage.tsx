import React, { useEffect, useState } from "react";
import { User, UserRole } from "../types";
import { apiJson } from "../utils/api";
import { toPersianDigits } from "../utils/shamsi";
import { 
  LogIn, UserPlus, Phone, Lock, User as UserIcon, MapPin, 
  Briefcase, Sparkles, Building, ChevronRight, CheckCircle2, AlertCircle, KeyRound, RefreshCw
} from "lucide-react";

interface AuthPageProps {
  allUsers: User[];
  onLoginSuccess: (user: User) => void;
  onRegisterSuccess: (updatedUsersList: User[], loggedInUser: User) => void;
}

export default function AuthPage({ allUsers, onLoginSuccess, onRegisterSuccess }: AuthPageProps) {
  const [activeTab, setActiveTab] = useState<"login" | "register">("login");
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  // Login Form States
  const [loginPhone, setLoginPhone] = useState("");

  // OTP step state (shared by login and registration)
  const [otpPhone, setOtpPhone] = useState<string | null>(null); // normalised phone a code was sent to
  const [otpCode, setOtpCode] = useState("");
  const [resendIn, setResendIn] = useState(0);
  const [devCode, setDevCode] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [devMode, setDevMode] = useState(false);

  // Registration Form States
  const [regName, setRegName] = useState("");
  const [regPhone, setRegPhone] = useState("");
  const [regCity, setRegCity] = useState("تهران");
  const [regRole, setRegRole] = useState<UserRole>("artist");

  // Manager-specific registration states
  const [salonName, setSalonName] = useState("");
  const [salonLocation, setSalonLocation] = useState("");

  // Artist-specific registration states
  const [artistTitle, setArtistTitle] = useState("");
  const [artistCategory, setArtistCategory] = useState("رنگ مو");
  const [artistSkillName, setArtistSkillName] = useState("");

  // Demo Accounts for Quick One-Click Login
  const demoAccounts = [
    {
      name: "مریم رادمنش",
      role: "مدیر سالن",
      phone: "09121111111",
      avatar: "https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?q=80&w=80&auto=format&fit=crop",
      desc: "مدیریت خانه زیبایی لجند"
    },
    {
      name: "سرنا ونس (موسوی)",
      role: "آرتیست زیبایی",
      phone: "09126666666",
      avatar: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?q=80&w=80&auto=format&fit=crop",
      desc: "مستر رنگ و لایت فانتزی"
    },
    {
      name: "غزل نیکو",
      role: "آرتیست ناخن",
      phone: "09128888888",
      avatar: "https://images.unsplash.com/photo-1494790108377-be9c29b29330?q=80&w=80&auto=format&fit=crop",
      desc: "مدرس ناخن و کاشت مینیاتوری"
    },
    {
      name: "الناز افشار",
      role: "مشتری",
      phone: "09120000003",
      avatar: "https://images.unsplash.com/photo-1531746020798-e6953c6e8e04?q=80&w=80&auto=format&fit=crop",
      desc: "بلاگر مد و سبک زندگی"
    }
  ];

  // Demo shortcuts are only offered while the server is in OTP dev mode
  // (no SMS provider connected, not production).
  useEffect(() => {
    apiJson<{ devMode: boolean }>("/api/auth/config")
      .then(c => setDevMode(c.devMode))
      .catch(() => setDevMode(false));
  }, []);

  // Resend countdown
  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn(n => n - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  const resetOtp = () => {
    setOtpPhone(null);
    setOtpCode("");
    setDevCode(null);
    setResendIn(0);
  };

  const switchTab = (tab: "login" | "register") => {
    setActiveTab(tab);
    setErrorMsg("");
    setSuccessMsg("");
    resetOtp();
  };

  interface OtpRequestResult {
    phone: string;
    isRegistered: boolean;
    resendInSeconds: number;
    devMode?: boolean;
    devCode?: string;
  }

  const sendCode = async (phone: string, mode: "login" | "register") => {
    setErrorMsg("");
    setSuccessMsg("");
    setIsBusy(true);
    try {
      const r = await apiJson<OtpRequestResult>("/api/auth/request-otp", {
        method: "POST",
        body: JSON.stringify({ phone })
      });
      if (mode === "login" && !r.isRegistered) {
        // New number: move to registration with the phone pre-filled.
        setActiveTab("register");
        setRegPhone(r.phone);
        setSuccessMsg("این شماره هنوز ثبت‌نام نشده است. فرم زیر را تکمیل کنید؛ کد تأیید برایتان ارسال شد.");
      } else if (mode === "register" && r.isRegistered) {
        setActiveTab("login");
        setLoginPhone(r.phone);
        setSuccessMsg("این شماره قبلاً ثبت شده است. کد ورود برایتان ارسال شد.");
      } else {
        setSuccessMsg(`کد تأیید به شماره ${toPersianDigits(r.phone)} ارسال شد.`);
      }
      setOtpPhone(r.phone);
      setOtpCode("");
      setResendIn(r.resendInSeconds);
      setDevCode(r.devMode ? r.devCode ?? null : null);
    } catch (e: any) {
      setErrorMsg(e.message);
    } finally {
      setIsBusy(false);
    }
  };

  const buildProfile = () => ({
    name: regName.trim(),
    role: regRole,
    city: regCity,
    salonName: salonName.trim(),
    salonLocation: salonLocation.trim(),
    artistTitle: artistTitle.trim(),
    artistCategory,
    artistSkillName: artistSkillName.trim()
  });

  const verifyCode = async (phone: string, code: string, withProfile: boolean) => {
    setErrorMsg("");
    setIsBusy(true);
    try {
      const r = await apiJson<{ user: User; isNew: boolean }>("/api/auth/verify-otp", {
        method: "POST",
        body: JSON.stringify({ phone, code, profile: withProfile ? buildProfile() : undefined })
      });
      setSuccessMsg(r.isNew ? "ثبت‌نام شما با موفقیت انجام شد! در حال ورود به پنل..." : `خوش آمدید، ${r.user.name}! در حال ورود...`);
      setTimeout(() => {
        if (r.isNew) {
          onRegisterSuccess([r.user, ...allUsers.filter(u => u.id !== r.user.id)], r.user);
        } else {
          onLoginSuccess(r.user);
        }
      }, 600);
    } catch (e: any) {
      setErrorMsg(e.message);
    } finally {
      setIsBusy(false);
    }
  };

  const handleDemoClick = (phone: string) => {
    // Dev mode only: the fixed demo code logs in without requesting a code.
    verifyCode(phone, "12345", false);
  };

  const handleLoginSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (otpPhone) {
      verifyCode(otpPhone, otpCode, false);
    } else {
      if (!loginPhone.trim()) {
        setErrorMsg("لطفاً شماره موبایل را وارد نمایید.");
        return;
      }
      sendCode(loginPhone, "login");
    }
  };

  const handleRegisterSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!regName.trim() || !regPhone.trim()) {
      setErrorMsg("لطفاً تمامی فیلدهای اجباری ستاره‌دار (*) را پر کنید.");
      return;
    }
    if (regRole === "manager" && !salonName.trim()) {
      setErrorMsg("لطفاً نام سالن زیبایی خود را وارد نمایید.");
      return;
    }
    if (otpPhone) {
      verifyCode(otpPhone, otpCode, true);
    } else {
      sendCode(regPhone, "register");
    }
  };

  // Code entry block, shown under the form once a code has been sent.
  const renderOtpStep = (mode: "login" | "register") =>
    otpPhone && (
      <div className="space-y-2 p-3 bg-primary-soft border border-primary/25 rounded-2xl animate-fade-in">
        <label className="block text-xs text-slate-600 font-bold mr-1">
          کد ۵ رقمی ارسال‌شده به {toPersianDigits(otpPhone)} *
        </label>
        <div className="relative">
          <input
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={5}
            required
            autoFocus
            placeholder="- - - - -"
            value={otpCode}
            onChange={(e) => setOtpCode(e.target.value.replace(/[^\d۰-۹]/g, ""))}
            className="w-full bg-white border border-slate-200 focus:border-primary outline-none text-base rounded-xl p-3 pl-10 text-slate-800 font-black tracking-[0.5em] text-center"
            dir="ltr"
          />
          <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-4" />
        </div>
        {devCode && (
          <p className="text-xs font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2">
            حالت آزمایشی (سرور پیامک هنوز متصل نیست): کد {toPersianDigits(devCode)} است.
          </p>
        )}
        <div className="flex items-center justify-between text-xs font-bold">
          <button type="button" onClick={resetOtp} className="text-slate-500 hover:text-slate-800 cursor-pointer">
            تغییر شماره
          </button>
          <button
            type="button"
            disabled={resendIn > 0 || isBusy}
            onClick={() => sendCode(otpPhone, mode)}
            className="text-primary disabled:text-slate-400 flex items-center gap-1 cursor-pointer disabled:cursor-default"
          >
            <RefreshCw className="w-3 h-3" />
            {resendIn > 0 ? `ارسال مجدد تا ${toPersianDigits(resendIn)} ثانیه` : "ارسال مجدد کد"}
          </button>
        </div>
      </div>
    );

  return (
    <div className="flex flex-col text-right" dir="rtl">
          
          {/* Tab selectors */}
          <div role="tablist" className="flex border-b border-slate-100 bg-slate-50/50 sticky top-0 z-10">
            <button
              onClick={() => switchTab("login")}
              className={`flex-1 text-center py-4 text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-2 ${
                activeTab === "login"
                  ? "bg-white text-primary border-b-2 border-primary"
                  : "text-slate-400 hover:text-slate-700 hover:bg-slate-50/80"
              }`}
            >
              <LogIn className="w-4 h-4" />
              ورود
            </button>
            <button
              onClick={() => switchTab("register")}
              className={`flex-1 text-center py-4 text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-2 ${
                activeTab === "register"
                  ? "bg-white text-primary border-b-2 border-primary"
                  : "text-slate-400 hover:text-slate-700 hover:bg-slate-50/80"
              }`}
            >
              <UserPlus className="w-4 h-4" />
              ساخت حساب
            </button>
          </div>

          <div className="p-6 space-y-4 flex-1">
            
            {/* Feedback Notifications */}
            {errorMsg && (
              <div className="bg-red-50 border border-red-200 text-red-700 p-3.5 rounded-2xl text-xs font-bold flex items-center gap-2 animate-fade-in">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {successMsg && (
              <div className="bg-emerald-50 border border-emerald-200 text-emerald-700 p-3.5 rounded-2xl text-xs font-bold flex items-center gap-2 animate-fade-in">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{successMsg}</span>
              </div>
            )}

            {/* LOGIN PANEL */}
            {activeTab === "login" && (
              <form onSubmit={handleLoginSubmit} className="space-y-4">

                <div className="space-y-1">
                  <label className="block text-xs text-slate-500 font-bold mr-1">شماره موبایل *</label>
                  <div className="relative">
                    <input
                      required
                      aria-label="شماره موبایل"
                      placeholder="۰۹۱۲۱۲۳۴۵۶۷"
                      value={loginPhone}
                      readOnly={Boolean(otpPhone)}
                      type="tel" inputMode="tel" autoComplete="tel" dir="ltr"
                      onChange={(e) => setLoginPhone(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 focus:bg-white focus:border-primary outline-none text-xs rounded-xl p-3 pl-10 text-slate-800 font-bold tracking-wider"
                    />
                    <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                  </div>
                </div>

                {renderOtpStep("login")}

                <button
                  type="submit"
                  disabled={isBusy}
                  className="w-full bg-primary hover:bg-primary-hover disabled:opacity-60 text-white py-3 rounded-xl text-xs font-bold shadow-md transition-all active:scale-98 cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <LogIn className="w-4 h-4" />
                  {otpPhone ? "تأیید کد و ورود" : "دریافت کد ورود"}
                </button>
                <p className="text-center text-xs text-slate-500">
                  حساب ندارید؟{" "}
                  <button type="button" onClick={() => switchTab("register")} className="text-primary font-bold underline-offset-2 hover:underline cursor-pointer">ساخت حساب</button>
                </p>
              </form>
            )}

            {/* REGISTER PANEL */}
            {activeTab === "register" && (
              <form onSubmit={handleRegisterSubmit} className="space-y-3">
                
                {/* Role Switcher in registration */}
                <div className="space-y-1.5">
                  <label className="block text-xs text-slate-500 font-bold mr-1">نوع کاربری خود را انتخاب کنید *</label>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => setRegRole("artist")}
                      className={`py-2 rounded-xl text-xs font-bold border text-center cursor-pointer transition-all ${
                        regRole === "artist"
                          ? "bg-primary/10 border-primary text-primary font-bold"
                          : "bg-white border-slate-200 text-slate-500 hover:bg-slate-50"
                      }`}
                    >
                      🎨 متخصص
                    </button>
                    <button
                      type="button"
                      onClick={() => setRegRole("manager")}
                      className={`py-2 rounded-xl text-xs font-bold border text-center cursor-pointer transition-all ${
                        regRole === "manager"
                          ? "bg-primary/10 border-primary text-primary font-bold"
                          : "bg-white border-slate-200 text-slate-500 hover:bg-slate-50"
                      }`}
                    >
                      🏢 سالن‌دار
                    </button>
                    <button
                      type="button"
                      onClick={() => setRegRole("client")}
                      className={`py-2 rounded-xl text-xs font-bold border text-center cursor-pointer transition-all ${
                        regRole === "client"
                          ? "bg-primary/10 border-primary text-primary font-bold"
                          : "bg-white border-slate-200 text-slate-500 hover:bg-slate-50"
                      }`}
                    >
                      🛍️ مشتری
                    </button>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="block text-xs text-slate-500 font-bold mr-1">نام و نام خانوادگی *</label>
                  <div className="relative">
                    <input
                      type="text"
                      required
                      placeholder="مثال: الناز راد"
                      value={regName}
                      onChange={(e) => setRegName(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 focus:bg-white focus:border-primary outline-none text-xs rounded-xl p-2.5 pl-9 text-slate-800 font-bold"
                    />
                    <UserIcon className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="block text-xs text-slate-500 font-bold mr-1">شماره موبایل *</label>
                  <div className="relative">
                    <input
                      required
                      aria-label="شماره موبایل"
                      placeholder="۰۹۱۲۱۲۳۴۵۶۷"
                      value={regPhone}
                      readOnly={Boolean(otpPhone)}
                      type="tel" inputMode="tel" autoComplete="tel" dir="ltr"
                      onChange={(e) => setRegPhone(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 focus:bg-white focus:border-primary outline-none text-xs rounded-xl p-2.5 pl-9 text-slate-800 font-bold tracking-wider"
                    />
                    <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="block text-xs text-slate-500 font-bold mr-1">شهر محل فعالیت *</label>
                  <select
                    value={regCity}
                    onChange={(e) => setRegCity(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 focus:bg-white focus:border-primary outline-none text-xs rounded-xl p-2.5 text-slate-800 font-bold"
                  >
                    <option value="تهران">تهران</option>
                    <option value="اصفهان">اصفهان</option>
                    <option value="شیراز">شیراز</option>
                    <option value="مشهد">مشهد</option>
                    <option value="تبریز">تبریز</option>
                  </select>
                </div>

                {/* ROLE-SPECIFIC ADDITIONAL FIELDS */}
                {regRole === "manager" && (
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-2xl space-y-2.5 animate-fade-in">
                    <span className="text-caption text-primary font-bold block">🏢 اطلاعات تکمیلی سالن‌دار:</span>
                    
                    <div className="space-y-1">
                      <label className="block text-caption text-slate-400 font-bold">نام تجاری سالن زیبایی *</label>
                      <input
                        type="text"
                        placeholder="مثال: سالن زیبایی شیک‌رخ"
                        value={salonName}
                        onChange={(e) => setSalonName(e.target.value)}
                        className="w-full bg-white border border-slate-200 focus:border-primary outline-none text-xs rounded-lg p-2 text-slate-800 font-bold"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="block text-caption text-slate-400 font-bold">آدرس پستی سالن</label>
                      <input
                        type="text"
                        placeholder="مثال: جردن، خیابان گلفام، پلاک ۱۰"
                        value={salonLocation}
                        onChange={(e) => setSalonLocation(e.target.value)}
                        className="w-full bg-white border border-slate-200 focus:border-primary outline-none text-xs rounded-lg p-2 text-slate-800 font-medium"
                      />
                    </div>
                  </div>
                )}

                {regRole === "artist" && (
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-2xl space-y-2.5 animate-fade-in">
                    <span className="text-caption text-primary font-bold block">🎨 اطلاعات تخصصی آرتیست:</span>
                    
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <label className="block text-caption text-slate-400 font-bold">عنوان تخصص شما *</label>
                        <input
                          type="text"
                          placeholder="مثال: مستر هیرکات"
                          value={artistTitle}
                          onChange={(e) => setArtistTitle(e.target.value)}
                          className="w-full bg-white border border-slate-200 focus:border-primary outline-none text-xs rounded-lg p-2 text-slate-800 font-bold"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="block text-caption text-slate-400 font-bold">لاین اصلی فعالیت</label>
                        <select
                          value={artistCategory}
                          onChange={(e) => setArtistCategory(e.target.value)}
                          className="w-full bg-white border border-slate-200 focus:border-primary outline-none text-xs rounded-lg p-2 text-slate-800 font-bold"
                        >
                          <option value="رنگ مو">رنگ مو</option>
                          <option value="ناخن">لاین ناخن</option>
                          <option value="میکاپ">میکاپ</option>
                          <option value="پوست">پوست و فیشیال</option>
                          <option value="مژه">مژه و ابرو</option>
                        </select>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="block text-caption text-slate-400 font-bold">اولین مهارت شاخص و کلیدی شما *</label>
                      <input
                        type="text"
                        placeholder="مثال: تکنیک ایرتاچ روسی"
                        value={artistSkillName}
                        onChange={(e) => setArtistSkillName(e.target.value)}
                        className="w-full bg-white border border-slate-200 focus:border-primary outline-none text-xs rounded-lg p-2 text-slate-800 font-bold"
                      />
                    </div>
                  </div>
                )}

                {renderOtpStep("register")}

                <button
                  type="submit"
                  disabled={isBusy}
                  className="w-full bg-primary hover:bg-primary-hover disabled:opacity-60 text-white py-2.5 rounded-xl text-xs font-bold shadow-md transition-all active:scale-98 cursor-pointer mt-3"
                >
                  {otpPhone ? "تکمیل ثبت‌نام و ورود به پنل کاربری" : "دریافت کد تأیید شماره"}
                </button>
              </form>
            )}

          </div>

          {/* DEMO ACCOUNTS — only while the server is in OTP dev mode */}
          {import.meta.env.DEV && devMode && (
          <div className="bg-slate-50 border-t border-slate-100 p-4.5">
            <span className="text-xs text-slate-400 font-bold uppercase tracking-wide block mb-3 text-center">
              ورود آزمایشی (فقط در محیط توسعه)
            </span>
            <div className="grid grid-cols-2 gap-2">
              {demoAccounts.map((demo) => (
                <button
                  key={demo.phone}
                  type="button"
                  onClick={() => handleDemoClick(demo.phone)}
                  className="flex items-center gap-2 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl p-2 transition-all cursor-pointer text-right group"
                >
                  <img loading="lazy" decoding="async"
                    src={demo.avatar}
                    alt={demo.name}
                    className="w-7 h-7 rounded-full object-cover border border-slate-100 shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <h5 className="text-caption font-bold text-slate-800 truncate group-hover:text-primary">{demo.name}</h5>
                    <p className="text-caption text-primary font-bold truncate">{demo.role}</p>
                  </div>
                </button>
              ))}
            </div>
          </div>
          )}

    </div>
  );
}
