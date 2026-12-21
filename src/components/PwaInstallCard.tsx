"use client";

import React, { useEffect, useState } from "react";
import { Download, Smartphone } from "lucide-react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export function PwaInstallCard() {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState(false);
  const [installedMsg, setInstalledMsg] = useState<string | null>(null);

  useEffect(() => {
    if (
      typeof window !== "undefined" &&
      window.matchMedia?.("(display-mode: standalone)").matches
    ) {
      const t = window.setTimeout(() => setIsStandalone(true), 0);
      return () => window.clearTimeout(t);
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    return () =>
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
  }, []);

  if (isStandalone) return null;

  const handleInstall = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    if (choice.outcome === "accepted") {
      setInstalledMsg("Амжилттай суулгалаа! Утасныхаа дэлгэцээс нээгээрэй.");
    }
    setDeferredPrompt(null);
  };

  return (
    <section className="ink-card p-5 space-y-3">
      <div className="flex items-center gap-2 text-sm font-bold text-text">
        <Smartphone
          className="h-4 w-4 text-accent-text"
          aria-hidden="true"
        />
        <span>Утсандаа Апп хэлбэрээр суулгах</span>
      </div>
      <p className="text-xs text-text-muted leading-relaxed">
        Google Play эсвэл App Store-оос татах шаардлагагүйгээр утсандаа 1
        даралтаар суулгаж, апп шиг шууд ашиглаарай.
      </p>

      {deferredPrompt ? (
        <button
          type="button"
          onClick={handleInstall}
          className="ink-btn-primary min-h-[42px] rounded-lg px-4 py-2 text-xs font-semibold gap-1.5 cursor-pointer"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          Утсандаа Апп болгож суулгах
        </button>
      ) : (
        <div className="rounded-xl border border-border bg-surface-2 p-3.5 text-xs text-text-muted space-y-1.5">
          <p>
            • <strong>iPhone (Safari):</strong> Доод талын{" "}
            <em>Хуваалцах (Share)</em> → <strong>Add to Home Screen</strong>{" "}
            дарна.
          </p>
          <p>
            • <strong>Android (Chrome):</strong> Баруун дээд цэс <em>⋮</em> →{" "}
            <strong>Install app / Add to Home screen</strong> дарна.
          </p>
        </div>
      )}

      {installedMsg && (
        <p role="status" className="text-xs font-semibold text-good">
          {installedMsg}
        </p>
      )}
    </section>
  );
}
