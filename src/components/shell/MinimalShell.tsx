"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { sanitizeSafeHref } from "@/lib/url";
import { useAppStore } from "../AppStoreProvider";
import { PageTransition } from "../cinematic/PageTransition";

export function MinimalShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { sponsorBanner, isAuthenticated, isHydrated, needsOnboarding } =
    useAppStore();

  useEffect(() => {
    if (!isHydrated || !isAuthenticated || !needsOnboarding) return;
    if (
      pathname.startsWith("/auth") ||
      pathname === "/terms" ||
      pathname === "/privacy" ||
      pathname === "/refund-policy" ||
      pathname === "/hub" ||
      pathname === "/recharge"
    ) {
      return;
    }
    router.replace("/auth?mode=onboarding");
  }, [isAuthenticated, isHydrated, needsOnboarding, pathname, router]);
  const href = sanitizeSafeHref(sponsorBanner.targetUrl);
  const isHome = pathname === "/";
  const isStandalonePortal = pathname === "/hub" || pathname === "/recharge";
  const isGuestLanding =
    (isHome && !isAuthenticated) || pathname === "/welcome";
  const showSponsor = Boolean(
    isHome && isAuthenticated && sponsorBanner.enabled && href
  );

  return (
    <main
      id="main-content"
      className={`relative z-10 flex-1 w-full overflow-x-clip ${
        isStandalonePortal
          ? "pt-0 pb-0"
          : isGuestLanding
            ? "pt-0 pb-14"
            : "mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 pt-6 sm:pt-8 pb-24 lg:pb-16"
      }`}
    >
      {showSponsor && href && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface px-4 py-2.5 text-xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-text-muted shrink-0">
              <span className="status-dot status-dot-coral" aria-hidden="true" />
              {sponsorBanner.badge || "Түнш"}
            </span>
            <span className="text-border-strong" aria-hidden="true">
              ·
            </span>
            <p className="font-medium text-text truncate">
              {sponsorBanner.title}
            </p>
          </div>
          {href.startsWith("http") ? (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="ink-btn-secondary rounded-full px-3.5 py-1.5 text-[11px] font-semibold gap-1 shrink-0"
            >
              <span>{sponsorBanner.ctaLabel || "Үзэх"}</span>
              <ArrowRight className="h-3 w-3 ink-arrow" aria-hidden="true" />
            </a>
          ) : (
            <Link
              href={href}
              className="ink-btn-secondary rounded-full px-3.5 py-1.5 text-[11px] font-semibold gap-1 shrink-0"
            >
              <span>{sponsorBanner.ctaLabel || "Үзэх"}</span>
              <ArrowRight className="h-3 w-3 ink-arrow" aria-hidden="true" />
            </Link>
          )}
        </div>
      )}

      <PageTransition>{children}</PageTransition>
    </main>
  );
}
