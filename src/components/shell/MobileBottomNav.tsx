"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ClipboardList, Gift, ListChecks, User, Wallet } from "lucide-react";
import { useAppStore } from "../AppStoreProvider";

export function MobileBottomNav() {
  const pathname = usePathname();
  const { isAuthenticated } = useAppStore();

  if (!isAuthenticated || pathname === "/hub" || pathname === "/recharge") {
    return null;
  }

  const items = [
    {
      href: "/",
      label: "Нүүр",
      icon: ClipboardList,
      isActive: (p: string) => p === "/" || p.startsWith("/survey"),
    },
    {
      href: "/offerwalls",
      label: "Даалгавар",
      icon: ListChecks,
      isActive: (p: string) => p.startsWith("/offerwalls"),
    },
    {
      href: "/redeem",
      label: "Шагнал",
      icon: Gift,
      isActive: (p: string) => p.startsWith("/redeem"),
    },
    {
      href: "/wallet",
      label: "Хэтэвч",
      icon: Wallet,
      isActive: (p: string) => p.startsWith("/wallet"),
    },
    {
      href: "/profile",
      label: "Профайл",
      icon: User,
      isActive: (p: string) => p.startsWith("/profile"),
    },
  ];

  return (
    <nav
      aria-label="Гар утасны доод цэс"
      className="fixed bottom-0 inset-x-0 z-40 lg:hidden px-3 pb-[max(0.65rem,env(safe-area-inset-bottom))] pointer-events-none"
    >
      <div className="pointer-events-auto mx-auto grid max-w-md grid-cols-5 items-stretch gap-1 rounded-2xl border border-border-strong bg-surface/92 backdrop-blur-xl p-1 shadow-[0_14px_40px_rgba(0,0,0,0.65)]">
        {items.map((item) => {
          const active = item.isActive(pathname);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={`relative flex min-h-[48px] min-w-[44px] flex-col items-center justify-center gap-1 rounded-xl px-1 py-1 text-[10.5px] ${
                active
                  ? "bg-accent-soft text-accent-text font-semibold"
                  : "text-text-subtle hover:text-text font-medium"
              }`}
            >
              <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
              <span className="leading-none truncate max-w-full">
                {item.label}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
