import React, { useState } from "react";
import { DialogShell } from "./ui/Modal";
import { User, Skill, HiringOffer, JobApplication } from "../types";
import { Search, MapPin, Briefcase, Star, Filter, Send, Calendar, Clock, DollarSign, Sparkles, Check, ChevronDown, Award, Scale, Upload, FileText } from "lucide-react";
import { toPersianDigits, formatToman, getCurrentJalaliDateString } from "../utils/shamsi";
import ArtistComparisonView from "./ArtistComparisonView";
import { serverAction } from "../utils/api";
import { uploadFile } from "../utils/uploadFile";
import { toast } from "./ui/feedback";


interface HiringMarketplaceProps {
  currentUser: User;
  allUsers: User[];
  onUpdateUsers: (users: User[]) => void;
  hiringOffers: HiringOffer[];
  onAddHiringOffer: (offer: HiringOffer) => void;
  /** Taken slots from /api/booked-slots; other clients' bookings are not sent to this browser. */
}

const CITIES = ["همه شهرهای ایران", "تهران", "اصفهان", "شیراز", "مشهد"];

export default function HiringMarketplace({
  currentUser,
  allUsers = [],
  onUpdateUsers,
  hiringOffers = [],
  onAddHiringOffer,
}: HiringMarketplaceProps) {
  // Filters
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedCity, setSelectedCity] = useState("همه شهرهای ایران");
  const [selectedSkill, setSelectedSkill] = useState("");
  const [onlyAvailableForHiring, setOnlyAvailableForHiring] = useState(false);
  
  // Tab control and preselection for Comparison View
  const [activeTab, setActiveTab] = useState<"list" | "compare">("list");
  const [compareArtistAId, setCompareArtistAId] = useState<string>("");
  const [compareArtistBId, setCompareArtistBId] = useState<string>("");
  
  // Modals state
  const [selectedArtistForOffer, setSelectedArtistForOffer] = useState<User | null>(null);
  const [offerMessage, setOfferMessage] = useState("");
  const [offerAmount, setOfferAmount] = useState("");
  

  // VIP Client Job Application states
  const [selectedSalonForJobApp, setSelectedSalonForJobApp] = useState<{ salon: User; openingTitle?: string } | null>(null);
  const [jobAppPhone, setJobAppPhone] = useState(currentUser.phone || "");
  const [jobAppResume, setJobAppResume] = useState("");
  const [jobAppMessage, setJobAppMessage] = useState("");
  const [jobAppFile, setJobAppFile] = useState<{ name: string; file: File; size?: string } | null>(null);
  const [isSendingJobApp, setIsSendingJobApp] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  const handleFileSelect = (file?: File) => {
    if (!file) return;
    if (!["application/pdf", "image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      toast("فقط فایل PDF یا تصویر (JPG، PNG، WEBP) قابل ارسال است.");
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      toast("حجم فایل رزومه باید کمتر از ۸ مگابایت باشد.");
      return;
    }
    const sizeMb = (file.size / (1024 * 1024)).toFixed(2) + " MB";
    setJobAppFile({ name: file.name, file, size: sizeMb });
  };

  const handleSendJobApplication = async (e: React.FormEvent) => {
    e.preventDefault();
    if (currentUser.id === "guest") {
      toast("کاربر گرامی، برای ارسال درخواست استخدام ابتدا باید وارد حساب کاربری خود شوید یا ثبت‌نام کنید.");
      return;
    }
    if (!selectedSalonForJobApp || isSendingJobApp) return;

    setIsSendingJobApp(true);
    try {
      const resumeFileUrl = jobAppFile ? await uploadFile(jobAppFile.file, "resumes") : undefined;
      const newApp: Partial<JobApplication> = {
        applicantPhone: jobAppPhone,
        positionTitle: selectedSalonForJobApp.openingTitle || "متقاضی همکاری در سالن",
        resumeSummary: jobAppResume,
        resumeFileUrl,
        resumeFileName: jobAppFile?.name,
        resumeFileSize: jobAppFile?.size,
        salonId: selectedSalonForJobApp.salon.id,
        message: jobAppMessage,
      };
      await serverAction("/api/job-applications", newApp);
    } catch (err) {
      toast((err as Error).message || "ارسال درخواست همکاری ناموفق بود.");
      return;
    } finally {
      setIsSendingJobApp(false);
    }
    toast(`درخواست همکاری شما با موفقیت برای مدیریت ${selectedSalonForJobApp.salon.salonName || selectedSalonForJobApp.salon.name} ارسال شد.`);
    setSelectedSalonForJobApp(null);
    setJobAppMessage("");
    setJobAppResume("");
    setJobAppFile(null);
  };

  // Helper to calculate profile strength
  const calculateProfileStrength = (user: User): number => {
    let score = 20; // base score for name and role
    if (user.avatar && !user.avatar.includes("default")) score += 15;
    if (user.bio && user.bio.length > 10) score += 15;
    if (user.skills && user.skills.length > 0) score += 15;
    if (user.portfolio && user.portfolio.length >= 3) score += 15;
    if (user.certifications && user.certifications.length > 0) score += 10;
    score += 10; // verified phone: every account is created through phone OTP, and the number itself is private
    return Math.min(score, 100);
  };

  // Get active gamified badges based on ratings & experience & strength
  const getArtistBadges = (user: User) => {
    const badges: { label: string; color: string; desc: string }[] = [];
    const strength = calculateProfileStrength(user);
    
    if (user.rating && user.rating >= 4.9) {
      badges.push({ 
        label: "برترین امتیاز", 
        color: "bg-amber-50 text-amber-800 border-amber-200",
        desc: "میانگین رضایت بالای ۴.۹" 
      });
    }
    if (user.yearsOfExperience && user.yearsOfExperience >= 7) {
      badges.push({ 
        label: "تأییدشده", 
        color: "bg-primary-soft text-primary-hover border-primary/25", 
        desc: "بیش از ۷ سال سابقه ممیزی شده" 
      });
    } else if (strength >= 80) {
      badges.push({ 
        label: "استعداد نوظهور", 
        color: "bg-emerald-50 text-emerald-800 border-emerald-200",
        desc: "پروفایل فوق‌العاده با پتانسیل بالا" 
      });
    }
    return badges;
  };

  // Fetch all unique skills from seed data for filter list
  const allSkills = Array.from(
    new Set(
      (allUsers || [])
        .filter(u => u.role === "artist")
        .flatMap(u => u.skills || [])
        .map(s => s.name)
    )
  );

  // List of salons & managers who are Open for Hiring
  const openSalons = (allUsers || []).filter(u => u.role === "manager" && u.openForHiring);

  // Filter and Rank artists
  // "artists with higher profile strength + higher ratings rank higher in search results — this is the 'race for hiring.' Make ranking visible."
  const rankedArtists = (allUsers || [])
    .filter(u => u.role === "artist")
    .map(u => {
      const strength = calculateProfileStrength(u);
      const rating = u.rating || 4.0;
      // Formula for ranking score: strength * 0.6 + rating * 20 * 0.4
      const rankingScore = strength * 0.6 + rating * 20 * 0.4;
      return { ...u, strength, rankingScore };
    })
    // Apply filters
    .filter(u => {
      const matchSearch = u.name.includes(searchTerm) || u.title.includes(searchTerm) || u.bio.includes(searchTerm);
      const matchCity = selectedCity === "همه شهرهای ایران" || u.city === selectedCity;
      const matchSkill = !selectedSkill || (u.skills && u.skills.some(s => s.name === selectedSkill));
      const matchHiring = !onlyAvailableForHiring || u.openForHiring;
      return matchSearch && matchCity && matchSkill && matchHiring;
    })
    // Sort descending by rankingScore
    .sort((a, b) => b.rankingScore - a.rankingScore);

  const handleSendHiringOffer = (e: React.FormEvent) => {
    e.preventDefault();
    if (currentUser.id === "guest") {
      toast("کاربر گرامی، برای ارسال پیشنهاد همکاری ابتدا باید وارد حساب کاربری خود شوید یا ثبت‌نام کنید.");
      return;
    }
    if (!selectedArtistForOffer) return;

    const offer: HiringOffer = {
      id: "offer-" + Math.random().toString(36).substr(2, 9),
      managerId: currentUser.id,
      managerName: currentUser.name,
      salonName: currentUser.salonName || "سالن تحت مدیریت شما",
      artistId: selectedArtistForOffer.id,
      artistName: selectedArtistForOffer.name,
      message: offerMessage,
      offerAmount: offerAmount || undefined,
      status: "pending",
      createdAt: getCurrentJalaliDateString()
    };

    onAddHiringOffer(offer);
    setOfferMessage("");
    setOfferAmount("");
    setSelectedArtistForOffer(null);
    toast(`پیشنهاد همکاری شما با موفقیت برای ${selectedArtistForOffer.name} ارسال شد.`);
  };

  if (currentUser.role === "client") {
    return (
      <div className="space-y-6 text-right animate-fade-in pb-12" dir="rtl">
        {/* Header Hero */}
        <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-primary rounded-2xl sm:rounded-3xl p-4 sm:p-7 text-white shadow-lg border border-slate-700/80 space-y-2.5 sm:space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="inline-flex items-center gap-1.5 bg-amber-400/20 text-amber-300 px-3 py-1 rounded-full text-xs sm:text-xs font-bold border border-amber-400/30">
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>پورتال استخدام ویژه VIP</span>
            </div>
            <span className="text-xs sm:text-xs bg-white/10 px-2.5 py-1 rounded-lg text-slate-200 font-bold">
              کاریابی انحصاری
            </span>
          </div>
          <h2 className="text-base sm:text-2xl font-black leading-snug">
            فرصت‌های شغلی فعال و استخدام در سالن‌های برتر کشور
          </h2>
          <p className="text-xs sm:text-sm text-slate-200 leading-relaxed font-medium max-w-2xl">
            آگهی‌های استخدام سالن‌های معتبر را بررسی کرده، شرح موقعیت شغلی را ببینید و رزومه یا فایل نمونه‌کار خود را ارسال کنید.
          </p>
        </div>

        {/* Filter Bar */}
        <div className="bg-white border border-slate-200/80 rounded-xl sm:rounded-2xl p-2.5 sm:p-4 shadow-2xs flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <div className="relative flex-1 flex items-center bg-slate-50 border border-slate-200 rounded-lg sm:rounded-xl px-3 py-2">
            <Search className="w-3.5 h-3.5 text-slate-400 ml-2 shrink-0" />
            <input
              type="text"
              placeholder="جستجو در نام سالن یا عنوان شغلی..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full bg-transparent text-xs text-slate-700 outline-none placeholder-slate-400 font-medium"
            />
          </div>
          <div className="relative flex items-center bg-slate-50 border border-slate-200 rounded-lg sm:rounded-xl px-3 py-2">
            <MapPin className="w-3.5 h-3.5 text-slate-400 ml-2 shrink-0" />
            <select
              value={selectedCity}
              onChange={(e) => setSelectedCity(e.target.value)}
              className="w-full bg-transparent text-xs text-slate-700 outline-none cursor-pointer font-bold"
            >
              {CITIES.map((city, i) => (
                <option key={i} value={city}>{city}</option>
              ))}
            </select>
          </div>
        </div>

        {/* Salons List */}
        <div className="space-y-6">
          {openSalons
            .filter(salon => {
              const q = searchTerm.trim().toLowerCase();
              const matchSearch = !q || (salon.salonName || salon.name).toLowerCase().includes(q) || (salon.jobDescription && salon.jobDescription.toLowerCase().includes(q)) || (salon.jobOpenings && salon.jobOpenings.some(j => j.title.toLowerCase().includes(q) || j.description.toLowerCase().includes(q)));
              const matchCity = selectedCity === "همه شهرهای ایران" || salon.city === selectedCity;
              return matchSearch && matchCity;
            })
            .map(salon => (
              <div key={salon.id} className="bg-white border border-slate-200/80 rounded-3xl p-5 sm:p-7 shadow-sm hover:shadow-md transition-all space-y-6 overflow-hidden">
                {/* Salon Top Info */}
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-slate-100 pb-5">
                  <div className="flex items-center gap-4">
                    <img loading="lazy" decoding="async"
                      src={salon.avatar}
                      alt={salon.salonName || salon.name}
                      className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl object-cover border border-slate-200 shadow-sm shrink-0"
                    />
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-base sm:text-lg font-black text-slate-900">{salon.salonName || salon.name}</h3>
                        <span className="bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-bold px-2.5 py-0.5 rounded-full flex items-center gap-1">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 animate-pulse" />
                          فعال در جذب نیرو
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 font-medium flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>{salon.salonLocation || salon.city || "تهران"}</span>
                        <span className="mx-1">•</span>
                        <Star className="w-3.5 h-3.5 text-amber-400 fill-amber-400" />
                        <span className="font-bold text-slate-700">{toPersianDigits(salon.rating || 4.85)}</span>
                      </p>
                    </div>
                  </div>
                </div>

                {/* General Job Description */}
                <div className="bg-slate-50 border border-slate-200/60 rounded-2xl p-4 sm:p-5 space-y-2">
                  <h4 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <Briefcase className="w-4 h-4 text-primary" />
                    <span>شرح موقعیت و شرایط همکاری سالن (Job Description):</span>
                  </h4>
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed font-normal">
                    {salon.jobDescription || salon.salonDescription || "این سالن جهت تکمیل کادر تخصصی خود از آرتیست‌های حرفه‌ای و متعهد دعوت به همکاری می‌نماید."}
                  </p>
                </div>

                {/* Specific Job Openings */}
                {salon.jobOpenings && salon.jobOpenings.length > 0 ? (
                  <div className="space-y-3 pt-1">
                    <h5 className="text-xs font-bold text-slate-700">موقعیت‌های شغلی باز (Open Roles):</h5>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {salon.jobOpenings.map(job => (
                        <div key={job.id} className="bg-white border border-slate-200 rounded-2xl p-4.5 space-y-3 flex flex-col justify-between hover:border-primary/50 transition-all">
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <h6 className="text-sm font-bold text-slate-900">{job.title}</h6>
                              <span className="bg-primary/10 text-primary text-xs font-bold px-2 py-1 rounded-lg shrink-0">
                                {job.contractType}
                              </span>
                            </div>
                            <p className="text-xs text-slate-600 leading-relaxed font-normal">
                              {job.description}
                            </p>
                            {job.requirements && job.requirements.length > 0 && (
                              <div className="space-y-1 pt-1">
                                <span className="text-xs font-bold text-slate-500">شرایط احراز:</span>
                                <ul className="list-disc list-inside text-xs text-slate-600 space-y-0.5">
                                  {job.requirements.map((req, rIdx) => (
                                    <li key={rIdx}>{req}</li>
                                  ))}
                                </ul>
                              </div>
                            )}
                            {job.benefits && job.benefits.length > 0 && (
                              <div className="space-y-1 pt-1">
                                <span className="text-xs font-bold text-emerald-700">مزایا و شرایط کاری:</span>
                                <ul className="list-disc list-inside text-xs text-slate-600 space-y-0.5">
                                  {job.benefits.map((ben, bIdx) => (
                                    <li key={bIdx}>{ben}</li>
                                  ))}
                                </ul>
                              </div>
                            )}
                          </div>
                          <div className="pt-3 border-t border-slate-100">
                            <button
                              onClick={() => setSelectedSalonForJobApp({ salon, openingTitle: job.title })}
                              className="w-full bg-primary hover:bg-primary-hover text-white text-xs font-bold py-2.5 rounded-xl transition-all cursor-pointer shadow-xs flex items-center justify-center gap-1.5"
                            >
                              <Send className="w-3.5 h-3.5" />
                              ارسال درخواست استخدام برای این موقعیت
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="pt-2 flex justify-end">
                    <button
                      onClick={() => setSelectedSalonForJobApp({ salon, openingTitle: "متقاضی همکاری عمومی" })}
                      className="bg-primary hover:bg-primary-hover text-white text-xs font-bold px-6 py-3 rounded-xl transition-all cursor-pointer shadow-sm flex items-center gap-2"
                    >
                      <Send className="w-4 h-4" />
                      ارسال رزومه و درخواست استخدام به سالن
                    </button>
                  </div>
                )}
              </div>
            ))}
        </div>

        {/* Modal for Job Application */}
        {selectedSalonForJobApp && (
          <DialogShell onClose={() => setSelectedSalonForJobApp(null)} label="درخواست همکاری" className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white rounded-3xl max-w-lg w-full p-6 sm:p-7 space-y-5 border border-slate-100 shadow-2xl text-right animate-fade-in">
              <div className="flex items-center gap-3 border-b border-slate-100 pb-3">
                <img loading="lazy" decoding="async"
                  src={selectedSalonForJobApp.salon.avatar}
                  alt="Logo"
                  className="w-12 h-12 rounded-2xl object-cover border border-slate-200"
                />
                <div>
                  <h3 className="text-sm font-black text-slate-900">ارسال رزومه و درخواست استخدام</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    سالن: <strong className="text-primary">{selectedSalonForJobApp.salon.salonName || selectedSalonForJobApp.salon.name}</strong> • موقعیت: {selectedSalonForJobApp.openingTitle}
                  </p>
                </div>
              </div>

              <form onSubmit={handleSendJobApplication} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">شماره تماس شما:</label>
                  <input
                    type="text"
                    required
                    value={jobAppPhone}
                    onChange={(e) => setJobAppPhone(e.target.value)}
                    placeholder="۰۹۱۲۰۰۰۰۰۰۰"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs text-slate-800 outline-none font-sans"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">خلاصه رزومه، تخصص یا سوابق کاری شما:</label>
                  <input
                    type="text"
                    required
                    value={jobAppResume}
                    onChange={(e) => setJobAppResume(e.target.value)}
                    placeholder="مثال: ۳ سال سابقه در لاین رنگ مو، دارای مدرک بین‌المللی و مشتری ثابت..."
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs text-slate-800 outline-none"
                  />
                </div>

                {/* File Upload Section */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">بارگذاری فایل رزومه یا پورتفولیو (PDF، Word یا تصاویر):</label>
                  <div
                    onDragOver={(e) => { e.preventDefault(); setIsDraggingFile(true); }}
                    onDragLeave={(e) => { e.preventDefault(); setIsDraggingFile(false); }}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDraggingFile(false);
                      const droppedFile = e.dataTransfer.files?.[0];
                      if (droppedFile) handleFileSelect(droppedFile);
                    }}
                    className={`border-2 border-dashed rounded-2xl p-4 text-center transition-all cursor-pointer ${
                      isDraggingFile ? "border-primary bg-primary/5 scale-[1.01]" : jobAppFile ? "border-emerald-500 bg-emerald-50/50" : "border-slate-200 hover:border-slate-300 bg-slate-50/70"
                    }`}
                  >
                    <input
                      type="file"
                      id="resume-upload-input"
                      accept=".pdf,.jpg,.jpeg,.png,.webp"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) handleFileSelect(file);
                      }}
                    />
                    {jobAppFile ? (
                      <div className="flex items-center justify-between gap-3 bg-white border border-emerald-200 rounded-xl p-3 shadow-2xs">
                        <div className="flex items-center gap-2.5 text-right min-w-0">
                          <div className="w-9 h-9 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0 font-bold text-xs">
                            <FileText className="w-5 h-5" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-slate-800 truncate">{jobAppFile.name}</p>
                            <p className="text-xs text-emerald-600 font-medium">فایل ضمیمه شد • {toPersianDigits(jobAppFile.size || "1.2 MB")}</p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setJobAppFile(null)}
                          className="text-slate-400 hover:text-red-500 p-1.5 text-xs transition-colors shrink-0 font-bold"
                        >
                          حذف
                        </button>
                      </div>
                    ) : (
                      <label htmlFor="resume-upload-input" className="cursor-pointer block space-y-2 py-1">
                        <div className="w-10 h-10 mx-auto rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                          <Upload className="w-5 h-5" />
                        </div>
                        <div className="text-xs font-bold text-slate-700">
                          برای بارگذاری فایل رزومه <span className="text-primary underline">کلیک کنید</span> یا فایل را بکشید و اینجا رها کنید
                        </div>
                        <p className="text-xs text-slate-400 font-normal">
                          پشتیبانی از فرمت‌های PDF، DOCX، تصاویر و فایل‌های زیپ (حداکثر ۲۵ مگابایت)
                        </p>
                      </label>
                    )}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">پیام شما به مدیریت سالن:</label>
                  <textarea
                    required
                    rows={4}
                    value={jobAppMessage}
                    onChange={(e) => setJobAppMessage(e.target.value)}
                    placeholder="توضیحات تکمیلی یا شرایط کاری مورد نظرتان را بنویسید..."
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs text-slate-800 outline-none resize-none"
                  />
                </div>

                <div className="flex gap-3 pt-2">
                  <button
                    type="submit"
                    disabled={isSendingJobApp}
                    className="flex-1 bg-primary hover:bg-primary-hover disabled:opacity-60 text-white text-xs font-bold py-3 rounded-xl transition-all cursor-pointer shadow-md"
                  >
                    {isSendingJobApp ? "در حال ارسال..." : "ارسال رسمی درخواست استخدام"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedSalonForJobApp(null)}
                    className="px-6 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold py-3 rounded-xl transition-all cursor-pointer"
                  >
                    انصراف
                  </button>
                </div>
              </form>
            </div>
          </DialogShell>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6 text-right" dir="rtl">
      
      {/* Segment Tab Controls */}
      {currentUser.role === "manager" && (
        <div className="flex border border-slate-200 bg-slate-50/50 p-1.5 rounded-2xl gap-1.5 w-fit">
          <button
            onClick={() => setActiveTab("list")}
            className={`text-center px-5 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              activeTab === "list"
                ? "bg-primary text-white shadow-xs font-bold"
                : "text-slate-500 hover:text-slate-800 hover:bg-white"
            }`}
          >
            لیست و دایرکتوری هنرمندان
          </button>
          <button
            onClick={() => setActiveTab("compare")}
            className={`text-center px-5 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
              activeTab === "compare"
                ? "bg-primary text-white shadow-xs font-bold"
                : "text-slate-500 hover:text-slate-800 hover:bg-white"
            }`}
          >
            <Scale className="w-4 h-4" />
            مقایسه آرتیست‌ها
          </button>
        </div>
      )}

      {activeTab === "compare" ? (
        <ArtistComparisonView
          currentUser={currentUser}
          artists={(allUsers || []).filter((u) => u.role === "artist")}
          calculateProfileStrength={calculateProfileStrength}
          onSendHiringOffer={setSelectedArtistForOffer}
          initialArtistAId={compareArtistAId}
          initialArtistBId={compareArtistBId}
        />
      ) : (
        <>
          {/* Search Header */}
          <div className="bg-white border border-slate-100 rounded-xl sm:rounded-2xl p-3 sm:p-5 shadow-2xs space-y-3 sm:space-y-4">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-primary shrink-0" />
          <div>
            <h2 className="text-sm sm:text-base font-bold text-slate-950">بازار کار و مأموریت استخدامی کشور</h2>
            <p className="text-xs sm:text-xs text-slate-500">پروفایل‌های ممیزی شده پرسنل را مرور کنید، قدرت رزومه‌ها را ببینید و استخدام هوشمند را آغاز کنید.</p>
          </div>
        </div>

        {/* Filters Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3.5 pt-1">
          {/* Text Search */}
          <div className="relative flex items-center bg-slate-50 border border-slate-200/80 rounded-lg sm:rounded-xl px-2.5 py-2">
            <Search className="w-3.5 h-3.5 text-slate-400 ml-2 shrink-0" />
            <input
              type="text"
              placeholder="جستجو بر اساس نام یا تخصص..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full bg-transparent text-xs text-slate-700 outline-none placeholder-slate-400 font-medium"
            />
          </div>

          {/* City Selector */}
          <div className="relative flex items-center bg-slate-50 border border-slate-200/80 rounded-lg sm:rounded-xl px-2.5 py-2">
            <MapPin className="w-3.5 h-3.5 text-slate-400 ml-2 shrink-0" />
            <select
              value={selectedCity}
              onChange={(e) => setSelectedCity(e.target.value)}
              className="w-full bg-transparent text-xs text-slate-700 outline-none cursor-pointer font-bold"
            >
              {CITIES.map((city, i) => (
                <option key={i} value={city}>{city}</option>
              ))}
            </select>
          </div>

          {/* Skill Selector */}
          <div className="relative flex items-center bg-slate-50 border border-slate-200/80 rounded-lg sm:rounded-xl px-2.5 py-2">
            <Briefcase className="w-3.5 h-3.5 text-slate-400 ml-2 shrink-0" />
            <select
              value={selectedSkill}
              onChange={(e) => setSelectedSkill(e.target.value)}
              className="w-full bg-transparent text-xs text-slate-700 outline-none cursor-pointer font-bold"
            >
              <option value="">همه تخصص‌ها</option>
              {allSkills.map((skill, i) => (
                <option key={i} value={skill as string}>{skill as string}</option>
              ))}
            </select>
          </div>

          {/* Checkbox for Available for Hiring */}
          <label className="flex items-center gap-2 bg-slate-50 border border-slate-200/80 rounded-lg sm:rounded-xl px-2.5 py-2 cursor-pointer hover:bg-slate-100/50 transition-all">
            <input
              type="checkbox"
              checked={onlyAvailableForHiring}
              onChange={(e) => setOnlyAvailableForHiring(e.target.checked)}
              className="w-3.5 h-3.5 rounded accent-primary"
            />
            <span className="text-xs sm:text-xs text-slate-600 font-bold">فقط افراد آماده به کار (Open for Hiring)</span>
          </label>
        </div>
      </div>

      {/* Salons Open for Hiring Quick Banner */}
      {openSalons.length > 0 && (
        <div className="bg-[#FAF8F4] border border-primary/20 rounded-xl sm:rounded-2xl p-3 sm:p-4.5">
          <h3 className="text-xs sm:text-xs font-bold text-primary flex items-center gap-1.5 mb-2.5">
            <Award className="w-3.5 h-3.5" />
            سالن‌های فعال در جذب نیرو (در حال استخدام):
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 sm:gap-3">
            {openSalons.map((salon) => (
              <div key={salon.id} className="bg-white border border-slate-100 rounded-lg sm:rounded-xl p-2.5 sm:p-3.5 shadow-2xs flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-bold text-slate-900">{salon.salonName || salon.name}</h4>
                  <p className="text-caption sm:text-xs text-slate-400 mt-0.5 flex items-center gap-0.5">
                    <MapPin className="w-2.5 h-2.5 shrink-0" /> {salon.city}
                  </p>
                </div>
                {currentUser.role === "artist" && (
                  <span className="bg-emerald-50 text-emerald-700 border border-emerald-100 text-caption font-bold px-2 py-0.5 rounded-full whitespace-nowrap">
                    جذب نیرو فعال
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Directory Title */}
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-bold text-slate-950 flex items-center gap-1.5">
          <span>لیست هنرمندان بر اساس امتیاز و قدرت رزومه</span>
          <span className="bg-primary/10 text-primary text-xs px-2.5 py-0.5 rounded-full font-bold">
            {toPersianDigits(rankedArtists.length)} مورد
          </span>
        </h3>
        <p className="text-xs text-slate-400 font-bold">نمایش بر اساس رتبه رقابت استخدام</p>
      </div>

      {/* Artists Directory Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {rankedArtists.length > 0 ? (
          rankedArtists.map((artist, index) => {
            const badges = getArtistBadges(artist);
            const strengthColor = artist.strength >= 80 ? "bg-emerald-500" : artist.strength >= 50 ? "bg-amber-500" : "bg-slate-400";

            return (
              <div 
                key={artist.id} 
                className="bg-white border border-slate-100 rounded-2xl p-5 shadow-sm hover:shadow-md transition-all duration-300 flex flex-col justify-between relative group overflow-hidden"
              >
                {/* Ranking Ribbon Badge */}
                <div className="absolute top-0 left-0 bg-slate-900 text-white text-xs font-bold px-3 py-1 rounded-br-xl flex items-center gap-1 z-10">
                  <Sparkles className="w-3 h-3 text-amber-400" />
                  رتبه {toPersianDigits(index + 1)}
                </div>

                <div className="space-y-4">
                  {/* Top Header */}
                  <div className="flex gap-3.5 pt-3">
                    <img loading="lazy" decoding="async"
                      src={artist.avatar}
                      alt={artist.name}
                      className="w-16 h-16 rounded-xl object-cover border border-slate-200 shadow-2xs shrink-0"
                    />
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h4 className="text-sm font-bold text-slate-900 group-hover:text-primary transition-all">{artist.name}</h4>
                        {artist.openForHiring ? (
                          <span className="bg-emerald-50 text-emerald-700 border border-emerald-100 text-caption font-bold px-2 py-0.5 rounded-full">
                            آماده به کار
                          </span>
                        ) : (
                          <span className="bg-slate-50 text-slate-500 border border-slate-100 text-caption font-bold px-2 py-0.5 rounded-full">
                            مشغول به کار
                          </span>
                        )}
                      </div>
                      
                      <p className="text-xs text-slate-600 font-medium leading-tight">{artist.title}</p>
                      
                      <div className="flex items-center gap-3 text-xs text-slate-400 font-bold">
                        <span className="flex items-center gap-0.5">
                          <MapPin className="w-3 h-3 shrink-0" /> {artist.city}
                        </span>
                        <span className="flex items-center gap-0.5 text-amber-600">
                          <Star className="w-3 h-3 fill-amber-400 stroke-amber-400 shrink-0" /> {toPersianDigits(artist.rating || 4.5)}
                        </span>
                        <span>
                          {toPersianDigits(artist.yearsOfExperience || 1)} سال سابقه
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Profile Strength Meter */}
                  <div className="bg-slate-50 rounded-xl p-3 space-y-1.5 border border-slate-100">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-500 font-bold">قدرت و اعتبار رزومه:</span>
                      <span className="text-slate-800 font-extrabold">{toPersianDigits(artist.strength)}٪</span>
                    </div>
                    <div className="w-full bg-slate-200 h-2 rounded-full overflow-hidden">
                      <div 
                        className={`h-full ${strengthColor} transition-all duration-500`}
                        style={{ width: `${artist.strength}%` }}
                      />
                    </div>
                  </div>

                  {/* Badges Chips */}
                  {badges.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {badges.map((badge, bIdx) => (
                        <span 
                          key={bIdx} 
                          title={badge.desc}
                          className={`text-caption font-bold px-2 py-0.5 rounded-md border ${badge.color}`}
                        >
                          {badge.label}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Specialties Chips */}
                  {artist.skills && artist.skills.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {artist.skills.map((skill, sIdx) => (
                        <span key={sIdx} className="bg-slate-50 border border-slate-200 text-slate-600 text-caption px-2 py-0.5 rounded">
                          {skill.name}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Portfolio Gallery preview (first 3 items) */}
                  {artist.portfolio && artist.portfolio.length > 0 && (
                    <div className="grid grid-cols-3 gap-1.5 pt-1">
                      {artist.portfolio.slice(0, 3).map((item) => (
                        <div key={item.id} className="aspect-square rounded-lg overflow-hidden border border-slate-100" title={item.title}>
                          <img loading="lazy" decoding="async" src={item.imageUrl} alt={item.title} className="w-full h-full object-cover group-hover:scale-105 transition-all duration-300" />
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Bottom Action Bar */}
                <div className="border-t border-slate-100 pt-3.5 mt-4 flex items-center justify-between gap-2">
                  <span className="text-caption text-slate-400 font-bold">
                    {artist.acceptingRequests ? "⚡ پذیرش درخواست فعال" : "🔒 عدم پذیرش موقت"}
                  </span>

                  <div className="flex items-center gap-1.5">
                    {/* Send Manager Hiring Offer & Compare */}
                    {currentUser.role === "manager" && (
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => {
                            setCompareArtistAId(artist.id);
                            const otherArtist = allUsers.find(u => u.role === "artist" && u.id !== artist.id);
                            if (otherArtist) {
                              setCompareArtistBId(otherArtist.id);
                            }
                            setActiveTab("compare");
                          }}
                          className="bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-bold px-3 py-1.5 rounded-lg border border-slate-200 transition-all cursor-pointer flex items-center gap-1"
                        >
                          <Scale className="w-3.5 h-3.5 text-primary" />
                          مقایسه آرتیست
                        </button>
                        
                        <button
                          onClick={() => setSelectedArtistForOffer(artist)}
                          className="bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold px-3.5 py-1.5 rounded-lg transition-all cursor-pointer"
                        >
                          ارسال پیشنهاد همکاری
                        </button>
                      </div>
                    )}
                  </div>
                </div>

              </div>
            );
          })
        ) : (
          <div className="col-span-2 text-center p-8 bg-white border border-slate-100 rounded-2xl">
            <p className="text-xs text-slate-400 font-bold">هیچ هنرمندی یافت نشد که مطابق با معیارهای فیلتر شما باشد.</p>
          </div>
        )}
      </div>
    </>
  )}

      {/* --- MODAL 1: SEND HIRING OFFER (Manager -> Artist) --- */}
      {selectedArtistForOffer && (
        <DialogShell onClose={() => setSelectedArtistForOffer(null)} label="ارسال پیشنهاد همکاری" className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 border border-slate-100 shadow-xl text-right">
            <h3 className="text-sm font-bold text-slate-900">ارسال پیشنهاد استخدام و جذب نیرو</h3>
            <p className="text-xs text-slate-500">
              شما در حال ارسال آگهی اختصاصی همکاری برای <strong>{selectedArtistForOffer.name}</strong> هستید. این پیشنهاد مستقیماً در کارتابل ایشان نمایش داده خواهد شد.
            </p>

            <form onSubmit={handleSendHiringOffer} className="space-y-3">
              <div>
                <label className="block text-xs text-slate-400 font-bold mb-1">نام سالن شما:</label>
                <input
                  type="text"
                  readOnly
                  value={currentUser.salonName || "خانه زیبایی لجند"}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2 text-xs text-slate-700 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-400 font-bold mb-1">حقوق پیشنهادی یا پورسانت تخمینی (اختیاری):</label>
                <input
                  type="text"
                  placeholder="مثال: ۱۵,۰۰۰,۰۰۰ تومان ثابت + ۳۰ درصد پورسانت"
                  value={offerAmount}
                  onChange={(e) => setOfferAmount(e.target.value)}
                  className="w-full bg-white border border-slate-200 rounded-lg p-2 text-xs text-slate-700 outline-none focus:border-primary/40"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-400 font-bold mb-1">پیام همکاری و توصیفات مسئولیت‌ها:</label>
                <textarea
                  required
                  placeholder="مثال: سلام، آلبوم کارهای ناخن شما رو دیدم و فوق‌العاده پسندیدم. برای راه‌اندازی لاین ژل جدید سالن خودمون تمایل داریم به طور تمام وقت با شما همکاری کنیم..."
                  value={offerMessage}
                  onChange={(e) => setOfferMessage(e.target.value)}
                  rows={4}
                  className="w-full bg-white border border-slate-200 rounded-lg p-2 text-xs text-slate-700 outline-none focus:border-primary/40 resize-none"
                />
              </div>

              <div className="flex gap-2.5 pt-2">
                <button
                  type="submit"
                  className="flex-1 bg-primary hover:bg-primary-hover text-white text-xs font-bold py-2 rounded-xl transition-all cursor-pointer"
                >
                  ارسال آگهی و پیشنهاد
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedArtistForOffer(null)}
                  className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-bold py-2 rounded-xl transition-all cursor-pointer"
                >
                  انصراف
                </button>
              </div>
            </form>
          </div>
        </DialogShell>
      )}

    </div>
  );
}
