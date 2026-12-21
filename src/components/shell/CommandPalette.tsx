"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Banknote,
  ClipboardList,
  Gift,
  HelpCircle,
  ListChecks,
  Megaphone,
  Moon,
  Search,
  ShieldCheck,
  Sun,
  Trophy,
  User,
  Wallet,
} from "lucide-react";
import { useAppStore } from "../AppStoreProvider";
import { useTheme } from "../ThemeProvider";
import { StudioModal } from "../overlay/StudioModal";

interface CommandItem {
  id: string;
  label: string;
  hint: string;
  group: "Шууд үйлдэл" | "Хуудас";
  icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  keywords: string;
  onSelect: () => void;
}

export function CommandPalette({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const { isAuthenticated, isAdminAuthenticated } = useAppStore();
  const { isDark, setMode } = useTheme();
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(() => {
      setQuery("");
      setActiveIndex(0);
      inputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  const items = useMemo<CommandItem[]>(() => {
    const go = (href: string) => () => {
      onClose();
      router.push(href);
    };

    const list: CommandItem[] = [
      {
        id: "theme-toggle",
        label: isDark ? "Гэрэлтэй горим руу шилжих" : "Харанхуй горим руу шилжих",
        hint: isDark ? "Alabaster Light" : "Matte Charcoal Dark",
        group: "Шууд үйлдэл",
        icon: isDark ? Sun : Moon,
        keywords: "theme dark light өнгө горим харанхуй гэрэлтэй",
        onSelect: () => {
          setMode(isDark ? "light" : "dark");
          onClose();
        },
      },
      {
        id: "cashout",
        label: "Бэлэн мөнгө (IBAN) татах",
        hint: "10 оноо = 1 ₮",
        group: "Шууд үйлдэл",
        icon: Banknote,
        keywords: "бэлэн мөнгө iban cash withdraw татах банк",
        onSelect: go("/redeem"),
      },
      {
        id: "home",
        label: "Нүүр",
        hint: "/",
        group: "Хуудас",
        icon: ClipboardList,
        keywords: "нүүр home судалгаа",
        onSelect: go("/"),
      },
      {
        id: "welcome-preview",
        label: "Анхны нүүр (Нэвтрээгүй харагдац)",
        hint: "/welcome",
        group: "Хуудас",
        icon: ClipboardList,
        keywords: "анхны нүүр welcome landing guest нэвтрээгүй",
        onSelect: go("/welcome"),
      },
      {
        id: "offerwalls",
        label: "Даалгавар & Offerwall",
        hint: "/offerwalls",
        group: "Хуудас",
        icon: ListChecks,
        keywords: "даалгавар offerwall timewall cpx сошиал",
        onSelect: go("/offerwalls"),
      },
      {
        id: "redeem",
        label: "Шагнал татах",
        hint: "/redeem",
        group: "Хуудас",
        icon: Gift,
        keywords: "шагнал redeem roblox robux mlbb pubg",
        onSelect: go("/redeem"),
      },
      {
        id: "wallet",
        label: "Хэтэвч & Урилга",
        hint: "/wallet",
        group: "Хуудас",
        icon: Wallet,
        keywords: "хэтэвч wallet referral промо",
        onSelect: go("/wallet"),
      },
      {
        id: "leaderboard",
        label: "Шилдэг гишүүдийн чансаа",
        hint: "/leaderboard",
        group: "Хуудас",
        icon: Trophy,
        keywords: "чансаа leaderboard цол",
        onSelect: go("/leaderboard"),
      },
      {
        id: "advertise",
        label: "Захиалга өгөх (Судалгаа үүсгэх)",
        hint: "/advertise",
        group: "Хуудас",
        icon: Megaphone,
        keywords: "захиалга advertise qpay судалгаа",
        onSelect: go("/advertise"),
      },
      {
        id: "faq",
        label: "Тусламж & Заавар",
        hint: "/faq",
        group: "Хуудас",
        icon: HelpCircle,
        keywords: "тусламж faq support ticket",
        onSelect: go("/faq"),
      },
    ];

    if (isAuthenticated) {
      list.push({
        id: "profile",
        label: "Профайл & Хадгалсан данс",
        hint: "/profile",
        group: "Хуудас",
        icon: User,
        keywords: "профайл profile iban тохиргоо",
        onSelect: go("/profile"),
      });
    }

    if (isAdminAuthenticated) {
      list.push({
        id: "admin",
        label: "Админ удирдлага",
        hint: "/admin",
        group: "Хуудас",
        icon: ShieldCheck,
        keywords: "удирдлага самбар",
        onSelect: go("/admin"),
      });
    }

    return list;
  }, [isAdminAuthenticated, isAuthenticated, isDark, onClose, router, setMode]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.hint.toLowerCase().includes(q) ||
        item.keywords.toLowerCase().includes(q)
    );
  }, [items, query]);

  const safeIndex = filtered.length > 0 ? Math.min(activeIndex, filtered.length - 1) : 0;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (filtered.length > 0) setActiveIndex((prev) => (prev + 1) % filtered.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (filtered.length > 0) {
        setActiveIndex((prev) => (prev - 1 + filtered.length) % filtered.length);
      }
    } else if (e.key === "Enter" && filtered[safeIndex]) {
      e.preventDefault();
      filtered[safeIndex].onSelect();
    }
  };

  return (
    <StudioModal
      open={open}
      onClose={onClose}
      labelledBy="cmd-palette-title"
      maxWidthClass="max-w-lg"
    >
      <div className="flex flex-col" onKeyDown={handleKeyDown}>
        <h2 id="cmd-palette-title" className="visually-hidden">
          Хурдан хайлт ба удирдлага
        </h2>

        <div className="flex items-center gap-2.5 border-b border-border px-4 py-3">
          <Search className="h-4 w-4 text-text-subtle shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            placeholder="Хуудас, үйлдэл эсвэл горим хайх…"
            className="w-full bg-transparent text-sm text-text placeholder:text-text-subtle focus:outline-none"
          />
          <kbd className="rounded-md border border-border bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] font-medium text-text-subtle shrink-0">
            ESC
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto p-2 space-y-1">
          {filtered.length === 0 ? (
            <p className="py-8 text-center text-xs text-text-muted">
              Тохирох үр дүн олдсонгүй.
            </p>
          ) : (
            filtered.map((item, idx) => {
              const Icon = item.icon;
              const selected = idx === safeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={item.onSelect}
                  className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left cursor-pointer ${
                    selected
                      ? "bg-surface-2 text-text"
                      : "text-text-muted hover:bg-surface-2 hover:text-text"
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
                        selected
                          ? "border-border-strong bg-surface text-text"
                          : "border-border bg-surface text-text-subtle"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" aria-hidden={true} />
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-semibold text-text truncate">
                        {item.label}
                      </p>
                      <p className="font-mono text-[10.5px] text-text-subtle truncate">
                        {item.group} · {item.hint}
                      </p>
                    </div>
                  </div>
                  <ArrowRight
                    className={`h-3.5 w-3.5 shrink-0 ${
                      selected ? "text-coral" : "text-text-subtle"
                    }`}
                    aria-hidden="true"
                  />
                </button>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-border bg-surface-2 px-4 py-2 text-[11px] text-text-subtle">
          <span>↑↓ сонгох · Enter нээх</span>
          <span className="font-mono">Ctrl + K</span>
        </div>
      </div>
    </StudioModal>
  );
}
