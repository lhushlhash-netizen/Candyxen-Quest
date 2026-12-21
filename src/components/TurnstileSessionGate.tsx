"use client";

import React, { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { ShieldCheck } from "lucide-react";

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() ?? "";
const SESSION_KEY = "cx_turnstile_verified_v1";

export function TurnstileSessionGate() {
  const pathname = usePathname();
  // Only gate sensitive action routes — public read-only pages render immediately!
  const requiresGate =
    pathname.startsWith("/auth") ||
    pathname.startsWith("/admin") ||
    pathname.startsWith("/advertise");
  const [needsVerify, setNeedsVerify] = useState(false);
  const [resetNonce, setResetNonce] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!SITE_KEY || !requiresGate) {
      const t = window.setTimeout(() => setNeedsVerify(false), 0);
      return () => window.clearTimeout(t);
    }
    let active = true;

    const markVerified = () => {
      try {
        window.sessionStorage.setItem(SESSION_KEY, "1");
      } catch {
        // Ignore storage errors in restricted browsers
      }
      window.dispatchEvent(new Event("cx-turnstile-verified"));
      if (active) {
        setNeedsVerify(false);
        setErrorMsg(null);
      }
    };

    const checkSession = async () => {
      try {
        const resp = await fetch("/api/verify-turnstile", {
          method: "GET",
          cache: "no-store",
          credentials: "same-origin",
        });
        const data = (await resp.json().catch(() => ({}))) as {
          verified?: boolean;
        };
        if (data.verified) {
          markVerified();
          return;
        }
      } catch {
        // Fall through to show once-per-session check
      }
      try {
        window.sessionStorage.removeItem(SESSION_KEY);
      } catch {
        // Ignore storage errors
      }
      if (active) {
        setNeedsVerify(true);
      }
    };

    const onReset = () => {
      if (!active) return;
      try {
        window.sessionStorage.removeItem(SESSION_KEY);
      } catch {
        // Ignore storage errors
      }
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // Ignore
        }
        widgetIdRef.current = null;
      }
      setErrorMsg(null);
      setNeedsVerify(true);
      setResetNonce((n) => n + 1);
    };
    window.addEventListener("cx-turnstile-reset", onReset);

    void checkSession();
    return () => {
      active = false;
      window.removeEventListener("cx-turnstile-reset", onReset);
    };
  }, [requiresGate]);

  useEffect(() => {
    if (!SITE_KEY || !requiresGate || !needsVerify) return;
    let mounted = true;

    const submitToken = async (token: string) => {
      try {
        const resp = await fetch("/api/verify-turnstile", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ token }),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          verified?: boolean;
          reason?: string;
        };
        if (resp.ok && data.verified) {
          try {
            window.sessionStorage.setItem(SESSION_KEY, "1");
          } catch {
            // Ignore
          }
          window.dispatchEvent(new Event("cx-turnstile-verified"));
          if (mounted) {
            setNeedsVerify(false);
            setErrorMsg(null);
          }
          return;
        }
        if (mounted) {
          setErrorMsg(
            data.reason ?? "Шалгалт амжилтгүй боллоо. Дахин оролдоно уу."
          );
        }
      } catch {
        if (mounted) {
          setErrorMsg("Сүлжээний алдаа гарлаа. Хуудсаа сэргээнэ үү.");
        }
      }
    };

    const renderWidget = () => {
      if (!mounted || !containerRef.current || !window.turnstile) return;
      if (widgetIdRef.current) return;
      containerRef.current.innerHTML = "";
      widgetIdRef.current = window.turnstile.render(containerRef.current, {
        sitekey: SITE_KEY,
        theme: document.documentElement.classList.contains("dark")
          ? "dark"
          : "light",
        callback: (token) => {
          void submitToken(token);
        },
        "expired-callback": () => {
          if (mounted) setErrorMsg("Шалгалтын хугацаа дууслаа. Дахин баталгаажуулна уу.");
        },
        "error-callback": () => {
          if (mounted) setErrorMsg("Шалгалт ачаалж чадсангүй. Дахин оролдоно уу.");
        },
      });
    };

    if (window.turnstile) {
      renderWidget();
    } else {
      const existingScript = document.querySelector<HTMLScriptElement>(
        'script[src^="https://challenges.cloudflare.com/turnstile/v0/api.js"]'
      );
      if (existingScript) {
        existingScript.addEventListener("load", renderWidget);
      } else {
        const script = document.createElement("script");
        script.src =
          "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
        script.async = true;
        script.defer = true;
        script.addEventListener("load", renderWidget);
        document.head.appendChild(script);
      }
    }

    return () => {
      mounted = false;
      if (widgetIdRef.current && window.turnstile) {
        window.turnstile.remove(widgetIdRef.current);
        widgetIdRef.current = null;
      }
    };
  }, [requiresGate, needsVerify, resetNonce]);

  if (!SITE_KEY || !requiresGate || !needsVerify) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="turnstile-gate-title"
      className="fixed inset-0 z-[100] flex items-center justify-center bg-bg/92 backdrop-blur-md p-4"
    >
      <div className="w-full max-w-[380px] rounded-2xl border border-border-strong bg-surface p-6 text-center space-y-4 shadow-[0_24px_64px_rgba(0,0,0,0.75)]">
        <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-accent-soft text-accent-text">
          <ShieldCheck className="h-5 w-5" aria-hidden="true" />
        </div>
        <div className="space-y-1">
          <h2
            id="turnstile-gate-title"
            className="text-sm font-bold text-text"
          >
            Аюулгүй байдлын шалгалт
          </h2>
          <p className="text-xs text-text-muted leading-relaxed">
            Холболтыг нэг удаа шалгаж байна. Үүнээс хойш дахин асуухгүй.
          </p>
        </div>
        <div
          className="relative mx-auto flex w-full items-center justify-center overflow-hidden min-h-[70px]"
          ref={containerRef}
        />
        {errorMsg && (
          <p className="text-[11px] font-medium text-danger">{errorMsg}</p>
        )}
      </div>
    </div>
  );
}
