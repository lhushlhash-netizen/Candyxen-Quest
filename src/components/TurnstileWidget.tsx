"use client";

import React, { useEffect, useRef, useState } from "react";

declare global {
  interface Window {
    turnstile?: {
      render: (
        el: HTMLElement,
        opts: {
          sitekey: string;
          theme?: "light" | "dark" | "auto";
          callback: (token: string) => void;
          "expired-callback"?: () => void;
          "error-callback"?: () => void;
        }
      ) => string;
      remove: (widgetId: string) => void;
    };
  }
}

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() ?? "";
const SESSION_KEY = "cx_turnstile_verified_v1";

export const isTurnstileEnabled = Boolean(SITE_KEY);

export function clearTurnstileSessionCache(): void {
  try {
    window.sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // Ignore storage errors
  }
  window.dispatchEvent(new Event("cx-turnstile-reset"));
}

export async function verifyTurnstileClientToken(
  token: string
): Promise<{ ok: boolean; message?: string }> {
  if (!isTurnstileEnabled) {
    return { ok: true };
  }

  try {
    const resp = await fetch("/api/verify-turnstile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ token: token || "session_verified" }),
    });
    const data = (await resp.json()) as {
      verified?: boolean;
      reason?: string;
    };
    if (!resp.ok || !data.verified) {
      clearTurnstileSessionCache();
      return {
        ok: false,
        message:
          data.reason ??
          "Аюулгүй байдлын шалгалт амжилтгүй боллоо. Дахин оролдоно уу.",
      };
    }
    try {
      window.sessionStorage.setItem(SESSION_KEY, "1");
    } catch {
      // Ignore storage errors
    }
    window.dispatchEvent(new Event("cx-turnstile-verified"));
    return { ok: true };
  } catch {
    return {
      ok: false,
      message: "Баталгаажуулалтын сервертэй холбогдож чадсангүй.",
    };
  }
}

export function TurnstileWidget({
  onToken,
}: {
  onToken: (token: string) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const onTokenRef = useRef(onToken);
  const [sessionState, setSessionState] = useState<
    "checking" | "verified" | "needed"
  >(SITE_KEY ? "checking" : "verified");
  const [resetNonce, setResetNonce] = useState(0);

  useEffect(() => {
    onTokenRef.current = onToken;
  }, [onToken]);

  useEffect(() => {
    if (!SITE_KEY) return;
    let active = true;

    const markVerified = () => {
      if (!active) return;
      setSessionState("verified");
      onTokenRef.current("session_verified");
    };

    const onGlobalVerified = () => {
      markVerified();
    };
    const onGlobalReset = () => {
      if (!active) return;
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // Ignore
        }
        widgetIdRef.current = null;
      }
      onTokenRef.current("");
      setSessionState("needed");
      setResetNonce((n) => n + 1);
    };
    window.addEventListener("cx-turnstile-verified", onGlobalVerified);
    window.addEventListener("cx-turnstile-reset", onGlobalReset);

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
          try {
            window.sessionStorage.setItem(SESSION_KEY, "1");
          } catch {
            // Ignore
          }
          markVerified();
          return;
        }
        try {
          window.sessionStorage.removeItem(SESSION_KEY);
        } catch {
          // Ignore
        }
      } catch {
        // Fall through to rendering Turnstile widget
      }

      if (active) {
        setSessionState("needed");
      }
    };

    void checkSession();

    return () => {
      active = false;
      window.removeEventListener("cx-turnstile-verified", onGlobalVerified);
      window.removeEventListener("cx-turnstile-reset", onGlobalReset);
    };
  }, []);

  useEffect(() => {
    if (!SITE_KEY || sessionState !== "needed") return;
    let mounted = true;

    const renderWidget = () => {
      if (!mounted || !containerRef.current || !window.turnstile) return;
      if (widgetIdRef.current) return;
      widgetIdRef.current = window.turnstile.render(containerRef.current, {
        sitekey: SITE_KEY,
        theme: "auto",
        callback: (token) => {
          void fetch("/api/verify-turnstile", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "same-origin",
            body: JSON.stringify({ token }),
          })
            .then((r) => r.json())
            .then((d: { verified?: boolean }) => {
              if (d?.verified) {
                try {
                  window.sessionStorage.setItem(SESSION_KEY, "1");
                } catch {
                  // Ignore
                }
                onTokenRef.current("session_verified");
                window.dispatchEvent(new Event("cx-turnstile-verified"));
              } else {
                onTokenRef.current("");
              }
            })
            .catch(() => {
              onTokenRef.current("");
            });
        },
        "expired-callback": () => onTokenRef.current(""),
        "error-callback": () => onTokenRef.current(""),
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
  }, [sessionState, resetNonce]);

  if (!SITE_KEY || sessionState !== "needed") return null;

  return <div ref={containerRef} className="min-h-[65px]" />;
}
