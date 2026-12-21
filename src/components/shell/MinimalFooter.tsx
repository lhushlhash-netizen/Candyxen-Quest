"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { SITE_DOMAIN, SITE_NAME, SITE_URL, SUPPORT_EMAIL } from "@/lib/config";
import { useAppStore } from "../AppStoreProvider";
import { CandyxenMark } from "../brand/CandyxenMark";

export function MinimalFooter() {
  const pathname = usePathname();
  const { isAuthenticated } = useAppStore();

  if (pathname === "/hub" || pathname === "/recharge") {
    return null;
  }

  return (
    <footer
      className={`relative z-10 mt-auto border-t border-border bg-bg py-8 ${
        isAuthenticated ? "pb-24 lg:pb-8" : "pb-8"
      }`}
    >
      <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 flex flex-col gap-5 text-xs text-text-muted">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <CandyxenMark className="h-5 w-auto shrink-0" />
            <span
              className="font-display text-xs font-extrabold tracking-[0.03em] text-text"
              translate="no"
            >
              {SITE_NAME}
            </span>
            <a
              href={SITE_URL}
              className="font-mono text-[11px] text-text-subtle hover:text-text transition-colors"
            >
              {SITE_DOMAIN}
            </a>
          </div>

          <nav
            aria-label="Доод цэс"
            className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs"
          >
            <Link href="/faq" className="hover:text-text transition-colors">
              Тусламж
            </Link>
            <Link
              href="/advertise"
              className="hover:text-text transition-colors"
            >
              Захиалга өгөх
            </Link>
            <Link
              href="/advertise/manage"
              className="hover:text-text transition-colors"
            >
              Судалгаа удирдах
            </Link>
            <Link href="/privacy" className="hover:text-text transition-colors">
              Нууцлалын бодлого
            </Link>
            <Link href="/terms" className="hover:text-text transition-colors">
              Үйлчилгээний нөхцөл
            </Link>
            <Link
              href="/refund-policy"
              className="hover:text-text transition-colors"
            >
              Буцаалтын бодлого
            </Link>
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="font-mono text-[11px] hover:text-text transition-colors"
            >
              {SUPPORT_EMAIL}
            </a>
          </nav>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4 text-[11px] text-text-subtle">
          <span>
            © 2026 <span translate="no">{SITE_NAME}</span> · {SITE_DOMAIN}
          </span>
          <span className="font-mono tabular-nums">10 оноо = 1 ₮</span>
        </div>
      </div>
    </footer>
  );
}
