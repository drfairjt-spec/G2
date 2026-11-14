import React, { useState, useMemo } from "react";
import { User, Service } from "../types";
import { Search, MapPin, Star, Sparkles, Clock, ChevronLeft, Filter, Users, Briefcase, Award } from "lucide-react";
import { seedServices } from "../data";
import { toPersianDigits } from "../utils/shamsi";
import { EmptyState } from "./ui/primitives";

interface SalonDiscoveryViewProps {
  currentUser: User;
  allUsers: User[];
  onSelectSalon: (salonManager: User, highlightedArtistId?: string, highlightedServiceCategory?: string) => void;
}

const CATEGORIES = [
  "همه خدمات",
  "رنگ و لایت مو",
  "استایل و کوتاهی",
  "میکاپ و گریم",
  "خدمات ناخن",
  "پوست و فیشیال",
  "مژه و ابرو"
];

export const SalonDiscoveryView: React.FC<SalonDiscoveryViewProps> = ({
  currentUser,
  allUsers,
  onSelectSalon
}) => {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("همه خدمات");
  const [city, setCity] = useState("");
  const [sort, setSort] = useState<"rating" | "team" | "name">("rating");

  // Get all salon managers
  const salons = useMemo(() => {
    return allUsers.filter(u => u.role === "manager");
  }, [allUsers]);

  // Get all artists
  const artists = useMemo(() => {
    return allUsers.filter(u => u.role === "artist");
  }, [allUsers]);

  // Filter salons matching search and category
  const filteredSalons = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return salons.filter(salon => {
      // Find artists belonging to this salon
      const salonArtists = artists.filter(a => a.managerId === salon.id);

      // Check category filter
      if (selectedCategory !== "همه خدمات") {
        const matchesCategory = salonArtists.some(artist =>
          artist.skills?.some(s => s.category.includes(selectedCategory) || s.name.includes(selectedCategory)) ||
          artist.title?.includes(selectedCategory)
        );
        if (!matchesCategory) return false;
      }

      // If search query is empty, return true
      if (!q) return true;

      // 1. Check salon name / city / description
      const matchesSalon =
        (salon.salonName && salon.salonName.toLowerCase().includes(q)) ||
        salon.name.toLowerCase().includes(q) ||
        (salon.city && salon.city.toLowerCase().includes(q)) ||
        (salon.salonLocation && salon.salonLocation.toLowerCase().includes(q)) ||
        (salon.salonDescription && salon.salonDescription.toLowerCase().includes(q));

      if (matchesSalon) return true;

      // 2. Check artist names or specialties inside this salon
      const matchingArtist = salonArtists.find(a =>
        a.name.toLowerCase().includes(q) ||
        (a.title && a.title.toLowerCase().includes(q)) ||
        a.skills?.some(s => s.name.toLowerCase().includes(q) || s.category.toLowerCase().includes(q))
      );

      if (matchingArtist) return true;

      // 3. Check services matching this query
      const matchingService = seedServices.find(s =>
        s.name.toLowerCase().includes(q)
      );

      if (matchingService) {
        // Check if any artist in this salon provides a skill matching this service
        return salonArtists.some(a =>
          a.skills?.some(sk => sk.name.includes(matchingService.name) || matchingService.name.includes(sk.name))
        );
      }

      return false;
    });
  }, [salons, artists, searchQuery, selectedCategory]);

  const cities = useMemo(
    () => Array.from(new Set(salons.map(s => s.city).filter(Boolean) as string[])).sort((a, b) => a.localeCompare(b, "fa")),
    [salons]
  );
  const shownSalons = useMemo(() => {
    const list = city ? filteredSalons.filter(s => s.city === city) : filteredSalons;
    const team = (s: User) => artists.filter(a => a.managerId === s.id).length;
    return [...list].sort((a, b) =>
      sort === "rating" ? (b.rating || 0) - (a.rating || 0)
        : sort === "team" ? team(b) - team(a)
          : (a.salonName || a.name).localeCompare(b.salonName || b.name, "fa")
    );
  }, [filteredSalons, city, sort, artists]);
  const resetFilters = () => { setSearchQuery(""); setSelectedCategory("همه خدمات"); setCity(""); };

  return (
    <div className="w-full space-y-5">
      {/* Compact hero: one line of value, then search */}
      <section className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-6 space-y-3">
        <div className="space-y-1">
          <h1 className="text-lg sm:text-xl font-bold text-slate-900">سالن و آرتیست زیبایی پیدا کنید و آنلاین نوبت بگیرید</h1>
          <p className="text-sm text-slate-500">نمونه‌کار ببینید، خدمت را انتخاب کنید و زمان آزاد را رزرو کنید.</p>
        </div>
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden />
          <input
            type="search"
            aria-label="جستجوی سالن، آرتیست یا خدمت"
            placeholder="نام سالن، آرتیست یا خدمت (مثلاً بالیاژ)"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full h-12 rounded-xl border border-slate-300 bg-white pr-10 pl-3 text-sm text-slate-800 placeholder:text-slate-400 focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none"
          />
        </div>
      </section>

      {/* Filters */}
      <section className="space-y-3" aria-label="فیلترها">
        <div role="group" aria-label="دسته خدمات" className="flex items-center gap-2 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0">
          {CATEGORIES.map((cat) => {
            const active = selectedCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                aria-pressed={active}
                onClick={() => setSelectedCategory(cat)}
                className={`shrink-0 h-10 px-4 rounded-full text-sm whitespace-nowrap cursor-pointer border transition-colors ${
                  active ? "bg-primary text-white border-primary font-bold" : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="شهر"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="h-10 rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-700 cursor-pointer"
          >
            <option value="">همه شهرها</option>
            {cities.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
          <select
            aria-label="مرتب‌سازی"
            value={sort}
            onChange={(e) => setSort(e.target.value as typeof sort)}
            className="h-10 rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-700 cursor-pointer"
          >
            <option value="rating">بیشترین امتیاز</option>
            <option value="team">بزرگ‌ترین تیم</option>
            <option value="name">نام سالن</option>
          </select>
          <span className="text-sm text-slate-500 mr-auto" aria-live="polite">{toPersianDigits(shownSalons.length)} سالن</span>
        </div>
      </section>

      {shownSalons.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl">
          <EmptyState
            icon={Search}
            title="سالنی با این مشخصات پیدا نشد"
            hint="عبارت دیگری را جستجو کنید یا فیلترها را بردارید."
            action={<button type="button" onClick={resetFilters} className="h-10 px-4 rounded-xl bg-primary text-white text-sm font-bold cursor-pointer">نمایش همه سالن‌ها</button>}
          />
        </div>
      ) : (
        <ul className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
          {shownSalons.map((salon, index) => {
            const salonArtists = artists.filter(a => a.managerId === salon.id);
            const reviewsCount = salon.reviews?.length || 0;
            const categories = Array.from(new Set(salonArtists.flatMap(a => a.skills?.map(s => s.category) || []))).slice(0, 3);
            const name = salon.salonName || salon.name;
            return (
              <li key={salon.id}>
                <button
                  type="button"
                  onClick={() => onSelectSalon(salon)}
                  className="group w-full text-right bg-white rounded-2xl border border-slate-200 hover:border-primary/40 hover:shadow-md transition-all overflow-hidden cursor-pointer"
                >
                  <div className="relative h-36 sm:h-40 bg-slate-100">
                    {/* The first covers are above the fold (LCP): load them eagerly. */}
                    <img
                      loading={index < 2 ? "eager" : "lazy"}
                      fetchPriority={index < 2 ? "high" : "auto"}
                      decoding="async"
                      src={salon.coverImage}
                      alt=""
                      className="w-full h-full object-cover"
                    />
                    {salon.openForHiring && (currentUser.role === "artist" || currentUser.role === "manager") && (
                      <span className="absolute top-3 right-3 bg-emerald-600 text-white text-caption font-bold px-2.5 py-1 rounded-full">در حال جذب نیرو</span>
                    )}
                  </div>
                  <div className="p-4 space-y-3">
                    <div className="flex items-start gap-3">
                      <img loading="lazy" decoding="async" src={salon.avatar} alt="" className="relative w-12 h-12 -mt-10 rounded-xl border-2 border-white shadow object-cover bg-white shrink-0" />
                      <div className="min-w-0 flex-1">
                        <h3 className="text-base font-bold text-slate-900 truncate">{name}</h3>
                        <p className="text-sm text-slate-500 flex items-center gap-1 truncate">
                          <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden />
                          <span className="truncate">{salon.salonLocation || salon.city || "—"}</span>
                        </p>
                      </div>
                      {salon.rating ? (
                        <span className="shrink-0 flex items-center gap-1 text-sm font-bold text-slate-800" aria-label={`امتیاز ${toPersianDigits(salon.rating)}`}>
                          <Star className="w-4 h-4 text-amber-400 fill-amber-400" aria-hidden />
                          {toPersianDigits(salon.rating)}
                          {reviewsCount > 0 && <span className="text-caption text-slate-500 font-normal">({toPersianDigits(reviewsCount)})</span>}
                        </span>
                      ) : null}
                    </div>
                    {categories.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {categories.map(cat => (
                          <span key={cat} className="bg-slate-100 text-slate-700 text-xs px-2 py-1 rounded-lg">{cat}</span>
                        ))}
                      </div>
                    )}
                    <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                      <span className="flex items-center gap-2 text-sm text-slate-600">
                        {salonArtists.length > 0 ? (
                          <>
                            <span className="flex -space-x-2 space-x-reverse">
                              {salonArtists.slice(0, 3).map(a => (
                                <img loading="lazy" decoding="async" key={a.id} src={a.avatar} alt="" className="w-7 h-7 rounded-full ring-2 ring-white object-cover" />
                              ))}
                            </span>
                            {toPersianDigits(salonArtists.length)} آرتیست
                          </>
                        ) : "تیم در حال تکمیل"}
                      </span>
                      <span className="flex items-center gap-1 text-sm font-bold text-primary">
                        مشاهده و رزرو
                        <ChevronLeft className="w-4 h-4 transition-transform group-hover:-translate-x-0.5" aria-hidden />
                      </span>
                    </div>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
