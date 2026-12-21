"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Cookie, X } from "lucide-react";

const COOKIE_CONSENT_KEY = "candyxen_cookie_consent_v1";

export function CookieConsentBanner() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const t = window.setTimeout(() => {
      try {
        const saved = window.localStorage.getItem(COOKIE_CONSENT_KEY);
        if (!saved) {
          setVisible(true);
        }
      } catch {
        setVisible(true);
      }
    }, 0);
    return () => window.clearTimeout(t);
  }, []);

  const acceptConsent = (level: "essential" | "all") => {
    try {
      window.localStorage.setItem(
        COOKIE_CONSENT_KEY,
        JSON.stringify({ level, acceptedAt: new Date().toISOString() })
      );
    } catch {
      // Ignore storage quota errors
    }
    setVisible(false);
  };

  if (!visible) return null;

  return (
    <aside
      aria-label="Күүки зөвшөөрөл"
      className="fixed bottom-20 lg:bottom-4 inset-x-3 sm:left-auto sm:right-5 sm:max-w-md z-40 rounded-2xl border border-border-strong bg-surface/96 backdrop-blur-md p-4 shadow-lg space-y-3"
    >
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex items-start gap-2.5 text-xs">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border bg-surface-2 text-text mt-0.5">
            <Cookie className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
          <p className="text-text-muted leading-relaxed">
            Бид нэвтрэлт, аюулгүй байдал болон тохиргоо хадгалах зорилгоор
            зайлшгүй күүки ашигладаг.{" "}
            <Link
              href="/privacy"
              className="font-semibold text-text underline underline-offset-2"
            >
              Нууцлалын бодлого
            </Link>
          </p>
        </div>
        <button
          type="button"
          aria-label="Күүки цонх хаах"
          onClick={() => acceptConsent("essential")}
          className="inline-flex h-11 w-11 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-full text-text-subtle hover:text-text cursor-pointer"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => acceptConsent("essential")}
          className="ink-btn-secondary min-h-[34px] rounded-full px-3 text-[11px] font-semibold cursor-pointer"
        >
          Зөвхөн зайлшгүй
        </button>
        <button
          type="button"
          onClick={() => acceptConsent("all")}
          className="ink-btn-primary min-h-[34px] rounded-full px-4 text-[11px] font-semibold cursor-pointer"
        >
          Зөвшөөрөх
        </button>
      </div>
    </aside>
  );
}
