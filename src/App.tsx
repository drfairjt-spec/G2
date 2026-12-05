import React, { useState, useEffect, lazy, Suspense } from "react";
import { DialogShell } from "./components/ui/Modal";
import { User, Post, HiringOffer, ClientRequest, LeaveRequest, JobApplication, Transaction, DiscountedSlot, ColleagueMessage } from "./types";
import { seedUsers, seedPosts } from "./data";
import { SalonDiscoveryView } from "./components/SalonDiscoveryView";
import { ScreenSkeleton } from "./components/ui/primitives";
import { apiFetch, enqueue, safeSetItem, useServerSync, serverAction, SERVER_CHANGED_EVENT, SYNC_ERROR_EVENT } from "./utils/api";
import { 
  X, Sparkles, Award, MessageSquare, Search, Inbox, UserCircle, 
  Briefcase, Star, Settings, RefreshCw, Bell, LogOut, MapPin, Check, LogIn,
  AlertTriangle, Percent, DollarSign, HeartHandshake,
  Menu,
} from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useAssistantAvailable } from "./utils/useAssistantAvailable";
import { toPersianDigits, formatToman } from "./utils/shamsi";
import { calculateEmployeeBalance } from "./utils/employeeBalance";
import { FeedbackHost, toast, confirmDialog } from "./components/ui/feedback";
import { VipCheckoutButton } from "./components/ui/VipCheckoutButton";
import { DesktopNav, BottomNav, SideMenu, defaultTabFor, type TabId } from "./components/AppNav";
import { AccountMenu } from "./components/AccountMenu";

// Screens load on first use so the first paint ships only the shell and the salon list.
const CommunityFeed = lazy(() => import("./components/CommunityFeed"));
const HiringMarketplace = lazy(() => import("./components/HiringMarketplace"));
const RequestsInbox = lazy(() => import("./components/RequestsInbox"));
const Leaderboard = lazy(() => import("./components/Leaderboard"));
const UserProfile = lazy(() => import("./components/UserProfile"));
const AuthPage = lazy(() => import("./components/AuthPage"));
const AIAssistant = lazy(() => import("./components/AIAssistant"));
const DiscountServices = lazy(() => import("./components/DiscountServices"));
const FinanceDashboard = lazy(() => import("./components/FinanceDashboard"));
const StaffManagement = lazy(() => import("./components/StaffManagement"));
const MyEarnings = lazy(() => import("./components/MyEarnings"));
const ArtistHomeFeed = lazy(() => import("./components/ArtistHomeFeed"));
const CRMDashboard = lazy(() => import("./components/CRMDashboard"));

const TABS: TabId[] = ["feed", "hiring", "leaderboard", "inbox", "profile", "assistant", "discount", "finance", "staff", "community", "crm"];

/** "#/profile/u123" -> { tab: "profile", profileId: "u123" }; unknown -> null. */
function parseRoute(hash: string): { tab: TabId; profileId?: string } | null {
  const [tab, id] = hash.replace(/^#\/?/, "").split("/");
  if (!TABS.includes(tab as TabId)) return null;
  return { tab: tab as TabId, profileId: tab === "profile" && id ? decodeURIComponent(id) : undefined };
}

function routeHash(tab: TabId, profileId: string) {
  return tab === "profile" ? `#/profile/${encodeURIComponent(profileId)}` : `#/${tab}`;
}

/**
 * Per-account data cached in this browser (bookings, ledger, leave and hiring
 * offers). Cleared on sign-out or an expired session so the next person on a
 * shared salon device does not find the previous account's data in storage.
 */
const PRIVATE_CACHE_KEYS = ["logged_in_user_id", "client_requests", "transactions", "leave_requests", "offers"];
function clearPrivateCache() {
  for (const k of PRIVATE_CACHE_KEYS) {
    try { localStorage.removeItem(`legendin_${k}`); } catch { /* storage blocked */ }
  }
}

/** How long a cached account waits for /api/auth/me before showing the cached view. */
const SESSION_CHECK_TIMEOUT_MS = 4000;

function safeLoadArray<T>(key: string, fallback: T[]): T[] {
  try {
    const saved = localStorage.getItem(key);
    if (!saved || saved === "null" || saved === "undefined") return fallback;
    const parsed = JSON.parse(saved);
    return Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

export default function App() {
  // Central State for all users in memory
  const [allUsers, setAllUsers] = useState<User[]>(() => safeLoadArray("legendin_users", seedUsers));

  // Real logged-in user state. Loaded from localStorage or defaulted to null
  const [currentUser, setCurrentUser] = useState<User | null>(() => {
    const savedUserId = localStorage.getItem("legendin_logged_in_user_id");
    if (savedUserId) {
      const found = allUsers.find(u => u.id === savedUserId);
      if (found) return found;
    }
    return null; // Prompt login by default if no session is active
  });

  // Guest & Auth Modal State
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const assistantAvailable = useAssistantAvailable();
  const reduceMotion = useReducedMotion();
  const [authActionWarning, setAuthActionWarning] = useState<string | null>(null);

  const guestUser: User = {
    id: "guest",
    name: "کاربر مهمان",
    role: "client",
    phone: "",
    email: "guest@legendin.ir",
    avatar: "https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?q=80&w=150&auto=format&fit=crop",
    coverImage: "https://images.unsplash.com/photo-1600607687920-4e2a09cf159d?q=80&w=800&auto=format&fit=crop",
    title: "مهمان لجندین",
    city: "تهران",
    bio: "در حال بررسی بازار کار زیبایی لجندین...",
    skills: [],
    certifications: [],
    portfolio: [],
    reviews: [],
    openForHiring: false,
    acceptingRequests: false
  };

  const isGuest = currentUser === null;
  const effectiveUser = currentUser || guestUser;

  const GuestViewPlaceholder = ({ title, description, icon: Icon }: { title: string, description: string, icon: any }) => (
    <div className="bg-white border border-slate-200/85 rounded-2xl p-8 md:p-12 text-center max-w-xl mx-auto my-8 space-y-6 shadow-xs animate-fade-in">
      <div className="w-16 h-16 rounded-full bg-primary/10 text-primary flex items-center justify-center mx-auto shadow-inner">
        <Icon className="w-8 h-8" />
      </div>
      <div className="space-y-2">
        <h3 className="text-sm font-black text-slate-800">{title}</h3>
        <p className="text-xs text-slate-500 leading-relaxed max-w-sm mx-auto font-bold">{description}</p>
      </div>
      <button
        onClick={() => {
          setAuthActionWarning(`برای استفاده از این بخش ابتدا باید وارد حساب خود شوید.`);
          setIsAuthModalOpen(true);
        }}
        className="bg-primary hover:bg-primary-hover text-white font-bold px-6 py-2.5 rounded-xl text-xs shadow-md transition-all active:scale-95 cursor-pointer flex items-center justify-center gap-1.5 mx-auto"
      >
        <LogIn className="w-4 h-4" />
        ورود یا عضویت سریع
      </button>
    </div>
  );

  // Track the user whose profile is currently being inspected in the profile tab
  const [profileUser, setProfileUser] = useState<User>(() => {
    const routed = parseRoute(window.location.hash);
    const routedUser = routed?.profileId && allUsers.find(u => u.id === routed.profileId);
    if (routedUser) return routedUser;
    const savedUserId = localStorage.getItem("legendin_logged_in_user_id");
    if (savedUserId) {
      const found = allUsers.find(u => u.id === savedUserId);
      if (found) return found;
    }
    return allUsers.find(u => u.role === "manager") || allUsers[0];
  });

  // Navigation tab
  const [activeTab, setActiveTab] = useState<TabId>(
    () => parseRoute(window.location.hash)?.tab ?? (currentUser ? defaultTabFor(currentUser.role) : "feed")
  );

  // URL hash routing (#/inbox, #/profile/<id>): refresh keeps the screen and
  // the browser back button walks back through screens.
  useEffect(() => {
    const want = routeHash(activeTab, profileUser.id);
    if (window.location.hash !== want) window.location.hash = want;
  }, [activeTab, profileUser.id]);
  useEffect(() => {
    const onHash = () => {
      const r = parseRoute(window.location.hash);
      if (!r) return;
      if (r.profileId) {
        const u = allUsers.find(x => x.id === r.profileId);
        if (u) setProfileUser(u);
      }
      setActiveTab(r.tab);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [allUsers]);

  // In-memory posts state
  const [posts, setPosts] = useState<Post[]>(() => safeLoadArray("legendin_posts", seedPosts));

  // In-memory hiring offers (Manager -> Artist)
  const [hiringOffers, setHiringOffers] = useState<HiringOffer[]>(() => safeLoadArray("legendin_offers", [
    {
      id: "offer-default-1",
      managerId: "m1",
      managerName: "مریم رادمنش",
      salonName: "خانه زیبایی لجند",
      artistId: "a3",
      artistName: "غزل نیکو",
      message: "سلام غزل عزیز، کارهای دیزاین ناخن شما واقعاً بی نظیره. تمایل دارید به صورت پاره‌وقت با لاین جدید زعفرانیه ما همکاری کنید؟",
      offerAmount: "۱۰ میلیون تومان ثابت + ۴۰٪ درصد پورسانت مراجعین",
      status: "pending",
      createdAt: "1405/04/08"
    }
  ]));

  // In-memory client requests (Client -> Artist/Salon)
  const [clientRequests, setClientRequests] = useState<ClientRequest[]>(() => safeLoadArray("legendin_client_requests", [
    {
      id: "req-default-1",
      clientId: "c1",
      clientName: "الناز افشار",
      clientPhone: "۰۹۱۲۰۰۰۰۰۰۳",
      targetId: "a1",
      targetName: "سرنا ونس (موسوی)",
      targetType: "artist",
      serviceType: "بالیاژ روسی طلایی",
      preferredDate: "1405/04/14",
      preferredTime: "11:30",
      note: "موهام تا شونه‌مه و دکلره پایه ۹ داره، برای احیا و رنگساژ جدید مزاحمتون میشم.",
      status: "pending",
      createdAt: "1405/04/09"
    }
  ]));

  // In-memory transactions state (Manager -> Financial Accounting Ledger)
  const [transactions, setTransactions] = useState<Transaction[]>(() => safeLoadArray("legendin_transactions", [
    { id: "t1", salonId: "salon-1", direction: "cost", category: "اجاره سالن", amount: 45000000, date: "1405/04/01", description: "اجاره بهای ماهانه شعبه ولیعصر", createdAt: "1405/04/01" },
    { id: "t2", salonId: "salon-1", direction: "cost", category: "خرید و مایحتاج", amount: 12500000, date: "1405/04/03", description: "خرید رنگ موی لورآل و اکسیدان", createdAt: "1405/04/03" },
    { id: "t3", salonId: "salon-1", direction: "cost", category: "قبوض", amount: 2800000, date: "1405/04/05", description: "قبوض آب و برق و اینترنت", createdAt: "1405/04/05" },
    { id: "t4", salonId: "salon-1", direction: "cost", category: "حقوق پرسنل", amount: 18000000, date: "1405/04/07", description: "حقوق ثابت پرسنل پذیرش و خدمات", createdAt: "1405/04/07" }
  ]));

  // In-memory staff leave requests state
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>(() => safeLoadArray("legendin_leave_requests", [
    { id: "lr1", staffId: "a3", startDate: "1405/04/20", endDate: "1405/04/22", requiresApproval: false, status: "logged", note: "سفر خانوادگی" },
    { id: "lr2", staffId: "a1", startDate: "1405/04/25", endDate: "1405/04/28", requiresApproval: true, status: "pending", note: "درمان دندان‌پزشکی" }
  ]));

  // Job applications (artists asking to join a salon). Server-owned: created,
  // accepted and declined only through /api/job-applications, never synced.
  const [jobApplications, setJobApplications] = useState<JobApplication[]>([]);

  // In-memory discounted slots for vacant slot recovery (Cancellations)
  // Taken booking slots (no client details), for the booking form's clash check.
  const [bookedSlots, setBookedSlots] = useState<{ targetId: string; preferredDate: string; preferredTime: string }[]>([]);
  const [discountedSlots, setDiscountedSlots] = useState<DiscountedSlot[]>(() => safeLoadArray("legendin_discounted_slots", [
    {
      id: "slot-default-1",
      originalRequestId: "req-default-1",
      artistId: "a1",
      artistName: "سرنا ونس (موسوی)",
      salonName: "سالن مجلل لجند",
      serviceType: "بالیاژ روسی طلایی",
      date: "1405/04/16",
      time: "15:00",
      originalPrice: 1500000,
      discountedPrice: 1200000,
      discountPercent: 20,
      appCommissionPercent: 20,
      status: "available",
      createdAt: "1405/04/10"
    }
  ]));

  // Salon-to-salon messages (Manager <-> Manager). Server-owned: sent, answered
  // and marked read only through /api/colleague-messages.
  const [colleagueMessages, setColleagueMessages] = useState<ColleagueMessage[]>([]);

  const handleUpdateUsersListRef = React.useRef<(list: User[]) => void>(() => {});

  // Incremented every time server data is (re)applied; 0 = not loaded yet.
  const [syncGeneration, setSyncGeneration] = useState(0);

  // WRITE-THROUGH SYNC TO THE SERVER. Declared before the loader effect on
  // purpose: effects run in declaration order, so pending writes are queued
  // before a reload's reads and a fresh registration is never lost.
  useServerSync(allUsers, syncGeneration, { endpoint: "/api/users" });
  useServerSync(posts, syncGeneration, { endpoint: "/api/posts", deletable: true });
  useServerSync(clientRequests, syncGeneration, { endpoint: "/api/client-requests" });
  useServerSync(transactions, syncGeneration, { endpoint: "/api/transactions", deletable: true });
  useServerSync(hiringOffers, syncGeneration, { endpoint: "/api/hiring-offers" });
  useServerSync(discountedSlots, syncGeneration, { endpoint: "/api/discounted-slots" });
  useServerSync(leaveRequests, syncGeneration, { endpoint: "/api/leave-requests", method: "POST" });

  // Failed background saves are shown here; before, they only reached the console.
  const [syncError, setSyncError] = useState<string | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onError = (e: Event) => {
      setSyncError((e as CustomEvent<{ message: string }>).detail?.message || "ذخیره تغییرات ناموفق بود.");
      clearTimeout(timer);
      timer = setTimeout(() => setSyncError(null), 10000);
    };
    window.addEventListener(SYNC_ERROR_EVENT, onError);
    return () => {
      window.removeEventListener(SYNC_ERROR_EVENT, onError);
      clearTimeout(timer);
    };
  }, []);

  // A message opened by its recipient: update locally (the server is told by RequestsInbox).
  const markMessageRead = (messageId: string) =>
    setColleagueMessages(prev => prev.map(m => (m.id === messageId ? { ...m, isRead: true } : m)));

  // Bumped after a server action (hire, terminate, ...) to reload everything.
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    const onChanged = () => setReloadKey(k => k + 1);
    window.addEventListener(SERVER_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(SERVER_CHANGED_EVENT, onChanged);
  }, []);

  // Back from the Zarinpal gateway: /?payment=success|failed#/profile/<id>.
  // VIP itself was set by the server; this only tells the user and cleans the URL.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const result = params.get("payment");
    if (!result) return;
    toast(
      result === "success"
        ? "پرداخت تأیید شد و اشتراک VIP شما فعال است. ✨"
        : "پرداخت انجام نشد یا تأیید نشد. اگر مبلغی کم شده، ظرف ۷۲ ساعت به حساب شما برمی‌گردد.",
      result === "success" ? "success" : "error",
    );
    params.delete("payment");
    const query = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`);
  }, []);

  // LOAD DATA FROM THE SERVER (re-runs on login/logout because the ledger is
  // scoped to the signed-in salon, and after server actions).
  const currentUserId = currentUser?.id ?? null;
  useEffect(() => {
    let cancelled = false;
    async function loadSqlData() {
      try {
        const getJson = (url: string) => apiFetch(url).then(r => (r.ok ? r.json() : null));
        const [usersRes, postsRes, offersRes, reqsRes, txsRes, leavesRes, slotsRes, bookedRes, appsRes, msgsRes] = await enqueue(() =>
          Promise.all([
            getJson("/api/users"),
            getJson("/api/posts"),
            getJson("/api/hiring-offers"),
            getJson("/api/client-requests"),
            getJson("/api/transactions"),
            getJson("/api/leave-requests"),
            getJson("/api/discounted-slots"),
            getJson("/api/booked-slots"),
            getJson("/api/job-applications"),
            getJson("/api/colleague-messages")
          ])
        );
        if (cancelled) return;
        if (Array.isArray(usersRes) && usersRes.length > 0) handleUpdateUsersListRef.current(usersRes);
        if (Array.isArray(postsRes) && postsRes.length > 0) setPosts(postsRes);
        if (Array.isArray(offersRes)) setHiringOffers(offersRes);
        if (Array.isArray(reqsRes)) setClientRequests(reqsRes);
        if (Array.isArray(txsRes)) setTransactions(txsRes);
        if (Array.isArray(leavesRes)) setLeaveRequests(leavesRes);
        if (Array.isArray(slotsRes)) setDiscountedSlots(slotsRes);
        if (Array.isArray(bookedRes)) setBookedSlots(bookedRes);
        if (Array.isArray(appsRes)) setJobApplications(appsRes);
        if (Array.isArray(msgsRes)) setColleagueMessages(msgsRes);
        setSyncGeneration(g => g + 1);
      } catch (err) {
        console.error("Failed to load SQL database data:", err);
      }
    }
    loadSqlData();
    return () => {
      cancelled = true;
    };
  }, [currentUserId, reloadKey]);

  // PERSIST STATE TO LOCALSTORAGE
  useEffect(() => {
    safeSetItem("legendin_users", JSON.stringify(allUsers));
  }, [allUsers]);

  useEffect(() => {
    safeSetItem("legendin_posts", JSON.stringify(posts));
  }, [posts]);

  useEffect(() => {
    safeSetItem("legendin_offers", JSON.stringify(hiringOffers));
  }, [hiringOffers]);

  useEffect(() => {
    safeSetItem("legendin_client_requests", JSON.stringify(clientRequests));
  }, [clientRequests]);

  useEffect(() => {
    safeSetItem("legendin_transactions", JSON.stringify(transactions));
  }, [transactions]);

  useEffect(() => {
    safeSetItem("legendin_leave_requests", JSON.stringify(leaveRequests));
  }, [leaveRequests]);

  useEffect(() => {
    safeSetItem("legendin_discounted_slots", JSON.stringify(discountedSlots));
  }, [discountedSlots]);

  // Synchronize when the currentUser gets edited (e.g. updating profile details)
  const handleUpdateCurrentUser = (updatedUser: User) => {
    setCurrentUser(updatedUser);
    setProfileUser(updatedUser);
    const updatedUsersList = allUsers.map(u => u.id === updatedUser.id ? updatedUser : u);
    setAllUsers(updatedUsersList);
  };

  const handleUpdateUsersList = (updatedList: User[]) => {
    setAllUsers(updatedList);
    if (currentUser) {
      const freshCurrentUser = updatedList.find(u => u.id === currentUser.id);
      if (freshCurrentUser) {
        setCurrentUser(freshCurrentUser);
      }
    }
    const freshProfileUser = updatedList.find(u => u.id === profileUser.id);
    if (freshProfileUser) {
      setProfileUser(freshProfileUser);
    }
  };

  // The loader effect is declared above this handler, so it reads it via a ref.
  handleUpdateUsersListRef.current = handleUpdateUsersList;

  // Helper to count pending inbox messages for badge notifications
  const getPendingInboxCount = () => {
    if (!currentUser) return 0;
    if (currentUser.role === "manager") {
      // Only requests addressed to this manager's salon or its own staff.
      const staffIds = new Set(allUsers.filter(u => u.managerId === currentUser.id).map(u => u.id));
      return (clientRequests || []).filter(
        r => r.status === "pending" && (r.targetId === currentUser.id || staffIds.has(r.targetId))
      ).length;
    } else if (currentUser.role === "artist") {
      const incomingOffers = (hiringOffers || []).filter(o => o.artistId === currentUser.id && o.status === "pending").length;
      const incomingRequests = (clientRequests || []).filter(r => r.targetId === currentUser.id && r.targetType === "artist" && r.status === "pending").length;
      return incomingOffers + incomingRequests;
    } else {
      // Clients don't have incoming pending, but we can show their total requests
      return (clientRequests || []).filter(r => r.clientId === currentUser.id).length;
    }
  };

  const pendingCount = getPendingInboxCount();

  // The profile tab always means "my profile" when reached from the nav.
  const navigateTo = (tab: TabId) => {
    if (tab === "profile" && currentUser) setProfileUser(currentUser);
    setActiveTab(tab);
  };

  // The sidebar only helps on browsing screens; work screens get the full width.
  const showSidebar = activeTab === "feed" || activeTab === "community";

  // Artist specific sidebar stats calculation
  const artistBalance = React.useMemo(() => {
    if (currentUser?.role === "artist") {
      return calculateEmployeeBalance(currentUser, transactions);
    }
    return null;
  }, [currentUser, transactions]);

  // LOGIN & REGISTER HANDLERS
  const getDefaultTabForRole = defaultTabFor;

  // Signed out (or session expired): drop the account's cached data from
  // memory and from this browser's storage.
  const forgetAccountData = () => {
    clearPrivateCache();
    setClientRequests([]);
    setTransactions([]);
    setLeaveRequests([]);
    setHiringOffers([]);
    setCurrentUser(null);
  };

  // The session cookie is the real identity. With a cached account, hold the
  // signed-in screens until the server confirms it, so an ended session never
  // flashes the previous person's dashboard. A slow or offline server falls
  // back to the cached view after a short wait.
  const [sessionChecked, setSessionChecked] = useState(() => currentUser === null);
  useEffect(() => {
    let cancelled = false;
    const fallback = window.setTimeout(() => setSessionChecked(true), SESSION_CHECK_TIMEOUT_MS);
    apiFetch("/api/auth/me")
      .then(async res => {
        if (cancelled) return;
        if (res.status === 401) {
          forgetAccountData();
          return;
        }
        if (!res.ok) return; // server hiccup: keep the cached view
        const { user } = await res.json();
        safeSetItem("legendin_logged_in_user_id", user.id);
        setCurrentUser(user);
        setProfileUser(prev => (prev.id === user.id ? user : prev));
      })
      .catch(() => undefined)
      .finally(() => {
        if (cancelled) return;
        window.clearTimeout(fallback);
        setSessionChecked(true);
      });
    return () => {
      cancelled = true;
      window.clearTimeout(fallback);
    };
  }, []);

  const handleLoginSuccess = (user: User) => {
    safeSetItem("legendin_logged_in_user_id", user.id);
    setCurrentUser(user);
    setProfileUser(user);
    setActiveTab(getDefaultTabForRole(user.role));
  };

  const handleRegisterSuccess = (updatedUsersList: User[], loggedInUser: User) => {
    setAllUsers(updatedUsersList);
    safeSetItem("legendin_logged_in_user_id", loggedInUser.id);
    setCurrentUser(loggedInUser);
    setProfileUser(loggedInUser);
    setActiveTab(getDefaultTabForRole(loggedInUser.role));
  };


  const handleLogout = async () => {
    const ok = await confirmDialog({
      title: "خروج از حساب",
      message: "از حساب کاربری خود خارج می‌شوید؟",
      confirmLabel: "خروج",
      danger: true,
    });
    if (!ok) return;
    // End the server session (httpOnly cookie) as well as the local cache.
    apiFetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    forgetAccountData();
  };

  // RESET ALL SIMULATION DATA TO ORIGINAL SEED STATES
  const handleResetData = async () => {
    const ok = await confirmDialog({
      title: "بازنشانی داده‌های نمونه",
      message: "همه داده‌های ذخیره‌شده در این مرورگر پاک و برنامه دوباره بارگذاری می‌شود.",
      confirmLabel: "بازنشانی",
      danger: true,
    });
    if (!ok) return;
    apiFetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    ["users", "logged_in_user_id", "posts", "offers", "client_requests", "transactions", "leave_requests", "job_applications", "discounted_slots", "colleague_messages"]
      .forEach(k => localStorage.removeItem(`legendin_${k}`));
    window.location.reload();
  };

  if (!sessionChecked) {
    return (
      <div className="min-h-screen bg-[#F7F5F0] flex items-center justify-center" dir="rtl" role="status" aria-live="polite">
        <span className="text-slate-500 text-sm">در حال بارگذاری…</span>
      </div>
    );
  }

  // 1. HEADER & GUEST REDIRECTS FOR GUEST USER STATE - RENDER RESPONSIVE INTERFACE DIRECTLY
  return (
    <div className="min-h-screen bg-[#F7F5F0] flex flex-col font-sans selection:bg-primary/25 text-slate-800 antialiased text-right" dir="rtl">
      
      {/* ========================================================= */}
      {/* RESPONSIVE HEADER (Unified Desktop & Mobile Header) */}
      {/* ========================================================= */}
      <header className="sticky top-0 z-40 bg-white/85 backdrop-blur-md border-b border-slate-200/70 px-4 py-3 shadow-xs">
        <div className="max-w-7xl mx-auto lg:px-2 flex items-center justify-between gap-4">
          
          {/* Right section: menu button + branding */}
          <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label="باز کردن منو"
            aria-haspopup="dialog"
            aria-expanded={menuOpen}
            className={`w-11 h-11 rounded-2xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 flex items-center justify-center cursor-pointer ${isGuest ? "" : "lg:hidden"}`}
          >
            <Menu className="w-5 h-5" />
          </button>
          <div 
            onClick={() => {
              if (isGuest) {
                setActiveTab("feed");
              } else if (currentUser) {
                setActiveTab(getDefaultTabForRole(currentUser.role));
              }
            }}
            className="flex items-center gap-3 cursor-pointer hover:opacity-90 active:scale-[0.98] transition-all"
            title="بازگشت به صفحه اصلی"
          >
            {/* Brand mark: same glyph as public/favicon.svg */}
            <svg viewBox="0 0 64 64" className="w-10 h-10 shrink-0" aria-hidden="true">
              <rect width="64" height="64" rx="16" fill="var(--color-primary)" />
              <path d="M22 16v26a6 6 0 0 0 6 6h16" fill="none" stroke="#fff" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
              <circle cx="42" cy="22" r="5" fill="#fde68a" />
            </svg>
            <div>
              <span className="block text-lg leading-tight font-black text-slate-900 tracking-tight">لجندین</span>
              <p className="text-caption text-slate-500 font-medium hidden sm:block mt-0.5">
                {currentUser?.role === "manager"
                  ? "مدیریت نوبت‌ها، پرسنل و مالی سالن"
                  : currentUser?.role === "artist" || currentUser?.role === "service-staff"
                    ? "نوبت‌ها، درآمد و رزومه شما"
                    : "رزرو آنلاین نوبت در بهترین سالن‌های زیبایی"}
              </p>
            </div>
          </div>
          </div>

          {/* Left section: Logged-in User Profile / Guest login & Log out */}
          <div className="flex items-center gap-3">
            
            {/* Reset to seed data: a development helper, never shipped to users. */}
            {import.meta.env.DEV && (
              <button
                type="button"
                onClick={handleResetData}
                className="h-10 px-2.5 rounded-xl text-slate-500 hover:text-slate-700 hover:bg-slate-100 border border-dashed border-slate-300 transition-colors cursor-pointer flex items-center gap-1.5"
                aria-label="بازنشانی داده‌های نمونه (فقط در محیط توسعه)"
                title="بازنشانی داده‌های نمونه (فقط در محیط توسعه)"
              >
                <RefreshCw className="w-4 h-4" />
                <span className="hidden md:inline text-caption font-bold">بازنشانی (توسعه)</span>
              </button>
            )}

            {isGuest ? (
              <button
                onClick={() => {
                  setAuthActionWarning(null);
                  setIsAuthModalOpen(true);
                }}
                className="flex items-center gap-1.5 min-h-11 px-4 rounded-xl border border-primary text-primary hover:bg-primary-soft text-xs font-bold transition-colors cursor-pointer"
              >
                <LogIn className="w-4 h-4" />
                <span>ورود / عضویت</span>
              </button>
            ) : (
                <AccountMenu
                  user={currentUser}
                  onOpenProfile={() => navigateTo("profile")}
                  onLogout={handleLogout}
                />
            )}
          </div>

        </div>
      </header>

      {!isGuest && currentUser && (
        <DesktopNav
          role={currentUser.role as any}
          activeTab={activeTab}
          ownProfileActive={profileUser.id === effectiveUser.id}
          inboxCount={pendingCount}
          onNavigate={navigateTo}
          assistantAvailable={assistantAvailable}
        />
      )}

      <SideMenu
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        user={isGuest || !currentUser ? null : currentUser}
        activeTab={activeTab}
        inboxCount={pendingCount}
        assistantAvailable={assistantAvailable}
        onNavigate={navigateTo}
        onLogin={() => { setAuthActionWarning(null); setIsAuthModalOpen(true); }}
        onLogout={handleLogout}
      />

      {/* ========================================================= */}
      {/* MAIN LAYOUT WRAPPER */}
      {/* ========================================================= */}
      {syncError && (
        <div
          role="alert"
          className="fixed top-4 left-1/2 -translate-x-1/2 z-[100] w-[calc(100%-2rem)] max-w-lg bg-red-600 text-white text-xs font-bold px-4 py-3 rounded-xl shadow-lg flex items-start justify-between gap-3"
        >
          <span className="leading-relaxed">{syncError}</span>
          <button
            type="button"
            onClick={() => setSyncError(null)}
            className="shrink-0 text-white/80 hover:text-white font-black cursor-pointer"
            aria-label="بستن"
          >
            ×
          </button>
        </div>
      )}

      <main className="flex-1 max-w-7xl w-full min-w-0 mx-auto px-4 lg:px-6 pt-6 pb-28 lg:pb-12">
        
        <div className={showSidebar ? "grid lg:grid-cols-4 gap-6" : ""}>
          
          {/* SIDEBAR: Personal Card info (Desktop Only) */}
          {showSidebar && (
          <aside className="lg:col-span-1 space-y-5 pt-2 text-right hidden lg:block">
            
            {isGuest ? (
              <section className="space-y-2 pb-5 border-b border-slate-200">
                <h2 className="text-sm font-bold text-slate-900">خوش آمدید به لجندین</h2>
                <p className="text-xs text-slate-500">برای رزرو نوبت و پیگیری آن وارد شوید یا حساب بسازید.</p>
                <button
                  type="button"
                  onClick={() => setIsAuthModalOpen(true)}
                  className="w-full min-h-11 rounded-xl border border-primary text-primary hover:bg-primary-soft text-xs font-bold transition-colors cursor-pointer"
                >
                  ورود / عضویت
                </button>
              </section>
            ) : (
              /* Short Profile Widget */
              <div className="bg-white border border-slate-200/80 rounded-2xl overflow-hidden shadow-xs">
                <div className="h-16 bg-primary/20 relative">
                  {currentUser && currentUser.coverImage && (
                    <img loading="lazy" decoding="async" src={currentUser.coverImage} alt="Cover" className="w-full h-full object-cover opacity-30" />
                  )}
                </div>
                
                <div className="p-4 relative flex flex-col items-center text-center">
                  <img loading="lazy" decoding="async"
                    src={currentUser?.avatar}
                    alt={currentUser?.name}
                    className="w-16 h-16 rounded-full object-cover border-2 border-white shadow-sm -mt-10 mb-2.5 cursor-pointer hover:opacity-90"
                    onClick={() => {
                      if (currentUser) {
                        setProfileUser(currentUser);
                        setActiveTab("profile");
                      }
                    }}
                  />
                  
                  <h3 className="text-sm font-black text-slate-900 hover:text-primary cursor-pointer" onClick={() => {
                    if (currentUser) {
                      setProfileUser(currentUser);
                      setActiveTab("profile");
                    }
                  }}>{currentUser?.name}</h3>
                  <p className="text-caption text-slate-400 font-bold mt-0.5">{currentUser?.title}</p>
                  <p className="text-xs text-slate-500 mt-1 flex items-center justify-center gap-1 font-bold">
                    <MapPin className="w-3 h-3 text-primary" />
                    {currentUser?.city}
                  </p>

                  <div className="w-full border-t border-slate-100 mt-4 pt-3.5 space-y-2 text-right text-xs">
                    <button
                      type="button"
                      onClick={() => setActiveTab("inbox")}
                      className="w-full flex justify-between items-center text-xs text-slate-500 font-bold rounded-lg -mx-1 px-1 py-1 hover:bg-slate-50 cursor-pointer"
                    >
                      <span>درخواست‌های معلق:</span>
                      <span className="text-primary">{toPersianDigits(pendingCount)} مورد</span>
                    </button>
                    
                    {currentUser && currentUser.role === "artist" && artistBalance ? (
                      <>
                        <div className="flex justify-between items-center text-xs text-slate-400 font-bold">
                          <span>امتیاز رضایت مشتری:</span>
                          <span className="text-amber-600 flex items-center gap-0.5 font-bold">
                            <Star className="w-3 h-3 fill-amber-400 stroke-amber-400" />
                            {toPersianDigits(currentUser.rating || 5)} از ۵
                          </span>
                        </div>
                        
                        <div className="border-t border-dashed border-slate-100 my-2 pt-2 space-y-1.5">
                          <div className="flex justify-between items-center text-caption font-bold">
                            <span className="text-slate-400">کل کارکرد من:</span>
                            <span className="text-slate-700">{formatToman(artistBalance.totalGeneratedIncome)}</span>
                          </div>
                          <div className="flex justify-between items-center text-caption font-bold">
                            <span className="text-slate-400">دریافتی کل:</span>
                            <span className="text-slate-700">{formatToman(artistBalance.totalPaidOut)}</span>
                          </div>
                          <div className="flex justify-between items-center text-caption font-bold">
                            <span className="text-slate-400">مانده معین من:</span>
                            <span className={artistBalance.netBalance > 0 ? "text-emerald-600 font-black" : artistBalance.netBalance < 0 ? "text-red-500 font-black" : "text-slate-500 font-black"}>
                              {artistBalance.netBalance > 0 
                                ? `بستانکار: ${formatToman(artistBalance.netBalance)}` 
                                : artistBalance.netBalance < 0 
                                ? `بدهکار: ${formatToman(Math.abs(artistBalance.netBalance))}` 
                                : "۰ ت"}
                            </span>
                          </div>
                        </div>
                      </>
                    ) : currentUser && currentUser.role === "artist" && currentUser.rating && (
                      <div className="flex justify-between items-center text-xs text-slate-400 font-bold">
                        <span>امتیاز رضایت مشتری:</span>
                        <span className="text-amber-600 flex items-center gap-0.5 font-bold">
                          <Star className="w-3 h-3 fill-amber-400 stroke-amber-400" />
                          {toPersianDigits(currentUser.rating)} از ۵
                        </span>
                      </div>
                    )}

                    {currentUser && currentUser.role === "manager" && currentUser.salonName && (
                      <div className="bg-slate-50 rounded-lg p-2 mt-2 border border-slate-100">
                        <p className="text-caption text-primary font-bold">مدیر فنی مجموعه:</p>
                        <p className="text-caption text-slate-700 font-bold truncate mt-0.5">{currentUser.salonName}</p>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* AI assistant: a text link, shown only while the assistant can answer */}
            {assistantAvailable && (
            <section className="space-y-1.5 pb-5 border-b border-slate-200">
              <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                <Sparkles className="w-4 h-4 text-primary" aria-hidden />
                دستیار هوشمند
              </h2>
              <p className="text-xs text-slate-500">
                {currentUser?.role === "manager"
                  ? "تحلیل نوبت‌ها، بار کاری آرتیست‌ها و برآورد سود سالن."
                  : "مدل ناخن یا رنگ موی دلخواهتان را بگویید تا آرتیست مناسب را پیدا کند."}
              </p>
              <button
                type="button"
                onClick={() => setActiveTab("assistant")}
                className="inline-flex items-center min-h-11 text-xs font-bold text-primary hover:text-primary-hover cursor-pointer"
              >
                شروع گفتگو ←
              </button>
            </section>
            )}

            <section className="space-y-3">
              <h2 className="text-sm font-bold text-slate-900">لجندین در یک نگاه</h2>
              <dl className="space-y-2 text-xs">
                {[
                  ["آرتیست‌های عضو", `${toPersianDigits((allUsers || []).filter(u => u.role === "artist").length)} نفر`],
                  ["سالن‌ها", `${toPersianDigits((allUsers || []).filter(u => u.role === "manager").length)} سالن`],
                  ["پست‌های انجمن", `${toPersianDigits((posts || []).length)} پست`],
                ].map(([k, v]) => (
                  <div key={k} className="flex justify-between">
                    <dt className="text-slate-500">{k}</dt>
                    <dd className="font-bold text-slate-900">{v}</dd>
                  </div>
                ))}
              </dl>
            </section>
          </aside>
          )}

          {/* MAIN TAB CONTENT AREA */}
          <section className={`min-w-0 space-y-6 ${showSidebar ? "lg:col-span-3" : ""}`}>
            <Suspense fallback={<ScreenSkeleton />}>
            <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={activeTab}
              initial={reduceMotion ? false : { opacity: 0, x: -12 }}
              animate={{ opacity: 1, x: 0 }}
              exit={reduceMotion ? undefined : { opacity: 0, x: 12 }}
              transition={{ duration: reduceMotion ? 0 : 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="space-y-6"
            >
            {activeTab === "feed" && (
              currentUser?.role === "artist" ? (
                <ArtistHomeFeed
                  currentUser={effectiveUser}
                  posts={posts}
                  onUpdatePosts={setPosts}
                  allUsers={allUsers}
                  onSelectUser={(user) => {
                    setProfileUser(user);
                    setActiveTab("profile");
                  }}
                  colleagueMessages={colleagueMessages}
                  onChangeTab={setActiveTab}
                />
              ) : currentUser?.role === "client" || isGuest ? (
                <SalonDiscoveryView
                  currentUser={effectiveUser}
                  allUsers={allUsers}
                  onSelectSalon={(salonManager) => {
                    setProfileUser(salonManager);
                    setActiveTab("profile");
                  }}
                />
              ) : (
                <CommunityFeed
                  currentUser={effectiveUser}
                  posts={posts}
                  onUpdatePosts={setPosts}
                  allUsers={allUsers}
                  onSelectUser={(user) => {
                    setProfileUser(user);
                    setActiveTab("profile");
                  }}
                  colleagueMessages={colleagueMessages}
                />
              )
            )}

            {activeTab === "community" && (
              <CommunityFeed
                currentUser={effectiveUser}
                posts={posts}
                onUpdatePosts={setPosts}
                allUsers={allUsers}
                onSelectUser={(user) => {
                  setProfileUser(user);
                  setActiveTab("profile");
                }}
                colleagueMessages={colleagueMessages}
              />
            )}

            {activeTab === "hiring" && (
              currentUser?.role === "client" && !currentUser?.isVip ? (
                <div className="bg-white border border-slate-200 rounded-3xl p-10 text-center max-w-xl mx-auto my-8 space-y-6 shadow-sm animate-fade-in">
                  <div className="w-16 h-16 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto shadow-inner border border-amber-200">
                    <Award className="w-8 h-8" />
                  </div>
                  <div className="space-y-2">
                    <h3 className="text-base font-black text-slate-900">بخش استخدام و فرصت‌های شغلی</h3>
                    <p className="text-xs text-slate-600 leading-relaxed font-medium max-w-md mx-auto">
                      تب «بازار استخدام و فرصت‌ها» برای مشتریان عادی غیرفعال و مخفی است. این بخش اکنون مختص آرتیست‌ها، مدیران سالن و مشتریان دارای اشتراک ویژه VIP است.
                    </p>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-3 justify-center pt-2">
                    <VipCheckoutButton label="خرید اشتراک ماهانه VIP" />
                    <button
                      onClick={() => setActiveTab("leaderboard")}
                      className="bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold px-6 py-3 rounded-xl text-xs transition-all cursor-pointer"
                    >
                      کاوش آرتیست‌ها و رزرو نوبت
                    </button>
                  </div>
                </div>
              ) : (
                <HiringMarketplace
                  currentUser={effectiveUser}
                  allUsers={allUsers}
                  onUpdateUsers={handleUpdateUsersList}
                  hiringOffers={hiringOffers}
                  onAddHiringOffer={(newOffer) => setHiringOffers([newOffer, ...hiringOffers])}
                />
              )
            )}

            {activeTab === "leaderboard" && (
              <Leaderboard
                allUsers={allUsers}
                onSelectArtist={(artist) => {
                  setProfileUser(artist);
                  setActiveTab("profile");
                }}
                onChangeTab={(tab) => setActiveTab(tab as any)}
              />
            )}

            {activeTab === "assistant" && (
              currentUser?.role === "client" && !currentUser?.isVip ? (
                <div className="bg-gradient-to-br from-slate-900 via-slate-950 to-[#0f172a] border border-amber-500/30 rounded-3xl p-10 text-center max-w-xl mx-auto my-8 space-y-6 shadow-xl animate-fade-in text-white">
                  <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-amber-500 to-yellow-400 text-slate-950 flex items-center justify-center mx-auto shadow-lg">
                    <Sparkles className="w-8 h-8" />
                  </div>
                  <div className="space-y-2">
                    <span className="bg-amber-400/10 text-amber-300 border border-amber-400/30 text-xs font-bold px-3 py-1 rounded-full uppercase tracking-wider">
                      پرمیوم لجندین (VIP Only)
                    </span>
                    <h3 className="text-base font-black text-white mt-2">محدودسازی مشاور هوشمند (AI Agent)</h3>
                    <p className="text-xs text-slate-300 leading-relaxed font-medium max-w-md mx-auto">
                      دسترسی به مشاور هوشمند AI برای مشتریان عادی قفل شده و مختص اعضای VIP و مدیران/آرتیست‌ها است. برای دریافت تحلیل چهره، پیشنهاد استایل مو و مشاوره تخصصی زیبایی، حساب خود را ارتقا دهید.
                    </p>
                  </div>
                  <VipCheckoutButton label="خرید اشتراک ماهانه VIP" className="w-full sm:w-auto" />
                </div>
              ) : (
                <AIAssistant
                  currentUser={effectiveUser}
                  allUsers={allUsers}
                  clientRequests={clientRequests}
                />
              )
            )}

            {activeTab === "inbox" && (
              isGuest ? (
                <GuestViewPlaceholder 
                  title="صندوق درخواست‌ها و پیام‌ها" 
                  description="برای ارسال پیام، مدیریت درخواست‌های نوبت‌دهی سالن و پیشنهادهای کاریابی، لطفاً ابتدا وارد حساب کاربری خود شوید."
                  icon={Inbox}
                />
              ) : (
                <RequestsInbox
                  currentUser={effectiveUser}
                  hiringOffers={hiringOffers}
                  onUpdateHiringOffers={setHiringOffers}
                  clientRequests={clientRequests}
                  onUpdateClientRequests={setClientRequests}
                  leaveRequests={leaveRequests}
                  onUpdateLeaveRequests={setLeaveRequests}
                  jobApplications={jobApplications}
                  allUsers={allUsers}
                  onUpdateUsersList={handleUpdateUsersList}
                  onMessageRead={markMessageRead}
                  colleagueMessages={colleagueMessages}
                />
              )
            )}

            {activeTab === "discount" && (
              <DiscountServices
                slots={discountedSlots}
                artists={(allUsers || []).filter(u => u.role === "artist")}
                salons={(allUsers || []).filter(u => u.role === "manager")}
                currentUserId={effectiveUser.id}
                onSelectArtist={(artist) => {
                  setProfileUser(artist);
                  setActiveTab("profile");
                }}
                triggerToast={(msg) => toast(msg)}
                onClaim={async (slotId) => {
                  if (isGuest) {
                    toast("برای رزرو نوبت تخفیف‌دار ابتدا وارد حساب کاربری خود شوید.");
                    return;
                  }
                  // One request: the server claims the slot and books it together,
                  // or does neither (e.g. the time was taken meanwhile).
                  try {
                    await serverAction(`/api/discounted-slots/${encodeURIComponent(slotId)}/claim`);
                  } catch (err) {
                    toast((err as Error).message);
                    return;
                  }
                  toast("درخواست رزرو نوبت تخفیف‌دار با موفقیت ثبت شد و برای تایید به متخصص مربوطه ارسال گردید.");
                }}
              />
            )}

            {activeTab === "profile" && (
              (isGuest && profileUser.id === "guest") ? (
                <GuestViewPlaceholder 
                  title="رزومه و پروفایل من" 
                  description="جهت ایجاد رزومه حرفه‌ای، ثبت مهارت‌ها، درج گواهی‌نامه‌ها و دریافت پیشنهادات استخدامی ابتدا باید حساب کاربری بسازید."
                  icon={UserCircle}
                />
              ) : (
                <UserProfile
                  currentUser={effectiveUser}
                  onRequireAuth={(reason) => { setAuthActionWarning(reason); setIsAuthModalOpen(true); }}
                  profileUser={profileUser}
                  onUpdateCurrentUser={handleUpdateCurrentUser}
                  onUpdateUsersList={handleUpdateUsersList}
                  allUsers={allUsers}
                  posts={posts}
                  onUpdatePosts={setPosts}
                  transactions={transactions}
                  onUpdateTransactions={setTransactions}
                  hiringOffers={hiringOffers}
                  onUpdateHiringOffers={setHiringOffers}
                  clientRequests={clientRequests}
                  bookedSlots={bookedSlots}
                  colleagueMessages={colleagueMessages}
                  onUpdateClientRequests={setClientRequests}
                  leaveRequests={leaveRequests}
                  onUpdateLeaveRequests={setLeaveRequests}
                  jobApplications={jobApplications}
                  onMessageRead={markMessageRead}
                  onSelectUser={(user) => {
                    setProfileUser(user);
                    setActiveTab("profile");
                  }}
                />
              )
            )}

            {activeTab === "staff" && (
              currentUser?.role === "manager" ? (
                <StaffManagement
                  currentUser={effectiveUser}
                  allUsers={allUsers}
                  onUpdateUsers={handleUpdateUsersList}
                  transactions={transactions}
                  onUpdateTransactions={setTransactions}
                  leaveRequests={leaveRequests}
                  onUpdateLeaveRequests={setLeaveRequests}
                  clientRequests={clientRequests}
                />
              ) : (
                <div className="text-center py-12 bg-white rounded-2xl border border-slate-200">
                  <p className="text-sm font-bold text-slate-500">شما دسترسی به این بخش را ندارید.</p>
                </div>
              )
            )}

            {activeTab === "crm" && (
              currentUser?.role === "manager" ? (
                <CRMDashboard currentUser={currentUser} />
              ) : (
                <div className="text-center py-12 bg-white rounded-2xl border border-slate-200">
                  <p className="text-sm font-bold text-slate-500">این بخش فقط برای مدیران سالن در دسترس است.</p>
                </div>
              )
            )}

            {activeTab === "finance" && (
              currentUser?.role === "manager" ? (
                <FinanceDashboard
                  salonId={currentUser.id}
                  transactions={transactions}
                  onUpdateTransactions={setTransactions}
                  allUsers={allUsers}
                />
              ) : currentUser?.role === "artist" ? (
                <MyEarnings
                  currentUser={currentUser}
                  transactions={transactions}
                  onUpdateTransactions={setTransactions}
                />
              ) : (
                <div className="text-center py-12 bg-white rounded-2xl border border-slate-200">
                  <p className="text-sm font-bold text-slate-500">شما دسترسی به بخش حسابداری سالن را ندارید.</p>
                </div>
              )
            )}
            </motion.div>
            </AnimatePresence>
            </Suspense>
          </section>

        </div>
      </main>

      {!isGuest && currentUser && (
        <BottomNav
          role={currentUser.role as any}
          activeTab={activeTab}
          ownProfileActive={profileUser.id === effectiveUser.id}
          inboxCount={pendingCount}
          onNavigate={navigateTo}
          assistantAvailable={assistantAvailable}
        />
      )}

      {/* ========================================================= */}
      {/* BEAUTIFUL AUTHENTICATION MODAL (Popup AuthPage) */}
      {/* ========================================================= */}
      {isAuthModalOpen && (
        <DialogShell onClose={() => setIsAuthModalOpen(false)} label="ورود یا ساخت حساب" className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-slate-900/50 text-right">
          <div className="relative bg-white rounded-t-2xl sm:rounded-2xl w-full sm:max-w-md overflow-hidden shadow-2xl max-h-[92dvh] flex flex-col">
            
            <div className="px-5 pt-5 pb-3 flex items-start justify-between gap-3 border-b border-slate-100">
              <div className="space-y-1 text-right">
                <h2 className="text-base font-bold text-slate-900">ورود یا ساخت حساب</h2>
                <p className="text-xs text-slate-500">{authActionWarning || "با شماره موبایل وارد شوید؛ کد تأیید پیامک می‌شود."}</p>
              </div>
              <button
                type="button"
                aria-label="بستن"
                onClick={() => { setIsAuthModalOpen(false); setAuthActionWarning(null); }}
                className="w-9 h-9 rounded-full hover:bg-slate-100 text-slate-500 flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body / Auth Scrollable area */}
            <div className="flex-1 overflow-y-auto overscroll-contain pb-safe">
              <Suspense fallback={<div className="p-6"><ScreenSkeleton /></div>}>
              <AuthPage 
                allUsers={allUsers}
                onLoginSuccess={(user) => {
                  handleLoginSuccess(user);
                  setIsAuthModalOpen(false);
                  setAuthActionWarning(null);
                }}
                onRegisterSuccess={(updatedUsersList, loggedInUser) => {
                  handleRegisterSuccess(updatedUsersList, loggedInUser);
                  setIsAuthModalOpen(false);
                  setAuthActionWarning(null);
                }}
              />
              </Suspense>
            </div>

          </div>
        </DialogShell>
      )}

      {/* Beautiful, iframe-safe Custom App Confirmation Modal */}
      <FeedbackHost />

    </div>
  );
}
