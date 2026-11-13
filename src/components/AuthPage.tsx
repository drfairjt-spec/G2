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
      <div className="space-y-2 p-3 bg-sky-50 border border-sky-200 rounded-2xl animate-fade-in">
        <label className="block text-[10px] text-slate-600 font-extrabold mr-1">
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
            className="w-full bg-white border border-slate-200 focus:border-[#0284c7] outline-none text-base rounded-xl p-3 pl-10 text-slate-800 font-black tracking-[0.5em] text-center"
            dir="ltr"
          />
          <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-4" />
        </div>
        {devCode && (
          <p className="text-[10px] font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2">
            حالت آزمایشی (سرور پیامک هنوز متصل نیست): کد {toPersianDigits(devCode)} است.
          </p>
        )}
        <div className="flex items-center justify-between text-[10px] font-bold">
          <button type="button" onClick={resetOtp} className="text-slate-500 hover:text-slate-800 cursor-pointer">
            تغییر شماره
          </button>
          <button
            type="button"
            disabled={resendIn > 0 || isBusy}
            onClick={() => sendCode(otpPhone, mode)}
            className="text-[#0284c7] disabled:text-slate-400 flex items-center gap-1 cursor-pointer disabled:cursor-default"
          >
            <RefreshCw className="w-3 h-3" />
            {resendIn > 0 ? `ارسال مجدد تا ${toPersianDigits(resendIn)} ثانیه` : "ارسال مجدد کد"}
          </button>
        </div>
      </div>
    );

  return (
    <div className="min-h-screen bg-[#F7F5F0] flex flex-col justify-between text-right" dir="rtl">
      
      {/* Visual Landing Banner Header */}
      <header className="bg-white border-b border-slate-200/80 px-4 py-4.5 shadow-3xs">
        <div className="max-w-5xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-[#0284c7] flex items-center justify-center shadow-md">
              <Sparkles className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="text-base font-black text-slate-900 tracking-tight flex items-center gap-1.5">
                لجندین <span className="text-[#0284c7] text-[10px] bg-[#0284c7]/10 px-2 py-0.5 rounded-md font-bold">بستر بازار کار زیبایی</span>
              </h1>
              <p className="text-[10px] text-slate-400 font-bold mt-0.5">بزرگترین شبکه تعاملی، کاریابی و استخدام متخصصین سالن‌های زیبایی</p>
            </div>
          </div>
          <div className="hidden sm:flex items-center gap-1.5 text-xs text-slate-500 font-bold">
            <span>نسخه نهایی پلتفرم</span>
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
          </div>
        </div>
      </header>

      {/* Main Grid View */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-4 py-8 flex flex-col md:flex-row items-center justify-center gap-8 lg:gap-12">
        
        {/* Left Column: Brand Pitch / Features (Visible on larger screens) */}
        <div className="flex-1 space-y-6 text-right max-w-md hidden md:block">
          <div className="space-y-2">
            <span className="text-xs bg-[#0284c7]/10 text-[#0284c7] px-3 py-1.5 rounded-full font-extrabold tracking-wide">جامعه متخصصین زیبایی ایران</span>
            <h2 className="text-2xl font-black text-slate-800 leading-tight">شبکه اجتماعی لجندین چیست؟</h2>
            <p className="text-xs text-slate-500 leading-relaxed font-medium">
              لجندین اولین پلتفرم دوطرفه مجهز به ابزار راداری تخصص‌هاست که مستقیماً آرتیست‌های خلاق را به برترین کارفرمایان سالن‌های لوکس متصل می‌کند.
            </p>
          </div>

          <div className="space-y-4">
            <div className="flex items-start gap-3 bg-white p-4 rounded-2xl border border-slate-100 shadow-3xs">
              <div className="p-2 bg-[#0284c7]/10 rounded-xl text-[#0284c7]">
                <Briefcase className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-slate-800">صندوق پیشنهادات و استخدام مستقیم</h4>
                <p className="text-[10px] text-slate-400 font-medium mt-1">مدیران سالن‌ها می‌توانند با بررسی رزومه‌ها به آرتیست‌ها آفر کاری مستقیم ارسال کنند.</p>
              </div>
            </div>

            <div className="flex items-start gap-3 bg-white p-4 rounded-2xl border border-slate-100 shadow-3xs">
              <div className="p-2 bg-[#0284c7]/10 rounded-xl text-[#0284c7]">
                <Building className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-slate-800">ماتریکس ارزیابی مهارت‌های فنی</h4>
                <p className="text-[10px] text-slate-400 font-medium mt-1">نمودارهای راداری اختصاصی برای سنجش عادلانه ابعاد تخصصی و رضایت‌مندی مراجعین.</p>
              </div>
            </div>

            <div className="flex items-start gap-3 bg-white p-4 rounded-2xl border border-slate-100 shadow-3xs">
              <div className="p-2 bg-[#0284c7]/10 rounded-xl text-[#0284c7]">
                <Sparkles className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-slate-800">خوراک تعاملی همکاران (Feed)</h4>
                <p className="text-[10px] text-slate-400 font-medium mt-1">به اشتراک‌گذاری روزانه تصاویر، نمونه کارهای جدید، فرصت‌های فورس‌ماژور و تجربیات همکاران.</p>
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: Authentication Form Card */}
        <div className="w-full max-w-md bg-white border border-slate-200/80 rounded-3xl shadow-lg overflow-hidden flex flex-col shrink-0">
          
          {/* Tab selectors */}
          <div className="flex border-b border-slate-100 bg-slate-50/50">
            <button
              onClick={() => switchTab("login")}
              className={`flex-1 text-center py-4 text-xs font-extrabold transition-all cursor-pointer flex items-center justify-center gap-2 ${
                activeTab === "login"
                  ? "bg-white text-[#0284c7] border-b-2 border-[#0284c7]"
                  : "text-slate-400 hover:text-slate-700 hover:bg-slate-50/80"
              }`}
            >
              <LogIn className="w-4 h-4" />
              ورود به سیستم
            </button>
            <button
              onClick={() => switchTab("register")}
              className={`flex-1 text-center py-4 text-xs font-extrabold transition-all cursor-pointer flex items-center justify-center gap-2 ${
                activeTab === "register"
                  ? "bg-white text-[#0284c7] border-b-2 border-[#0284c7]"
                  : "text-slate-400 hover:text-slate-700 hover:bg-slate-50/80"
              }`}
            >
              <UserPlus className="w-4 h-4" />
              عضویت آرتیست / سالن جدید
            </button>
          </div>

          <div className="p-6 space-y-4 flex-1">
            
            {/* Feedback Notifications */}
            {errorMsg && (
              <div className="bg-rose-50 border border-rose-200 text-rose-700 p-3.5 rounded-2xl text-[11px] font-bold flex items-center gap-2 animate-fade-in">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {successMsg && (
              <div className="bg-emerald-50 border border-emerald-200 text-emerald-700 p-3.5 rounded-2xl text-[11px] font-bold flex items-center gap-2 animate-fade-in">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{successMsg}</span>
              </div>
            )}

            {/* LOGIN PANEL */}
            {activeTab === "login" && (
              <form onSubmit={handleLoginSubmit} className="space-y-4">
                <div className="text-center pb-2">
                  <h3 className="text-sm font-black text-slate-800">خوش آمدید! وارد لجندین شوید</h3>
                  <p className="text-[10px] text-slate-400 font-bold mt-1">شماره موبایل خود را وارد کنید تا کد ورود برایتان ارسال شود.</p>
                </div>

                <div className="space-y-1">
                  <label className="block text-[10px] text-slate-500 font-extrabold mr-1">شماره موبایل *</label>
                  <div className="relative">
                    <input
                      type="text"
                      required
                      placeholder="مثال: 09121111111"
                      value={loginPhone}
                      readOnly={Boolean(otpPhone)}
                      inputMode="tel"
                      onChange={(e) => setLoginPhone(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#0284c7] outline-none text-xs rounded-xl p-3 pl-10 text-slate-800 font-bold tracking-wider"
                    />
                    <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                  </div>
                </div>

                {renderOtpStep("login")}

                <button
                  type="submit"
                  disabled={isBusy}
                  className="w-full bg-[#0284c7] hover:bg-[#0369a1] disabled:opacity-60 text-white py-3 rounded-xl text-xs font-black shadow-md transition-all active:scale-98 cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <LogIn className="w-4 h-4" />
                  {otpPhone ? "تأیید کد و ورود" : "دریافت کد ورود"}
                </button>
              </form>
            )}

            {/* REGISTER PANEL */}
            {activeTab === "register" && (
              <form onSubmit={handleRegisterSubmit} className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
                
                {/* Role Switcher in registration */}
                <div className="space-y-1.5">
                  <label className="block text-[10px] text-slate-500 font-extrabold mr-1">نوع کاربری خود را انتخاب کنید *</label>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => setRegRole("artist")}
                      className={`py-2 rounded-xl text-[10px] font-black border text-center cursor-pointer transition-all ${
                        regRole === "artist"
                          ? "bg-[#0284c7]/10 border-[#0284c7] text-[#0284c7] font-black"
                          : "bg-white border-slate-200 text-slate-500 hover:bg-slate-50"
                      }`}
                    >
                      🎨 متخصص
                    </button>
                    <button
                      type="button"
                      onClick={() => setRegRole("manager")}
                      className={`py-2 rounded-xl text-[10px] font-black border text-center cursor-pointer transition-all ${
                        regRole === "manager"
                          ? "bg-[#0284c7]/10 border-[#0284c7] text-[#0284c7] font-black"
                          : "bg-white border-slate-200 text-slate-500 hover:bg-slate-50"
                      }`}
                    >
                      🏢 سالن‌دار
                    </button>
                    <button
                      type="button"
                      onClick={() => setRegRole("client")}
                      className={`py-2 rounded-xl text-[10px] font-black border text-center cursor-pointer transition-all ${
                        regRole === "client"
                          ? "bg-[#0284c7]/10 border-[#0284c7] text-[#0284c7] font-black"
                          : "bg-white border-slate-200 text-slate-500 hover:bg-slate-50"
                      }`}
                    >
                      🛍️ مشتری
                    </button>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="block text-[10px] text-slate-500 font-extrabold mr-1">نام و نام خانوادگی *</label>
                  <div className="relative">
                    <input
                      type="text"
                      required
                      placeholder="مثال: الناز راد"
                      value={regName}
                      onChange={(e) => setRegName(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#0284c7] outline-none text-xs rounded-xl p-2.5 pl-9 text-slate-800 font-bold"
                    />
                    <UserIcon className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="block text-[10px] text-slate-500 font-extrabold mr-1">شماره موبایل *</label>
                  <div className="relative">
                    <input
                      type="text"
                      required
                      placeholder="مثال: 09121234567"
                      value={regPhone}
                      readOnly={Boolean(otpPhone)}
                      inputMode="tel"
                      onChange={(e) => setRegPhone(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#0284c7] outline-none text-xs rounded-xl p-2.5 pl-9 text-slate-800 font-bold tracking-wider"
                    />
                    <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="block text-[10px] text-slate-500 font-extrabold mr-1">شهر محل فعالیت *</label>
                  <select
                    value={regCity}
                    onChange={(e) => setRegCity(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#0284c7] outline-none text-xs rounded-xl p-2.5 text-slate-800 font-bold"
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
                  <div className="p-3 bg-slate-50 border border-slate-150 rounded-2xl space-y-2.5 animate-fade-in">
                    <span className="text-[9px] text-[#0284c7] font-black block">🏢 اطلاعات تکمیلی سالن‌دار:</span>
                    
                    <div className="space-y-1">
                      <label className="block text-[9px] text-slate-400 font-extrabold">نام تجاری سالن زیبایی *</label>
                      <input
                        type="text"
                        placeholder="مثال: سالن زیبایی شیک‌رخ"
                        value={salonName}
                        onChange={(e) => setSalonName(e.target.value)}
                        className="w-full bg-white border border-slate-200 focus:border-[#0284c7] outline-none text-xs rounded-lg p-2 text-slate-800 font-bold"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="block text-[9px] text-slate-400 font-extrabold">آدرس پستی سالن</label>
                      <input
                        type="text"
                        placeholder="مثال: جردن، خیابان گلفام، پلاک ۱۰"
                        value={salonLocation}
                        onChange={(e) => setSalonLocation(e.target.value)}
                        className="w-full bg-white border border-slate-200 focus:border-[#0284c7] outline-none text-xs rounded-lg p-2 text-slate-800 font-medium"
                      />
                    </div>
                  </div>
                )}

                {regRole === "artist" && (
                  <div className="p-3 bg-slate-50 border border-slate-150 rounded-2xl space-y-2.5 animate-fade-in">
                    <span className="text-[9px] text-[#0284c7] font-black block">🎨 اطلاعات تخصصی آرتیست:</span>
                    
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <label className="block text-[9px] text-slate-400 font-extrabold">عنوان تخصص شما *</label>
                        <input
                          type="text"
                          placeholder="مثال: مستر هیرکات"
                          value={artistTitle}
                          onChange={(e) => setArtistTitle(e.target.value)}
                          className="w-full bg-white border border-slate-200 focus:border-[#0284c7] outline-none text-xs rounded-lg p-2 text-slate-800 font-bold"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="block text-[9px] text-slate-400 font-extrabold">لاین اصلی فعالیت</label>
                        <select
                          value={artistCategory}
                          onChange={(e) => setArtistCategory(e.target.value)}
                          className="w-full bg-white border border-slate-200 focus:border-[#0284c7] outline-none text-xs rounded-lg p-2 text-slate-800 font-bold"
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
                      <label className="block text-[9px] text-slate-400 font-extrabold">اولین مهارت شاخص و کلیدی شما *</label>
                      <input
                        type="text"
                        placeholder="مثال: تکنیک ایرتاچ روسی"
                        value={artistSkillName}
                        onChange={(e) => setArtistSkillName(e.target.value)}
                        className="w-full bg-white border border-slate-200 focus:border-[#0284c7] outline-none text-xs rounded-lg p-2 text-slate-800 font-bold"
                      />
                    </div>
                  </div>
                )}

                {renderOtpStep("register")}

                <button
                  type="submit"
                  disabled={isBusy}
                  className="w-full bg-[#0284c7] hover:bg-[#0369a1] disabled:opacity-60 text-white py-2.5 rounded-xl text-xs font-black shadow-md transition-all active:scale-98 cursor-pointer mt-3"
                >
                  {otpPhone ? "تکمیل ثبت‌نام و ورود به پنل کاربری" : "دریافت کد تأیید شماره"}
                </button>
              </form>
            )}

          </div>

          {/* DEMO ACCOUNTS — only while the server is in OTP dev mode */}
          {devMode && (
          <div className="bg-slate-50 border-t border-slate-100 p-4.5">
            <span className="text-[10px] text-slate-400 font-extrabold uppercase tracking-wide block mb-3 text-center">
              🔐 ورود سریع آزمایشی (فقط با یک کلیک)
            </span>
            <div className="grid grid-cols-2 gap-2">
              {demoAccounts.map((demo) => (
                <button
                  key={demo.phone}
                  type="button"
                  onClick={() => handleDemoClick(demo.phone)}
                  className="flex items-center gap-2 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl p-2 transition-all cursor-pointer text-right group"
                >
                  <img
                    src={demo.avatar}
                    alt={demo.name}
                    className="w-7 h-7 rounded-full object-cover border border-slate-100 shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <h5 className="text-[9.5px] font-black text-slate-800 truncate group-hover:text-[#0284c7]">{demo.name}</h5>
                    <p className="text-[8px] text-[#0284c7] font-extrabold truncate">{demo.role}</p>
                  </div>
                </button>
              ))}
            </div>
          </div>
          )}

        </div>

      </main>

      {/* Decorative footer details */}
      <footer className="bg-white border-t border-slate-150 py-4 px-4 text-center">
        <p className="text-[10px] text-slate-400 font-bold">لجندین، شبکه کاریابی سالن‌های زیبایی کشور. طراحی شده بر پایه استاندارد مدرن و پرسونای بازار.</p>
      </footer>

    </div>
  );
}
