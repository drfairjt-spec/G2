import React from "react";
import { motion, useMotionValue, useReducedMotion, useSpring, useTransform } from "motion/react";
import { Search, Star, MapPin } from "lucide-react";
import type { User } from "../types";
import { toPersianDigits } from "../utils/shamsi";

interface Hero3DProps {
  /** Salon managers, best first: the top three become the 3D cards. */
  salons: User[];
  artistCount: number;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onSubmitSearch: () => void;
  onSelectSalon: (salon: User) => void;
}

// Side cards tilt away from the viewer, the middle one comes forward
// (Figma "02 · Redesign", hero stage). Order is visual left → right.
const POSES = [
  { rotateY: 24, rotateX: 6, z: -70, x: "0%", y: 22 },
  { rotateY: 0, rotateX: 8, z: 30, x: "50%", y: 0 },
  { rotateY: -24, rotateX: 6, z: -70, x: "100%", y: 22 },
];

/**
 * v2 home hero: berry gradient, real top salons as cards in CSS 3D, and the
 * search box. The stage tilts gently with the pointer. With reduced motion the
 * cards keep their static pose and nothing moves.
 */
export function Hero3D({ salons, artistCount, searchQuery, onSearchChange, onSubmitSearch, onSelectSalon }: Hero3DProps) {
  const reduce = useReducedMotion();
  const px = useMotionValue(0);
  const py = useMotionValue(0);
  const rotY = useSpring(useTransform(px, [-0.5, 0.5], [-10, 10]), { stiffness: 120, damping: 18 });
  const rotX = useSpring(useTransform(py, [-0.5, 0.5], [8, -8]), { stiffness: 120, damping: 18 });

  const onPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (reduce || e.pointerType !== "mouse") return;
    const r = e.currentTarget.getBoundingClientRect();
    px.set((e.clientX - r.left) / r.width - 0.5);
    py.set((e.clientY - r.top) / r.height - 0.5);
  };
  const onPointerLeave = () => { px.set(0); py.set(0); };

  const cards = salons.slice(0, 3);
  // Visual order left → right: second best, best (centre, in front), third best.
  const ordered = cards.length === 3 ? [cards[1], cards[0], cards[2]] : cards;
  const rated = salons.filter(s => s.rating);
  const avg = rated.length ? rated.reduce((a, s) => a + (s.rating || 0), 0) / rated.length : 0;

  return (
    <section
      onPointerMove={onPointerMove}
      onPointerLeave={onPointerLeave}
      className="relative -mx-4 -mt-6 sm:mx-0 sm:mt-0 overflow-hidden rounded-b-[2rem] sm:rounded-[2rem] bg-hero text-white"
      aria-label="جستجوی سالن"
    >
      {/* soft light blobs */}
      <div aria-hidden className="pointer-events-none absolute -left-16 top-10 w-64 h-64 rounded-full bg-[radial-gradient(circle,rgba(251,191,36,.45),transparent_70%)]" />
      <div aria-hidden className="pointer-events-none absolute -right-10 -bottom-24 w-80 h-80 rounded-full bg-[radial-gradient(circle,rgba(255,255,255,.2),transparent_70%)]" />

      <div className="relative flex flex-col lg:flex-row-reverse lg:items-center gap-2 lg:gap-8 px-5 sm:px-8 lg:px-10 pt-6 pb-7 lg:py-12">
        {/* 3D stage */}
        {ordered.length > 0 && (
          <div className="relative h-56 sm:h-64 lg:h-80 lg:flex-1" style={{ perspective: 900 }}>
            <motion.div
              className="absolute inset-0"
              style={{ transformStyle: "preserve-3d", rotateX: reduce ? 0 : rotX, rotateY: reduce ? 0 : rotY }}
            >
              {ordered.map((salon, i) => {
                const pose = ordered.length === 3 ? POSES[i] : POSES[1];
                const centre = pose === POSES[1];
                const shift = pose.x === "0%" ? "0%" : pose.x === "50%" ? "-50%" : "-100%";
                return (
                  // Static 3D pose on a plain wrapper; motion animates the inner card
                  // (it would otherwise overwrite this transform).
                  <div
                    key={salon.id}
                    className="absolute w-36 sm:w-44 lg:w-52"
                    style={{
                      left: pose.x,
                      top: pose.y,
                      transform: `translateX(${shift}) translateZ(${pose.z}px) rotateX(${pose.rotateX}deg) rotateY(${pose.rotateY}deg)`,
                      zIndex: centre ? 2 : 1,
                    }}
                  >
                  <motion.button
                    type="button"
                    onClick={() => onSelectSalon(salon)}
                    aria-label={`مشاهده ${salon.salonName || salon.name}`}
                    initial={reduce ? false : { opacity: 0, y: 60 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: reduce ? 0 : 0.08 * i, type: "spring", stiffness: 140, damping: 18 }}
                    whileHover={reduce ? undefined : { scale: 1.04 }}
                    className="block w-full rounded-3xl overflow-hidden bg-[#3d0c26] border border-white/30 shadow-[0_30px_60px_rgba(30,0,15,.45)] text-right cursor-pointer"
                  >
                    <div className="h-24 sm:h-28 lg:h-36 bg-white/10">
                      {salon.coverImage && <img src={salon.coverImage} alt="" loading="eager" decoding="async" className="w-full h-full object-cover" />}
                    </div>
                    <div className="p-3">
                      <div className="text-xs sm:text-sm font-bold truncate">{salon.salonName || salon.name}</div>
                      <div className="text-caption text-white/75 truncate flex items-center gap-1 mt-0.5">
                        <MapPin className="w-3 h-3 shrink-0" aria-hidden />{salon.city || "—"}
                      </div>
                      {salon.rating ? (
                        <span className="inline-flex items-center gap-1 mt-2 rounded-full bg-black/25 px-2 py-0.5 text-caption font-bold">
                          <Star className="w-3 h-3 fill-gold stroke-gold" aria-hidden />{toPersianDigits(salon.rating)}
                        </span>
                      ) : null}
                    </div>
                  </motion.button>
                  </div>
                );
              })}
            </motion.div>
          </div>
        )}

        {/* copy + search */}
        <div className="relative lg:flex-1 space-y-3">
          <span className="inline-flex items-center gap-2 rounded-full bg-white/15 border border-white/30 px-3 py-1 text-caption font-semibold">
            <span className="w-2 h-2 rounded-full bg-gold" aria-hidden />
            {toPersianDigits(salons.length)} سالن و {toPersianDigits(artistCount)} آرتیست حرفه‌ای
          </span>
          <h1 className="text-2xl sm:text-3xl lg:text-[2.6rem] font-black leading-snug">
            زیبایی‌ات را به
            <br />
            بهترین آرتیست بسپار
          </h1>
          <p className="text-sm sm:text-base text-white/85">نمونه‌کار ببین، خدمت را انتخاب کن و در چند ثانیه آنلاین نوبت بگیر.</p>

          <form
            role="search"
            onSubmit={(e) => { e.preventDefault(); onSubmitSearch(); }}
            className="flex items-center gap-2 bg-white rounded-2xl pr-4 pl-1.5 h-14 shadow-[0_18px_40px_rgba(74,13,43,.3)] mt-4"
          >
            <Search className="w-4.5 h-4.5 text-slate-400 shrink-0" aria-hidden />
            <input
              type="search"
              aria-label="جستجوی سالن، آرتیست یا خدمت"
              placeholder="نام سالن، آرتیست یا خدمت (مثلاً بالیاژ)"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              className="flex-1 min-w-0 h-full bg-transparent text-sm text-slate-800 placeholder:text-slate-400 outline-none"
            />
            <button type="submit" className="shrink-0 h-11 px-4 rounded-xl bg-primary hover:bg-primary-hover text-white text-sm font-bold cursor-pointer transition-colors">
              جستجو
            </button>
          </form>

          {avg > 0 && (
            <dl className="hidden sm:flex gap-8 pt-3">
              <div><dt className="text-caption text-white/75">میانگین امتیاز</dt><dd className="text-xl font-black">{toPersianDigits(avg.toFixed(1))}</dd></div>
              <div><dt className="text-caption text-white/75">سالن‌ها</dt><dd className="text-xl font-black">{toPersianDigits(salons.length)}</dd></div>
              <div><dt className="text-caption text-white/75">آرتیست‌ها</dt><dd className="text-xl font-black">{toPersianDigits(artistCount)}</dd></div>
            </dl>
          )}
        </div>
      </div>
    </section>
  );
}
