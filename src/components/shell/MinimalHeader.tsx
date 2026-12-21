"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { motion } from "motion/react";
import {
  Bell,
  CheckCheck,
  Eye,
  EyeOff,
  LogIn,
  LogOut,
  Search,
  User,
} from "lucide-react";
import { formatMnt, formatPoints, pointsToMnt, SITE_NAME } from "@/lib/config";
import { sanitizeSafeHref } from "@/lib/url";
import { useAppStore } from "../AppStoreProvider";
import { CandyxenMark } from "../brand/CandyxenMark";
import { ThemeControls } from "../ThemeControls";
import { RollingNumber } from "../studio3d/TactileAction";
import { CommandPalette } from "./CommandPalette";

const MEMBER_LINKS = [
  { href: "/", label: "Нүүр" },
  { href: "/offerwalls", label: "Даалгавар" },
  { href: "/redeem", label: "Шагнал" },
  { href: "/wallet", label: "Хэтэвч" },
  { href: "/leaderboard", label: "Чансаа" },
  { href: "/faq", label: "Тусламж" },
];

const LANDING_LINKS = [
  { href: "/", label: "Нүүр" },
  { href: "/#how-it-works", label: "Хэрхэн ажилладаг" },
  { href: "/#rewards-showcase", label: "Шагнал" },
  { href: "/faq", label: "Тусламж" },
  { href: "/advertise", label: "Захиалга өгөх" },
];

export function MinimalHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const {
    user,
    isAuthenticated,
    isAdminAuthenticated,
    notifications,
    unreadNotificationsCount,
    markNotificationRead,
    markAllNotificationsRead,
    toggleHidePoints,
    signOut,
  } = useAppStore();

  const [notifOpen, setNotifOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const notifRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        const tag = document.activeElement?.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
        e.preventDefault();
        setCmdOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onGlobalKey);
    return () => window.removeEventListener("keydown", onGlobalKey);
  }, []);

  useEffect(() => {
    if (!notifOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setNotifOpen(false);
    };
    document.addEventListener("mousedown", onOutside);
    document.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      document.removeEventListener("keydown", onEsc);
    };
  }, [notifOpen]);

  const navItems = isAuthenticated
    ? isAdminAuthenticated
      ? [...MEMBER_LINKS, { href: "/admin", label: "Удирдлага" }]
      : MEMBER_LINKS
    : LANDING_LINKS;

  if (pathname === "/hub" || pathname === "/recharge") {
    return null;
  }

  return (
    <>
      <header className="sticky top-0 z-40 bg-bg/80 backdrop-blur-xl border-b border-border lg:border-b-0 lg:bg-transparent lg:backdrop-blur-none lg:pt-3 lg:px-6">
        <div className="mx-auto flex h-16 lg:h-14 max-w-[1280px] items-center justify-between gap-2 sm:gap-4 px-4 sm:px-6 lg:rounded-full lg:border lg:border-border lg:bg-surface/85 lg:backdrop-blur-xl lg:shadow-[0_12px_36px_rgba(0,0,0,0.45)]">
          {/* Left: Official CandyXen Brand Identity */}
          <Link
            href="/"
            className="flex items-center gap-2 sm:gap-2.5 shrink-0 py-1 pr-1 group"
          >
            <CandyxenMark className="h-6 w-auto shrink-0 transition-transform duration-200 group-hover:scale-105" />
            <span
              translate="no"
              className="font-display text-[15px] sm:text-[16px] font-extrabold tracking-[0.02em] text-text whitespace-nowrap"
            >
              {SITE_NAME}
            </span>
            <span className="hidden sm:inline-block font-mono text-[10.5px] font-medium tracking-[0.08em] text-text-subtle">
              QUEST
            </span>
          </Link>

          {/* Center: Modern Floating Segmented Nav Dock */}
          <nav
            aria-label="Үндсэн цэс"
            className="hidden lg:inline-flex items-center"
          >
            <div className="nav-dock">
              {navItems.map((item) => {
                const isAnchor = item.href.startsWith("/#");
                const active =
                  !isAnchor &&
                  (item.href === "/"
                    ? pathname === "/" || pathname.startsWith("/survey")
                    : pathname.startsWith(item.href));

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={`relative inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] whitespace-nowrap ${
                      active
                        ? "text-text font-semibold"
                        : "text-text-muted hover:text-text font-medium"
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="minimal-nav-pill"
                        transition={{
                          type: "spring",
                          stiffness: 460,
                          damping: 36,
                        }}
                        className="absolute inset-0 -z-10 rounded-full bg-surface border border-border-strong shadow-xs"
                      />
                    )}
                    {active && (
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 rounded-full bg-coral shrink-0"
                      />
                    )}
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </nav>

          {/* Right: Command Search + Balance Pill + Controls */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {isAuthenticated && (
              <div className="inline-flex items-center rounded-full border border-border-strong bg-surface text-text whitespace-nowrap">
                <Link
                  href="/wallet"
                  aria-label="Хэтэвч рүү орох"
                  className="inline-flex min-h-[34px] items-center gap-1.5 pl-3 pr-1 text-[11.5px] sm:text-xs font-semibold tabular-nums hover:opacity-80 whitespace-nowrap"
                >
                  <span
                    className="status-dot status-dot-good status-dot-live"
                    aria-hidden="true"
                  />
                  <span className="font-mono text-text">
                    {user.hidePoints ? (
                      "••••"
                    ) : (
                      <>
                        <RollingNumber
                          value={user.pointsBalance}
                          formatter={formatPoints}
                        />
                        <span className="hidden 2xl:inline text-text-muted font-normal">
                          {" "}
                          · {formatMnt(pointsToMnt(user.pointsBalance))}
                        </span>
                      </>
                    )}
                  </span>
                </Link>
                <button
                  type="button"
                  onClick={toggleHidePoints}
                  aria-label={user.hidePoints ? "Оноо харуулах" : "Оноо нуух"}
                  aria-pressed={user.hidePoints}
                  className="inline-flex min-h-[34px] min-w-[28px] items-center justify-center pr-2 pl-0.5 text-text-subtle hover:text-text cursor-pointer"
                >
                  {user.hidePoints ? (
                    <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              aria-label="Хурдан хайлт нээх"
              title="Хурдан хайлт (Ctrl+K)"
              className="hidden md:inline-flex ink-btn-ghost h-9 items-center gap-1.5 rounded-full px-2.5 text-xs text-text-muted cursor-pointer"
            >
              <Search className="h-3.5 w-3.5" aria-hidden="true" />
              <kbd className="rounded bg-surface-2 border border-border px-1.5 py-0.5 font-mono text-[10px] font-medium text-text-subtle">
                ⌘K
              </kbd>
            </button>

            <ThemeControls />

            {isAuthenticated && (
              <div ref={notifRef} className="relative">
                <button
                  id="navbar-notifications-btn"
                  type="button"
                  aria-label="Мэдэгдэл"
                  aria-expanded={notifOpen}
                  aria-haspopup="menu"
                  onClick={() => setNotifOpen((prev) => !prev)}
                  className="ink-btn-ghost relative h-11 w-11 sm:h-9 sm:w-9 rounded-full cursor-pointer"
                >
                  <Bell className="h-4 w-4" aria-hidden="true" />
                  {unreadNotificationsCount > 0 && (
                    <span
                      id="navbar-notifications-badge"
                      className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-coral px-1 text-[10px] font-bold tabular-nums text-white"
                    >
                      {unreadNotificationsCount > 9
                        ? "9+"
                        : unreadNotificationsCount}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <div
                    role="menu"
                    aria-label="Мэдэгдлийн жагсаалт"
                    className="ink-card absolute right-0 mt-2.5 w-80 max-w-[calc(100vw-1.5rem)] p-3.5 shadow-xl z-50 space-y-2 overscroll-contain"
                  >
                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-border">
                      <span className="text-xs font-bold text-text">
                        Мэдэгдэл
                      </span>
                      {unreadNotificationsCount > 0 && (
                        <button
                          type="button"
                          onClick={markAllNotificationsRead}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-text hover:underline cursor-pointer"
                        >
                          <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                          Бүгдийг уншсан
                        </button>
                      )}
                    </div>

                    {notifications.length === 0 ? (
                      <p className="py-5 text-center text-xs text-text-muted">
                        Одоогоор мэдэгдэл алга.
                      </p>
                    ) : (
                      <div className="max-h-72 overflow-y-auto overscroll-contain divide-y divide-border">
                        {notifications.map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => {
                              markNotificationRead(n.id);
                              setNotifOpen(false);
                              const safeHref = sanitizeSafeHref(n.href) ?? "/";
                              router.push(safeHref);
                            }}
                            className={`w-full text-left py-2.5 px-2 text-xs cursor-pointer hover:bg-surface-2 rounded-lg ${
                              n.read ? "opacity-75 hover:opacity-100" : ""
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <p className="font-semibold text-text leading-snug">
                                {n.title}
                              </p>
                              {!n.read && (
                                <span
                                  aria-hidden="true"
                                  className="status-dot status-dot-coral mt-1.5"
                                />
                              )}
                            </div>
                            <p className="text-[11px] text-text-muted mt-0.5 line-clamp-2">
                              {n.body}
                            </p>
                            <p className="text-[10px] font-mono text-text-subtle mt-1 tabular-nums">
                              {n.createdAt.slice(0, 16).replace("T", " ")}
                            </p>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {isAuthenticated ? (
              <>
                <Link
                  href="/profile"
                  aria-label="Профайл"
                  title="Профайл"
                  aria-current={
                    pathname.startsWith("/profile") ? "page" : undefined
                  }
                  className={`hidden sm:inline-flex h-9 w-9 items-center justify-center rounded-full border text-xs font-medium shrink-0 ${
                    pathname.startsWith("/profile")
                      ? "border-border-strong bg-surface-2 text-text font-semibold"
                      : "border-border bg-transparent text-text-muted hover:text-text hover:border-border-strong"
                  }`}
                >
                  <User className="h-4 w-4 shrink-0" aria-hidden="true" />
                </Link>
                <button
                  type="button"
                  onClick={async () => {
                    await signOut();
                    router.push("/");
                  }}
                  aria-label="Бүртгэлээс гарах"
                  title="Гарах"
                  className="hidden sm:inline-flex ink-btn-ghost h-9 w-9 items-center justify-center rounded-full text-text-muted hover:text-danger hover:border-danger/40 cursor-pointer shrink-0"
                >
                  <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                </button>
              </>
            ) : (
              <div className="flex items-center gap-2">
                <Link
                  href="/auth"
                  className="ink-btn-secondary h-11 sm:h-9 rounded-full px-3.5 sm:px-4 gap-1.5 text-xs font-semibold whitespace-nowrap"
                >
                  <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Нэвтрэх</span>
                </Link>
                <Link
                  href="/auth?mode=register"
                  className="hidden sm:inline-flex ink-btn-primary h-9 rounded-full px-4 gap-1.5 text-xs font-semibold whitespace-nowrap"
                >
                  <span>Бүртгүүлэх</span>
                </Link>
              </div>
            )}
          </div>
        </div>
      </header>

      <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} />
    </>
  );
}
