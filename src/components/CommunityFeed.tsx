import React, { useState } from "react";
import { DialogShell } from "./ui/Modal";
import { Post, Comment, User, UserRole, ColleagueMessage } from "../types";
import { MessageSquare, Heart, Send, Tag, Image, Sparkles, AlertCircle, Compass, Scissors, Layers, MapPin, Briefcase, Award, ShieldCheck, Star, Users, Phone, Calendar, ArrowLeft, Mail, Upload, Droplets, Hand, Eye, Brush, PenTool, Zap, User as UserIcon, Footprints } from "lucide-react";
import { SERVICE_CATALOG, artistInCategory, type CatalogCategory } from "../serviceCatalog";
import { toPersianDigits, getCurrentJalaliDateString, formatRelativeTime } from "../utils/shamsi";
import { serverAction } from "../utils/api";
import { toast } from "./ui/feedback";

interface CommunityFeedProps {
  currentUser: User;
  posts: Post[];
  onUpdatePosts: (updatedPosts: Post[]) => void;
  allUsers: User[];
  onSelectUser?: (user: User) => void;
  colleagueMessages: ColleagueMessage[];
}

const PRESET_POST_IMAGES = [
  "/images/stock/photo-1562322140-8baeececf3df.jpg",
  "/images/stock/photo-1604654894611-6973b376cbde.jpg",
  "/images/stock/photo-1522337360788-8b13dee7a37e.jpg",
  "/images/stock/photo-1600607687920-4e2a09cf159d.jpg"
];

const TAG_TRANSLATIONS: Record<string, string> = {
  "تجربه": "تجربه و نمونه کار",
  "استخدام": "فرصت شغلی و استخدام",
  "ترند": "ترندهای زیبایی",
  "آموزش": "نکته آموزشی"
};

const TAG_COLORS: Record<string, string> = {
  "تجربه": "bg-primary-soft text-primary-hover border-primary-soft",
  "استخدام": "bg-amber-50 text-amber-700 border-amber-100",
  "ترند": "bg-emerald-50 text-emerald-700 border-emerald-100",
  "آموزش": "bg-violet-50 text-violet-700 border-violet-100"
};

// Skill categories for the Skills sub-tab: the service catalogue's main
// categories (src/serviceCatalog.ts), each listing its sub-groups.
const CATEGORY_ICONS: Record<CatalogCategory["icon"], React.ComponentType<{ className?: string }>> = {
  Scissors, Droplets, Hand, Eye, Brush, PenTool, Zap, User: UserIcon, Footprints,
};
const BEAUTY_CATEGORIES = SERVICE_CATALOG.map(c => ({
  id: c.id,
  title: c.name,
  icon: CATEGORY_ICONS[c.icon],
  desc: c.groups.map(gr => gr.name).join("، "),
  category: c,
}));

export default function CommunityFeed({ currentUser, posts = [], onUpdatePosts, allUsers = [], onSelectUser, colleagueMessages = [] }: CommunityFeedProps) {
  const handleImageBrowse = (e: React.ChangeEvent<HTMLInputElement>, callback: (base64: string) => void) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast("لطفاً فقط فایل‌های تصویری انتخاب کنید.");
      return;
    }
    const reader = new FileReader();
    reader.onload = (event) => {
      if (event.target?.result) {
        callback(event.target.result as string);
      }
    };
    reader.readAsDataURL(file);
  };

  const [subTab, setSubTab] = useState<"all" | "salons" | "skills">("all");

  React.useEffect(() => {
    if (currentUser?.role === "client") {
      setSubTab("all");
    }
  }, [currentUser?.role]);
  const [selectedSkillCategory, setSelectedSkillCategory] = useState<string>(SERVICE_CATALOG[0].id);

  // Message compose modal states
  const [activeMessageRecipient, setActiveMessageRecipient] = useState<User | null>(null);
  const [msgSubject, setMsgSubject] = useState("");
  const [msgBody, setMsgBody] = useState("");

  const [newPostText, setNewPostText] = useState("");
  // Progressive disclosure: the composer is one line until the user starts a post.
  const [composerActive, setComposerActive] = useState(false);
  const [selectedTag, setSelectedTag] = useState("تجربه");
  const [postImageUrl, setPostImageUrl] = useState("");
  const [showImageSelector, setShowImageSelector] = useState(false);
  const [commentInputs, setCommentInputs] = useState<Record<string, string>>({});
  const [expandedComments, setExpandedComments] = useState<Record<string, boolean>>({});

  const toggleComments = (postId: string) => {
    setExpandedComments(prev => ({
      ...prev,
      [postId]: !prev[postId]
    }));
  };

  // Calculate profile strength for embedded leaderboard ranking
  const calculateProfileStrength = (user: User): number => {
    let score = 20; 
    if (user.avatar && !user.avatar.includes("default")) score += 15;
    if (user.bio && user.bio.length > 10) score += 15;
    if (user.skills && user.skills.length > 0) score += 15;
    if (user.portfolio && user.portfolio.length >= 3) score += 15;
    if (user.certifications && user.certifications.length > 0) score += 10;
    score += 10; // verified phone: every account is created through phone OTP, and the number itself is private
    return Math.min(score, 100);
  };

  // Rank artists by star rating + profile strength
  const topArtists = React.useMemo(() => {
    return (allUsers || [])
      .filter(u => u.role === "artist")
      .map(u => {
        const strength = calculateProfileStrength(u);
        const rating = u.rating || 4.0;
        const score = strength * 0.55 + rating * 20 * 0.45;
        return { ...u, strength, score };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 5); // top 5
  }, [allUsers]);

  // Salon managers list for the "Salons Legendin" tab
  const salonsList = React.useMemo(() => {
    return (allUsers || []).filter(u => u.role === "manager" && u.salonName);
  }, [allUsers]);

  // Handle Quick Job Apply notification
  const [showToast, setShowToast] = useState<string | null>(null);
  const triggerToast = (msg: string) => {
    setShowToast(msg);
    setTimeout(() => setShowToast(null), 3500);
  };

  const handleCreatePost = (e: React.FormEvent) => {
    e.preventDefault();
    if (currentUser.id === "guest") {
      toast("کاربر گرامی، برای انتشار پست جدید ابتدا باید وارد حساب کاربری خود شوید یا ثبت‌نام کنید.");
      return;
    }
    if (!newPostText.trim()) return;

    const newPost: Post = {
      id: "post-" + Math.random().toString(36).substr(2, 9),
      authorId: currentUser.id,
      authorName: currentUser.name,
      authorRole: currentUser.role,
      authorAvatar: currentUser.avatar,
      content: newPostText,
      image: postImageUrl || undefined,
      tag: selectedTag,
      createdAt: new Date().toISOString(),
      likesCount: 0,
      likedBy: [],
      comments: []
    };

    onUpdatePosts([newPost, ...posts]);
    setNewPostText("");
    setComposerActive(false);
    setPostImageUrl("");
    setShowImageSelector(false);
    triggerToast("پست شما با موفقیت در خوراک همگانی منتشر شد! ✨");
  };

  // Sent to the server so the other salon actually receives it.
  const handleSendColleagueMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeMessageRecipient) return;
    if (!msgSubject.trim() || !msgBody.trim()) {
      toast("لطفاً موضوع و متن پیام را وارد کنید.");
      return;
    }

    try {
      await serverAction("/api/colleague-messages", {
        receiverId: activeMessageRecipient.id,
        subject: msgSubject.trim(),
        body: msgBody.trim()
      });
    } catch (err) {
      toast((err as Error).message);
      return;
    }
    setActiveMessageRecipient(null);
    setMsgSubject("");
    setMsgBody("");
    triggerToast(`پیام داخلی شما با موفقیت برای مدیریت سالن (${activeMessageRecipient.name}) ارسال شد! 📬`);
  };

  const handleLikePost = (postId: string) => {
    if (currentUser.id === "guest") {
      toast("کاربر گرامی، برای لایک کردن پست‌ها ابتدا باید وارد حساب کاربری خود شوید یا ثبت‌نام کنید.");
      return;
    }
    const updated = (posts || []).map(p => {
      if (p.id === postId) {
        const likedList = p.likedBy || [];
        const isLiked = likedList.includes(currentUser.id);
        const likedBy = isLiked 
          ? likedList.filter(id => id !== currentUser.id)
          : [...likedList, currentUser.id];
        return {
          ...p,
          likedBy,
          likesCount: likedBy.length
        };
      }
      return p;
    });
    onUpdatePosts(updated);
  };

  const handleAddComment = (postId: string, e: React.FormEvent) => {
    e.preventDefault();
    if (currentUser.id === "guest") {
      toast("کاربر گرامی، برای ثبت نظر ابتدا باید وارد حساب کاربری خود شوید یا ثبت‌نام کنید.");
      return;
    }
    const text = commentInputs[postId] || "";
    if (!text.trim()) return;

    const updated = posts.map(p => {
      if (p.id === postId) {
        const newComment: Comment = {
          id: "comment-" + Math.random().toString(36).substr(2, 9),
          authorId: currentUser.id,
          authorName: currentUser.name,
          authorAvatar: currentUser.avatar,
          authorRole: currentUser.role,
          content: text,
          createdAt: new Date().toISOString(),
          likesCount: 0,
          likedBy: []
        };
        return {
          ...p,
          comments: [...p.comments, newComment]
        };
      }
      return p;
    });

    onUpdatePosts(updated);
    setCommentInputs({ ...commentInputs, [postId]: "" });
  };

  const handleLikeComment = (postId: string, commentId: string) => {
    if (currentUser.id === "guest") {
      toast("کاربر گرامی، برای لایک کردن دیدگاه‌ها ابتدا باید وارد حساب کاربری خود شوید یا ثبت‌نام کنید.");
      return;
    }
    const updated = (posts || []).map(p => {
      if (p.id === postId) {
        const comments = (p.comments || []).map(c => {
          if (c.id === commentId) {
            const likedList = c.likedBy || [];
            const isLiked = likedList.includes(currentUser.id);
            const likedBy = isLiked 
              ? likedList.filter(id => id !== currentUser.id)
              : [...likedList, currentUser.id];
            return {
              ...c,
              likedBy,
              likesCount: likedBy.length
            };
          }
          return c;
        });
        return { ...p, comments };
      }
      return p;
    });
    onUpdatePosts(updated);
  };

  const getRoleBadge = (role?: UserRole | string) => {
    switch (role) {
      case "manager":
        return { label: "مدیر سالن", color: "text-violet-700 bg-violet-50 border-violet-100" };
      case "artist":
        return { label: "آرتیست متخصص", color: "text-emerald-700 bg-emerald-50 border-emerald-100" };
      case "client":
      default:
        return { label: "عضو جامعه", color: "text-primary-hover bg-primary-soft border-primary-soft" };
    }
  };

  // Filter artists that have a skill belonging to the selected category
  const artistsBySkillCategory = React.useMemo(() => {
    return (allUsers || []).filter(u => {
      if (u.role !== "artist") return false;
      const category = SERVICE_CATALOG.find(c => c.id === selectedSkillCategory);
      return category ? artistInCategory(u, category) : false;
    });
  }, [allUsers, selectedSkillCategory]);

  return (
    <div className="space-y-6 text-right" dir="rtl">
      <h1 className="sr-only">انجمن تخصصی زیبایی</h1>

      {/* Toast Notification */}
      {showToast && (
        <div className="fixed bottom-6 left-6 right-6 md:left-auto md:w-96 z-50 bg-slate-900 text-white px-4 py-3 rounded-2xl shadow-xl border border-slate-700 flex items-center gap-3 animate-toast-in">
          <Sparkles className="w-5 h-5 text-amber-400 shrink-0" />
          <p className="text-xs font-bold leading-relaxed">{showToast}</p>
        </div>
      )}

      {/* Sub Category Selector */}
      {currentUser?.role !== "client" && (
        <div className="flex flex-wrap sm:flex-nowrap border border-slate-100 bg-white p-1 sm:p-1.5 rounded-2xl gap-1 sm:gap-1.5 shadow-xs">
          {[
            { id: "all" as const, label: "انجمن زیبایی", icon: Compass },
            { id: "salons" as const, label: "سالن‌ها", icon: Briefcase },
            { id: "skills" as const, label: "آرتیست‌ها", icon: Scissors },
          ].map((item) => {
          const IconComponent = item.icon;
          const active = subTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setSubTab(item.id)}
              className={`flex-1 min-w-[90px] text-center py-2.5 sm:py-3 px-1.5 rounded-xl text-xs sm:text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-1 sm:gap-1.5 truncate ${
                active
                  ? "bg-primary text-white shadow-xs font-bold"
                  : "text-slate-500 hover:text-slate-800 hover:bg-slate-50"
              }`}
            >
              <IconComponent className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
        </div>
      )}

      {/* ----------------- SUB-TAB 1: ALL SECTION ----------------- */}
      {subTab === "all" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          {/* Right Column: Forum Feed (2/3 width) */}
          <div className="lg:col-span-2 space-y-6">
            {/* Create Post Card */}
            {currentUser.id !== "guest" && (
              <div className="bg-white border border-slate-100 rounded-2xl p-3.5 sm:p-5 shadow-sm min-w-0">
                <div className="flex gap-2.5 sm:gap-3.5 items-start min-w-0">
                  <img loading="lazy" decoding="async"
                    src={currentUser.avatar}
                    alt={currentUser.name}
                    className="w-9 h-9 sm:w-11 sm:h-11 rounded-full object-cover border border-slate-100 shrink-0"
                  />
                  <form onSubmit={handleCreatePost} className="flex-1 min-w-0 space-y-4">
                    <textarea
                      value={newPostText}
                      onChange={(e) => setNewPostText(e.target.value)}
                      placeholder={composerActive || newPostText ? `${currentUser.name} عزیز، یک نمونه کار، فرصت شغلی یا تجربه جدید به اشتراک بگذارید...` : "یک پست جدید بنویسید…"}
                      onFocus={() => setComposerActive(true)}
                      aria-label="متن پست جدید"
                      rows={composerActive || newPostText ? 3 : 1}
                      className="w-full text-xs sm:text-sm text-slate-800 placeholder-slate-400 bg-slate-50 border border-slate-200/80 rounded-xl p-3 sm:p-3.5 focus:outline-none focus:border-primary/40 focus:bg-white transition-all resize-none break-words"
                    />

                    {(composerActive || newPostText || postImageUrl) && (<>
                    {/* Attached Image Preview */}
                    {postImageUrl && (
                      <div className="relative rounded-xl overflow-hidden border border-slate-200 aspect-[2/1] max-h-48 group">
                        <img loading="lazy" decoding="async" src={postImageUrl} alt="Attachment" className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={() => setPostImageUrl("")}
                          className="absolute top-2.5 right-2.5 bg-slate-900/80 text-white hover:bg-slate-900 p-1.5 rounded-full transition-all text-xs cursor-pointer"
                        >
                          حذف عکس
                        </button>
                      </div>
                    )}

                    {/* Action Bar */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100">
                      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                        
                        {/* Topic Selector */}
                        <div className="flex items-center gap-1 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 shrink-0">
                          <Tag className="w-3.5 h-3.5 text-slate-400" />
                          <select
                            value={selectedTag}
                            onChange={(e) => setSelectedTag(e.target.value)}
                            className="bg-transparent text-xs text-slate-600 font-bold outline-none cursor-pointer max-w-[110px] sm:max-w-none"
                          >
                            <option value="تجربه">تجربه و نمونه کار</option>
                            <option value="ترند">ترند روز</option>
                            <option value="آموزش">آموزش</option>
                            <option value="استخدام">استخدام</option>
                          </select>
                        </div>

                        {/* Image Attach Button */}
                        <button
                          type="button"
                          onClick={() => setShowImageSelector(!showImageSelector)}
                          className="flex items-center gap-1 text-slate-500 hover:text-primary hover:bg-slate-50 rounded-lg px-2.5 sm:px-3 py-1.5 text-xs font-bold transition-all cursor-pointer shrink-0"
                        >
                          <Image className="w-4 h-4 shrink-0" />
                          <span>تصویر پیش‌فرض</span>
                        </button>

                        <label className="flex items-center gap-1 text-slate-500 hover:text-primary hover:bg-slate-50 rounded-lg px-2.5 sm:px-3 py-1.5 text-xs font-bold transition-all cursor-pointer shrink-0">
                          <Upload className="w-4 h-4 shrink-0" />
                          <span>بارگذاری تصویر</span>
                          <input
                            type="file"
                            accept="image/*"
                            onChange={(e) => handleImageBrowse(e, setPostImageUrl)}
                            className="hidden"
                          />
                        </label>

                      </div>

                      <button
                        type="submit"
                        disabled={!newPostText.trim()}
                        className="bg-primary hover:bg-primary-hover disabled:opacity-50 text-white text-xs font-bold px-4 py-2 rounded-xl flex items-center justify-center gap-1.5 transition-all shadow-sm cursor-pointer w-full sm:w-auto shrink-0"
                      >
                        <Send className="w-3.5 h-3.5" />
                        انتشار پست
                      </button>
                    </div>

                    {/* Quick Image Selector */}
                    {showImageSelector && (
                      <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                        <p className="text-xs text-slate-400 font-bold">انتخاب یکی از پروژه‌های زیبایی پیش‌فرض:</p>
                        <div className="grid grid-cols-4 gap-2">
                          {PRESET_POST_IMAGES.map((url, i) => (
                            <button
                              key={i}
                              type="button"
                              onClick={() => {
                                setPostImageUrl(url);
                                setShowImageSelector(false);
                              }}
                              className="aspect-square rounded-lg overflow-hidden border-2 border-transparent hover:border-primary transition-all cursor-pointer"
                            >
                              <img loading="lazy" decoding="async" src={url} alt={`Preset ${i}`} className="w-full h-full object-cover" />
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    </>)}
                  </form>
                </div>
              </div>
            )}

            {/* Posts List */}
            <div className="space-y-3.5 sm:space-y-4">
              {posts.map((post) => {
                const badge = getRoleBadge(post.authorRole);
                const isLikedByMe = post.likedBy.includes(currentUser.id);
                const isExpanded = expandedComments[post.id];

                return (
                  <div key={post.id} className="bg-white border border-slate-100 rounded-2xl p-3 sm:p-4 shadow-sm space-y-3 animate-fade-in min-w-0">
                    
                    {/* Post Header */}
                    <div className="flex flex-wrap items-start sm:items-center justify-between gap-2">
                      <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1">
                        <img loading="lazy" decoding="async"
                          src={post.authorAvatar}
                          alt={post.authorName}
                          onClick={() => {
                            const author = allUsers.find(u => u.id === post.authorId);
                            if (author && onSelectUser) onSelectUser(author);
                          }}
                          className="w-8 h-8 sm:w-10 sm:h-10 rounded-full object-cover border border-slate-100 cursor-pointer hover:ring-2 hover:ring-primary/25 transition-all shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1 sm:gap-1.5">
                            <h2 
                              onClick={() => {
                                const author = allUsers.find(u => u.id === post.authorId);
                                if (author && onSelectUser) onSelectUser(author);
                              }}
                              className="text-xs sm:text-sm font-bold text-slate-900 cursor-pointer hover:text-primary transition-colors truncate max-w-full"
                            >
                              {post.authorName}
                            </h2>
                            <span className={`text-caption sm:text-caption px-1.5 py-0.5 rounded-full font-bold border shrink-0 ${badge.color}`}>
                              {badge.label}
                            </span>
                          </div>
                          <p className="text-caption sm:text-caption text-slate-400 mt-0.5">{formatRelativeTime(post.createdAt)}</p>
                        </div>
                      </div>

                      {post.tag && (
                        <span className={`text-caption sm:text-caption font-bold px-2 py-0.5 rounded-lg border shrink-0 ${TAG_COLORS[post.tag] || "bg-slate-50 text-slate-600"}`}>
                          {TAG_TRANSLATIONS[post.tag] || post.tag}
                        </span>
                      )}
                    </div>

                    {/* Post Content */}
                    <p className="text-xs sm:text-xs text-slate-700 leading-relaxed whitespace-pre-line break-words">{post.content}</p>

                    {/* Post Image */}
                    {post.image && (
                      <div className="rounded-xl overflow-hidden border border-slate-100 max-h-72">
                        <img loading="lazy" decoding="async" src={post.image} alt="Post Attachment" className="w-full h-full object-cover" />
                      </div>
                    )}

                    {/* Like & Comments Summary Stats */}
                    <div className="flex items-center justify-between text-xs text-slate-400 font-bold border-y border-slate-50 py-2 px-1">
                      <span className="flex items-center gap-1">
                        <Heart className="w-3.5 h-3.5 text-red-500 fill-red-500/20" />
                        {toPersianDigits(post.likesCount)} پسند
                      </span>
                      <span>
                        {toPersianDigits(post.comments.length)} دیدگاه
                      </span>
                    </div>

                    {/* Action Buttons */}
                    <div className="flex flex-wrap items-center gap-2 sm:gap-4 text-xs font-bold text-slate-600 px-1">
                      <button
                        onClick={() => handleLikePost(post.id)}
                        className={`flex items-center gap-1.5 py-1 px-2.5 rounded-lg transition-all cursor-pointer ${
                          isLikedByMe 
                            ? "text-red-600 bg-red-50" 
                            : "hover:text-red-600 hover:bg-slate-50"
                        }`}
                      >
                        <Heart className={`w-4 h-4 ${isLikedByMe ? "fill-red-600" : ""}`} />
                        {isLikedByMe ? "پسندیدم" : "پسندیدن"}
                      </button>

                      <button
                        type="button"
                        onClick={() => toggleComments(post.id)}
                        className={`flex items-center gap-1.5 py-1 px-2.5 rounded-lg transition-all cursor-pointer ${
                          isExpanded ? "text-primary bg-primary/5" : "text-slate-500 hover:text-primary hover:bg-slate-50"
                        }`}
                      >
                        <MessageSquare className="w-4 h-4" />
                        <span>{isExpanded ? "بستن دیدگاه‌ها" : post.comments.length > 0 ? `دیدگاه‌ها (${toPersianDigits(post.comments.length)})` : "دیدگاه بنویسید"}</span>
                      </button>
                    </div>

                    {/* Threaded Comments Section: collapsed until opened */}
                    {isExpanded && (
                    <div className="bg-slate-50/50 rounded-xl p-3.5 space-y-4 border border-slate-100/50">
                      {post.comments.length > 0 ? (
                        <div className="space-y-3.5">
                          {post.comments.map((comment) => {
                            const cBadge = getRoleBadge(comment.authorRole);
                            const isCommentLikedByMe = comment.likedBy.includes(currentUser.id);

                            return (
                              <div key={comment.id} className="flex gap-2.5 text-right items-start group">
                                <img loading="lazy" decoding="async"
                                  src={comment.authorAvatar}
                                  alt={comment.authorName}
                                  onClick={() => {
                                    const author = allUsers.find(u => u.id === comment.authorId);
                                    if (author && onSelectUser) onSelectUser(author);
                                  }}
                                  className="w-8 h-8 rounded-full object-cover shrink-0 border border-slate-100 mt-1 cursor-pointer hover:ring-2 hover:ring-primary/25 transition-all"
                                />
                                <div className="flex-1 min-w-0 bg-white border border-slate-100 rounded-2xl p-3 shadow-2xs">
                                  <div className="flex flex-wrap items-center justify-between gap-1 sm:gap-2">
                                    <div className="flex items-center gap-1 sm:gap-1.5 flex-wrap min-w-0">
                                      <span 
                                        onClick={() => {
                                          const author = allUsers.find(u => u.id === comment.authorId);
                                          if (author && onSelectUser) onSelectUser(author);
                                        }}
                                        className="text-xs sm:text-xs font-bold text-slate-800 cursor-pointer hover:text-primary transition-colors truncate max-w-full"
                                      >
                                        {comment.authorName}
                                      </span>
                                      <span className={`text-caption px-1.5 py-0.2 rounded-full font-bold border shrink-0 ${cBadge.color}`}>
                                        {cBadge.label}
                                      </span>
                                    </div>
                                    <span className="text-caption sm:text-caption text-slate-400 font-bold shrink-0">{formatRelativeTime(comment.createdAt)}</span>
                                  </div>
                                  <p className="text-xs text-slate-600 mt-1.5 leading-relaxed break-words">{comment.content}</p>
                                  
                                  {/* Comment like count & button */}
                                  <div className="flex items-center gap-3 mt-2 pt-2 border-t border-slate-50 justify-between">
                                    <span className="text-caption text-slate-400 font-bold flex items-center gap-0.5">
                                      <Heart className="w-2.5 h-2.5 text-red-500 fill-red-500/20" />
                                      {toPersianDigits(comment.likesCount)} پسند
                                    </span>
                                    
                                    <button
                                      onClick={() => handleLikeComment(post.id, comment.id)}
                                      className={`text-xs font-bold px-2 py-0.5 rounded-md transition-all cursor-pointer ${
                                        isCommentLikedByMe 
                                          ? "text-red-600 bg-red-50" 
                                          : "text-slate-400 hover:text-red-600 hover:bg-slate-100"
                                      }`}
                                    >
                                      {isCommentLikedByMe ? "پسندیده شد" : "پسندیدن"}
                                    </button>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <p className="text-xs text-slate-400 text-center font-bold">اولین نفری باشید که دیدگاهی ثبت می‌کند...</p>
                      )}

                      {/* Add Comment Input Form */}
                      <form 
                        onSubmit={(e) => handleAddComment(post.id, e)}
                        className="flex gap-2 items-center border-t border-slate-200/50 pt-3"
                      >
                        <input
                          type="text"
                          aria-label="متن دیدگاه"
                          autoFocus
                          value={commentInputs[post.id] || ""}
                          onChange={(e) => setCommentInputs({ ...commentInputs, [post.id]: e.target.value })}
                          placeholder="دیدگاه خود را بنویسید..."
                          className="flex-1 bg-white border border-slate-200/80 rounded-xl px-3.5 py-2 text-xs text-slate-700 outline-none focus:border-primary/40 transition-colors"
                        />
                        <button
                          type="submit"
                          disabled={!(commentInputs[post.id] || "").trim()}
                          className="h-10 px-3.5 bg-primary hover:bg-primary-hover disabled:opacity-50 text-white text-xs font-bold rounded-xl transition-colors shrink-0 cursor-pointer flex items-center gap-1.5"
                        >
                          <Send className="w-4 h-4" aria-hidden />
                          ارسال
                        </button>
                      </form>
                    </div>
                    )}

                  </div>
                );
              })}
            </div>
          </div>

          {/* Left Column: Embedded Leaderboard / Legendin Hall of Fame (1/3 width) */}
          <div className="lg:col-span-1 space-y-6 min-w-0">
            {currentUser.role !== "manager" && (
              <div className="bg-white border border-slate-100 rounded-2xl p-3.5 sm:p-5 shadow-sm space-y-4 min-w-0">
                <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
                  <Award className="w-5 h-5 text-primary shrink-0" />
                  <div>
                    <h2 className="text-xs font-bold text-slate-900">صدرنشینان هفته لجندین</h2>
                    <p className="text-caption text-slate-400 font-bold">آرتیست‌های برتر تایید شده جامعه</p>
                  </div>
                </div>

                <div className="divide-y divide-slate-50">
                  {topArtists.map((artist, idx) => {
                    return (
                      <div 
                        key={artist.id} 
                        className="flex items-center justify-between py-3 gap-1 group transition-all"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {/* Rank Badge */}
                          <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold border shrink-0 ${
                            idx === 0 ? "bg-amber-50 text-amber-600 border-amber-200" :
                            idx === 1 ? "bg-slate-50 text-slate-500 border-slate-200" :
                            idx === 2 ? "bg-orange-50 text-orange-600 border-orange-200" :
                            "bg-slate-50/50 text-slate-400 border-slate-100"
                          }`}>
                            {toPersianDigits(idx + 1)}
                          </div>

                          {/* Avatar */}
                          <img loading="lazy" decoding="async"
                            src={artist.avatar}
                            alt={artist.name}
                            onClick={() => {
                              if (onSelectUser) onSelectUser(artist);
                            }}
                            className="w-8 h-8 rounded-xl object-cover border border-slate-100 shrink-0 cursor-pointer hover:ring-2 hover:ring-primary/25 transition-all"
                          />

                          {/* Name and Specialty */}
                          <div className="min-w-0">
                            <h3 
                              onClick={() => {
                                if (onSelectUser) onSelectUser(artist);
                              }}
                              className="text-xs font-bold text-slate-800 hover:text-primary cursor-pointer truncate transition-colors"
                            >
                              {artist.name}
                            </h3>
                            <p className="text-caption text-slate-400 truncate font-bold mt-0.5">{artist.title}</p>
                          </div>
                        </div>

                        {/* Score or view action */}
                        <div className="flex items-center gap-1.5 shrink-0 text-left">
                          <div className="flex items-center gap-0.5 text-amber-500 justify-end">
                            <Star className="w-3.5 h-3.5 fill-amber-400 stroke-amber-400" />
                            <span className="text-xs font-bold text-slate-700">{toPersianDigits(artist.rating || 4.5)}</span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="pt-2 border-t border-slate-100 text-center">
                  <button
                    type="button"
                    onClick={() => {
                      // Trigger custom tab change via onSelectUser if they want, but we can also just let them use the navigation or callback
                      if (onSelectUser && topArtists.length > 0) {
                        onSelectUser(topArtists[0]);
                      }
                    }}
                    className="text-caption font-bold text-primary hover:text-primary-hover flex items-center justify-center gap-1 mx-auto transition-colors cursor-pointer"
                  >
                    <span>مشاهده جزئیات رتبه‌بندی مشاهیر</span>
                    <ArrowLeft className="w-3 h-3" />
                  </button>
                </div>
              </div>
            )}

            {/* A small elegant card for the community rules / values */}
            <div className="bg-gradient-to-br from-primary/5 to-slate-50 border border-primary/15 rounded-2xl p-4 shadow-3xs space-y-2.5">
              <h3 className="text-xs font-bold text-primary-hover flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5" />
                تایید کیفیت و ممیزی هنرمندان
              </h3>
              <p className="text-caption text-slate-500 leading-relaxed font-semibold">
                تمامی اعضای تالار صدرنشینان لجندین، پیشتر سابقه ممیزی کارهای فیزیکی، مهارت‌ها و نظرات مراجعین واقعی خود را تکمیل نموده‌اند.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* ----------------- SUB-TAB 2: SALONS LEGENDIN ----------------- */}
      {subTab === "salons" && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-sm space-y-2">
            <h2 className="text-sm font-extrabold text-slate-950 flex items-center gap-2">
              <Compass className="w-4 h-4 text-primary" />
              تالار سالن‌های مجلل عضو لجندین (Legendin Elite Salons)
            </h2>
            <p className="text-xs text-slate-500">
              با برترین عمارت‌های زیبایی، سالن‌های فوق‌تخصصی و سالن‌های زنجیره‌ای لوکس کشور آشنا شوید و آگهی‌های شغلی فعال آن‌ها را رصد کنید.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {(salonsList || [])
              .filter((manager) => currentUser.role !== "manager" || manager.id !== currentUser.id)
              .map((manager) => (
                <div key={manager.id} className="bg-white border border-slate-100 rounded-2xl overflow-hidden shadow-xs hover:shadow-md transition-all flex flex-col">
                  {/* Cover Image Banner */}
                  <div className="h-24 bg-primary/10 relative">
                    {manager.coverImage ? (
                      <img loading="lazy" decoding="async" src={manager.coverImage} alt="Salon Cover" className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full bg-primary/20" />
                    )}
                    {manager.openForHiring && currentUser.role !== "client" && currentUser.id !== "guest" && (
                      <span className="absolute top-2.5 right-2.5 bg-emerald-600 text-white text-caption font-bold px-2.5 py-1 rounded-full shadow-xs uppercase tracking-wider">
                        در حال جذب نیرو
                      </span>
                    )}
                  </div>

                  {/* Profile Meta Body */}
                  <div className="p-3.5 sm:p-4 flex-1 flex flex-col space-y-3.5 text-right relative min-w-0">
                    {/* Floating Salon Logo Avatar */}
                    <img loading="lazy" decoding="async"
                      src={manager.avatar}
                      alt={manager.salonName}
                      className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl object-cover border-2 border-white shadow-md absolute -top-6 sm:-top-8 right-3.5 sm:right-4 shrink-0"
                    />

                    <div className="pt-5 min-w-0">
                      <h3 className="text-xs sm:text-sm font-bold text-slate-900 break-words">{manager.salonName}</h3>
                      <p className="text-caption sm:text-xs text-slate-400 font-bold mt-0.5 flex flex-wrap items-center gap-1 break-words">
                        <Users className="w-3.5 h-3.5 text-primary shrink-0" />
                        <span>با مدیریت: {manager.name} ({manager.title})</span>
                      </p>
                    </div>

                    <p className="text-xs sm:text-xs text-slate-600 leading-relaxed flex-1 break-words">
                      {manager.salonDescription || manager.bio}
                    </p>

                    <div className="bg-slate-50 rounded-xl p-2.5 border border-slate-100 space-y-1.5 min-w-0">
                      <div className="flex items-center gap-1.5 text-xs text-slate-500 font-bold break-words">
                        <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="break-words">{manager.salonLocation || "تهران"}</span>
                      </div>
                    </div>

                    {/* Actions Bar inside Salon Card */}
                    <div className="pt-2 border-t border-slate-100">
                      {currentUser.role === "manager" ? (
                        <button
                          onClick={() => {
                            if (currentUser.id === "guest") {
                              toast("لطفاً ابتدا وارد حساب کاربری خود شوید.");
                              return;
                            }
                            setActiveMessageRecipient(manager);
                          }}
                          className="w-full bg-primary hover:bg-primary-hover text-white text-xs sm:text-xs font-bold py-2.5 px-2 rounded-xl transition-all flex items-center justify-center gap-1.5 shadow-2xs cursor-pointer text-center break-words"
                        >
                          <Mail className="w-3.5 h-3.5 shrink-0" />
                          <span>مکاتبه مستقیم با سالن</span>
                        </button>
                      ) : (
                        <div className="flex flex-wrap sm:flex-nowrap gap-2">
                          <button
                            onClick={() => triggerToast(`درخواست استخدام و سابقه کاری شما به صورت زنده برای مدیریت سالن (${manager.name}) ارسال شد! 📬`)}
                            className="flex-1 min-w-[140px] bg-primary hover:bg-primary-hover text-white text-xs sm:text-xs font-bold py-2.5 px-2 rounded-xl transition-all flex items-center justify-center gap-1 shadow-2xs cursor-pointer text-center break-words"
                          >
                            <Briefcase className="w-3.5 h-3.5 shrink-0" />
                            <span>ارسال رزومه سریع</span>
                          </button>
                          <button
                            onClick={() => triggerToast(`شماره تماس موقت جهت هماهنگی با مدیریت سالن: ${manager.phone}`)}
                            className="bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs px-3.5 py-2.5 rounded-xl border border-slate-200 transition-all flex items-center justify-center cursor-pointer shrink-0"
                          >
                            <Phone className="w-4 h-4 text-slate-400 shrink-0" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* ----------------- SUB-TAB 3: ARTIST SKILLS ----------------- */}
      {subTab === "skills" && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-sm space-y-2">
            <h2 className="text-sm font-extrabold text-slate-950 flex items-center gap-2">
              <Scissors className="w-4 h-4 text-primary" />
              اطلس تخصص‌های زیبایی (Beauty Skill Atlas)
            </h2>
            <p className="text-xs text-slate-500">
              یک تخصص فنی را انتخاب کرده و برترین آرتیست‌های تایید شده که دارای مدال‌ها و مهارت‌های معتبر در آن لاین کاری هستند را فوراً ارزیابی نمایید.
            </p>
          </div>

          {/* Grid Category Selector */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {BEAUTY_CATEGORIES.map((cat) => {
              const IconComp = cat.icon;
              const isSelected = selectedSkillCategory === cat.id;
              // Count artists with this category
              const count = (allUsers || []).filter(u => u.role === "artist" && artistInCategory(u, cat.category)).length;

              return (
                <button
                  key={cat.id}
                  onClick={() => setSelectedSkillCategory(cat.id)}
                  className={`p-4 rounded-2xl border text-right transition-all cursor-pointer relative overflow-hidden group ${
                    isSelected
                      ? "bg-primary border-primary text-white shadow-md"
                      : "bg-white border-slate-200 text-slate-800 hover:border-primary hover:shadow-xs"
                  }`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <div className={`p-2 rounded-xl ${isSelected ? "bg-white/20 text-white" : "bg-slate-50 text-primary group-hover:bg-primary/10"}`}>
                      <IconComp className="w-4 h-4" />
                    </div>
                    <span className={`text-caption font-bold px-2 py-0.5 rounded-full ${isSelected ? "bg-white/30 text-white" : "bg-slate-100 text-slate-500"}`}>
                      {toPersianDigits(count)} نفر
                    </span>
                  </div>
                  <h3 className="text-xs font-bold">{cat.title}</h3>
                  <p className={`text-caption leading-tight mt-1 line-clamp-1 ${isSelected ? "text-white/80" : "text-slate-400"}`}>
                    {cat.desc}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Result Artists Title */}
          <div className="pt-2">
            <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-100 pb-2.5 mb-4">
              <span className="text-xs font-bold text-slate-800 break-words">
                متخصصین «{SERVICE_CATALOG.find(c => c.id === selectedSkillCategory)?.name}» ({toPersianDigits(artistsBySkillCategory.length)} آرتیست فعال)
              </span>
              <span className="text-xs text-primary font-bold shrink-0">تایید شده توسط ائتلاف Legendin</span>
            </div>

            {/* List of matching specialists */}
            {artistsBySkillCategory.length > 0 ? (
              <div className="space-y-4">
                {artistsBySkillCategory.map((artist) => (
                  <div key={artist.id} className="bg-white border border-slate-100 rounded-2xl p-3.5 sm:p-4.5 shadow-xs flex flex-col sm:flex-row items-center sm:items-start gap-3.5 sm:gap-4 hover:shadow-xs transition-all text-center sm:text-right min-w-0">
                    
                    {/* Left: Avatar */}
                    <img loading="lazy" decoding="async"
                      src={artist.avatar}
                      alt={artist.name}
                      className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl object-cover border-2 border-slate-100 shrink-0 shadow-2xs"
                    />

                    {/* Middle info */}
                    <div className="flex-1 space-y-1.5 min-w-0 w-full">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                        <div className="min-w-0">
                          <h3 className="text-xs sm:text-sm font-bold text-slate-900 break-words">{artist.name}</h3>
                          <p className="text-xs text-primary font-bold break-words">{artist.title}</p>
                        </div>
                        <div className="flex flex-wrap items-center justify-center sm:justify-start gap-1">
                          <span className="text-amber-500 text-xs shrink-0">⭐</span>
                          <span className="text-xs font-bold text-slate-800">{toPersianDigits(artist.rating || 4.5)}</span>
                          <span className="text-slate-300">|</span>
                          <span className="text-xs sm:text-xs font-bold text-slate-500">{toPersianDigits(artist.yearsOfExperience || 0)} سال سابقه</span>
                        </div>
                      </div>

                      <p className="text-xs sm:text-xs text-slate-600 leading-relaxed line-clamp-2 break-words">
                        {artist.bio}
                      </p>

                      <div className="flex flex-wrap justify-center sm:justify-start gap-1 pt-1">
                        {artist.skills?.map((sk, sIdx) => (
                          <span key={sIdx} className="bg-slate-50 border border-slate-200 text-slate-600 text-caption font-bold px-2 py-0.5 rounded-lg break-words">
                            {sk.name}
                          </span>
                        ))}
                      </div>
                    </div>

                    {/* Right Button actions */}
                    <div className="flex sm:flex-col gap-2 shrink-0 w-full sm:w-auto pt-2 sm:pt-0">
                      <button
                        onClick={() => triggerToast(`یک سیگنال همکاری فوری از طرف شما برای آرتیست ${artist.name} فرستاده شد! 🚀`)}
                        className="flex-1 sm:w-28 bg-slate-950 hover:bg-slate-800 text-white text-xs font-bold py-2 px-3 rounded-xl transition-all text-center cursor-pointer break-words"
                      >
                        مذاکره مستقیم
                      </button>
                    </div>

                  </div>
                ))}
              </div>
            ) : (
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-8 text-center">
                <AlertCircle className="w-8 h-8 text-slate-400 mx-auto mb-2" />
                <p className="text-xs text-slate-500 font-bold">هیچ آرتیست ثبت شده‌ای در این لاین فعلاً فعال نیست.</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Compose Colleague Message Modal */}
      {activeMessageRecipient && (
        <DialogShell onClose={() => setActiveMessageRecipient(null)} label="ارسال پیام به همکار" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-xl border border-slate-100 overflow-hidden text-right" dir="rtl">
            <div className="bg-gradient-to-l from-primary to-primary-hover p-4 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Mail className="w-5 h-5" />
                <h2 className="text-sm font-black">ارسال پیام مستقیم بین‌سالنی (مکاتبه همکار)</h2>
              </div>
              <button
                onClick={() => setActiveMessageRecipient(null)}
                className="text-white/80 hover:text-white font-bold text-xs"
              >
                بستن ×
              </button>
            </div>

            <form onSubmit={handleSendColleagueMessage} className="p-5 space-y-4">
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-100 space-y-1">
                <p className="text-xs text-slate-400 font-bold">گیرنده:</p>
                <p className="text-xs font-bold text-slate-800">
                  {activeMessageRecipient.salonName} <span className="text-xs text-slate-500 font-bold">(به مدیریت: {activeMessageRecipient.name})</span>
                </p>
                <p className="text-xs text-slate-400 font-bold mt-1">فرستنده:</p>
                <p className="text-xs font-bold text-slate-800">
                  {currentUser.salonName} <span className="text-xs text-slate-500 font-bold">(به مدیریت: {currentUser.name})</span>
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700">موضوع مکاتبه:</label>
                <input
                  type="text"
                  required
                  placeholder="مثلاً: هماهنگی جهت انتقال پرسنل یا تهاتر ابزار..."
                  value={msgSubject}
                  onChange={(e) => setMsgSubject(e.target.value)}
                  className="w-full text-xs text-slate-800 placeholder-slate-400 bg-slate-50 border border-slate-200 rounded-xl p-3 focus:outline-none focus:border-primary focus:bg-white transition-all font-bold"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700">متن پیام (مانند ایمیل داخلی):</label>
                <textarea
                  required
                  rows={5}
                  placeholder="پیام خود را با جزئیات وارد کنید..."
                  value={msgBody}
                  onChange={(e) => setMsgBody(e.target.value)}
                  className="w-full text-xs text-slate-800 placeholder-slate-400 bg-slate-50 border border-slate-200/80 rounded-xl p-3.5 focus:outline-none focus:border-primary focus:bg-white transition-all resize-none font-medium"
                />
              </div>

              <div className="flex gap-2.5 pt-2">
                <button
                  type="submit"
                  className="flex-1 bg-primary hover:bg-primary-hover text-white text-xs font-bold py-3 rounded-xl shadow-md transition-all active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  ارسال نهایی پیام
                </button>
                <button
                  type="button"
                  onClick={() => setActiveMessageRecipient(null)}
                  className="px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition-all cursor-pointer"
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
