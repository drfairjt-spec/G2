import React, { useState, useMemo, useRef } from "react";
import { motion, useReducedMotion } from "motion/react";
import { User } from "../types";
import { Search, MapPin, Star, ChevronLeft, LayoutGrid, Scissors, Brush, Hand, Droplets, Eye, PenTool, Zap, User as UserIcon, Footprints } from "lucide-react";
import { BOOKABLE_SERVICES, SERVICE_CATALOG, artistInCategory, type CatalogCategory } from "../serviceCatalog";
import { toPersianDigits } from "../utils/shamsi";
import { EmptyState } from "./ui/primitives";
import { Hero3D } from "./Hero3D";

interface SalonDiscoveryViewProps {
  currentUser: User;
  allUsers: User[];
  onSelectSalon: (salonManager: User, highlightedArtistId?: string, highlightedServiceCategory?: string) => void;
}

// v3: the categories are the service catalogue's main categories (src/serviceCatalog.ts).
const ICONS: Record<CatalogCategory["icon"], React.ComponentType<{ className?: string }>> = {
  Scissors, Droplets, Hand, Eye, Brush, PenTool, Zap, User: UserIcon, Footprints,
};
const TINTS: Record<string, string> = {
  "c-hair": "from-pink-400 to-primary",
  "c-skin": "from-emerald-400 to-emerald-700",
  "c-nails": "from-rose-300 to-rose-600",
  "c-brow-lash": "from-sky-400 to-indigo-600",
  "c-makeup": "from-fuchsia-400 to-purple-700",
  "c-pmu": "from-amber-300 to-amber-700",
  "c-laser": "from-violet-400 to-violet-700",
  "c-men": "from-slate-500 to-slate-800",
  "c-care": "from-teal-400 to-teal-700",
};
const ALL = "all";
const CATEGORIES: { id: string; label: string; icon: React.ComponentType<{ className?: string }>; tint: string; category?: CatalogCategory }[] = [
  { id: ALL, label: "همه خدمات", icon: LayoutGrid, tint: "from-slate-700 to-slate-900" },
  ...SERVICE_CATALOG.map(c => ({ id: c.id, label: c.label, icon: ICONS[c.icon], tint: TINTS[c.id] || "from-pink-400 to-primary", category: c })),
];

export const SalonDiscoveryView: React.FC<SalonDiscoveryViewProps> = ({
  currentUser,
  allUsers,
  onSelectSalon
}) => {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState(ALL);
  const [city, setCity] = useState("");
  const [sort, setSort] = useState<"rating" | "team" | "name">("rating");
  const resultsRef = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();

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
      const category = SERVICE_CATALOG.find(c => c.id === selectedCategory);
      if (category) {
        const matchesCategory = salonArtists.some(artist => artistInCategory(artist, category));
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
      const matchingService = BOOKABLE_SERVICES.find(s =>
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
      <Hero3D
        salons={[...salons].sort((a, b) => (b.rating || 0) - (a.rating || 0))}
        artistCount={artists.length}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onSubmitSearch={() => resultsRef.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" })}
        onSelectSalon={(s) => onSelectSalon(s)}
      />

      {/* Filters */}
      <section className="space-y-3" aria-label="فیلترها">
        <h2 className="text-lg font-black text-slate-900 pt-2">دسته‌بندی‌ها</h2>
        <div role="group" aria-label="دسته خدمات" className="flex items-start gap-3 overflow-x-auto no-scrollbar -mx-4 px-4 pb-1 sm:mx-0 sm:px-0">
          {CATEGORIES.map(({ id, label, icon: Icon, tint }) => {
            const active = selectedCategory === id;
            return (
              <motion.button
                key={id}
                type="button"
                aria-pressed={active}
                onClick={() => setSelectedCategory(id)}
                whileTap={reduce ? undefined : { scale: 0.94 }}
                className="shrink-0 w-20 flex flex-col items-center gap-2 cursor-pointer"
              >
                <span className={`relative w-16 h-16 rounded-[1.4rem] bg-linear-to-br ${tint} text-white flex items-center justify-center shadow-[0_10px_24px_rgba(190,24,93,.18)] transition-transform ${active ? "ring-4 ring-primary/25 scale-105" : ""}`}>
                  <Icon className="w-6 h-6" />
                </span>
                <span className={`text-caption text-center leading-tight ${active ? "font-black text-primary" : "font-semibold text-slate-700"}`}>{label}</span>
              </motion.button>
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

      <div ref={resultsRef} className="scroll-mt-24 flex items-baseline justify-between pt-1">
        <h2 className="text-lg font-black text-slate-900">سالن‌های برتر</h2>
      </div>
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
              <motion.li
                key={salon.id}
                initial={reduce ? false : { opacity: 0, y: 16 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: "-40px" }}
                transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1], delay: reduce ? 0 : Math.min(index, 3) * 0.05 }}
              >
                <motion.button
                  type="button"
                  onClick={() => onSelectSalon(salon)}
                  whileHover={reduce ? undefined : { y: -4 }}
                  className="group w-full text-right bg-white rounded-3xl border border-slate-200/70 shadow-md hover:shadow-[0_20px_40px_rgba(15,23,42,.12)] transition-shadow overflow-hidden cursor-pointer"
                >
                  <div className="relative h-44 sm:h-48 bg-slate-100 overflow-hidden">
                    {/* The first covers are above the fold (LCP): load them eagerly. */}
                    <img
                      loading={index < 2 ? "eager" : "lazy"}
                      fetchPriority={index < 2 ? "high" : "auto"}
                      decoding="async"
                      src={salon.coverImage}
                      alt=""
                      className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
                    />
                    {salon.rating ? (
                      <span className="absolute top-3 left-3 flex items-center gap-1 rounded-full bg-slate-900/55 backdrop-blur-sm text-white text-caption font-bold px-2.5 py-1">
                        <Star className="w-3 h-3 fill-gold stroke-gold" aria-hidden />{toPersianDigits(salon.rating)}
                      </span>
                    ) : null}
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
                          <span key={cat} className="bg-primary-soft text-primary-hover text-xs font-bold px-2.5 py-1 rounded-full">{cat}</span>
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
                </motion.button>
              </motion.li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
