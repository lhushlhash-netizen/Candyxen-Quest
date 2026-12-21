import React, { Suspense } from "react";
import { AppStoreProvider } from "@/components/AppStoreProvider";
import { CinematicPreloader } from "@/components/cinematic/CinematicPreloader";
import { MinimalHeader } from "@/components/shell/MinimalHeader";
import { MinimalShell } from "@/components/shell/MinimalShell";
import { MinimalFooter } from "@/components/shell/MinimalFooter";
import { MobileBottomNav } from "@/components/shell/MobileBottomNav";
import { CookieConsentBanner } from "@/components/chrome/CookieConsentBanner";
import { TurnstileSessionGate } from "@/components/TurnstileSessionGate";

export default function QuestLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <>
      <CinematicPreloader />
      <Suspense
        fallback={
          <div className="py-12 text-center text-sm text-text-muted">
            Ачаалж байна…
          </div>
        }
      >
        <AppStoreProvider>
          <MinimalHeader />
          <MinimalShell>{children}</MinimalShell>
          <MinimalFooter />
          <CookieConsentBanner />
          <MobileBottomNav />
          <TurnstileSessionGate />
        </AppStoreProvider>
      </Suspense>
    </>
  );
}
