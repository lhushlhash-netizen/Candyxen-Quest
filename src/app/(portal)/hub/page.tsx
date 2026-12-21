import type { Metadata } from "next";
import React from "react";
import { ArrowUpRight, Gamepad2, Sparkles, Wrench } from "lucide-react";
import { CandyxenMark } from "@/components/brand/CandyxenMark";
import { AlabasterSculpture3D } from "@/components/studio3d/AlabasterSculpture3D";

export const metadata: Metadata = {
  title: "CANDYXEN — Нэг брэнд. Хоёр үйлчилгээ.",
  description:
    "CANDYXEN Quest судалгаа, даалгаврын платформ болон CANDYXEN Recharge тоглоомын цэнэглэлтийн нэгдсэн портал.",
};

export default function CandyxenHubPage() {
  return (
    <div className="relative min-h-[100svh] w-full overflow-hidden bg-bg text-text flex flex-col">
      {/* Frameless Ambient 3D Gyroscope */}
      <div
        className="pointer-events-none absolute inset-0 overflow-hidden"
        aria-hidden="true"
      >
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[140vw] h-[140svh] max-w-[1600px] max-h-[1100px] opacity-65">
          <AlabasterSculpture3D variant="ambient" />
        </div>
        <div
          className="absolute inset-0"
          style={{
            background:
              "radial-gradient(ellipse 68% 60% at 50% 50%, transparent 0%, color-mix(in srgb, var(--bg) 58%, transparent) 70%, var(--bg) 100%)",
          }}
        />
      </div>

      {/* Minimal Top Bar */}
      <header className="relative z-10 w-full px-6 sm:px-10 py-6 flex items-center justify-between max-w-[1200px] mx-auto">
        <div className="inline-flex items-center gap-2.5">
          <CandyxenMark className="h-6 w-auto shrink-0" />
          <span
            translate="no"
            className="font-display text-base font-extrabold tracking-[0.04em] text-text"
          >
            CANDYXEN
          </span>
        </div>
        <span className="font-mono text-[11px] tracking-[0.06em] text-text-subtle">
          candyxen.com
        </span>
      </header>

      {/* Main Portal */}
      <section className="relative z-10 flex-1 flex flex-col items-center justify-center px-5 sm:px-8 pb-16 pt-6 max-w-[920px] mx-auto w-full text-center space-y-10">
        <div className="space-y-3.5 max-w-xl">
          <h1 className="font-display text-4xl sm:text-6xl font-extrabold tracking-[-0.03em] leading-[1.06] text-text">
            Нэг брэнд.
            <br />
            <span className="text-accent-text">Хоёр үйлчилгээ.</span>
          </h1>
          <p className="text-sm sm:text-base text-text-muted leading-relaxed">
            Доорх үйлчилгээнээс сонгон үргэлжлүүлнэ үү.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-5 w-full text-left">
          {/* QUEST Card — Live */}
          <a
            href="https://quest.candyxen.com"
            className="group relative rounded-2xl border border-border-strong bg-surface/80 backdrop-blur-xl p-6 sm:p-7 flex flex-col justify-between gap-6 transition-all duration-200 hover:border-accent-border hover:-translate-y-0.5 hover:shadow-[0_18px_50px_rgba(229,193,123,0.12)]"
          >
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-accent-soft text-accent-text">
                  <Sparkles className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-good/35 bg-good/10 px-2.5 py-1 text-[11px] font-semibold text-good">
                  <span
                    className="status-dot status-dot-good status-dot-live"
                    aria-hidden="true"
                  />
                  Идэвхтэй
                </span>
              </div>

              <div className="space-y-1.5">
                <h2
                  translate="no"
                  className="font-display text-xl sm:text-2xl font-extrabold tracking-tight text-text"
                >
                  CANDYXEN QUEST
                </h2>
                <p className="text-xs sm:text-sm text-text-muted leading-relaxed">
                  Судалгаа болон даалгавар биелүүлж оноо цуглуулж бэлэн мөнгө
                  (IBAN), MLBB Diamond, PUBG UC эсвэл Roblox Robux аваарай.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-border/70 text-xs font-semibold text-accent-text">
              <span>quest.candyxen.com</span>
              <span className="inline-flex items-center gap-1 transition-transform duration-200 group-hover:translate-x-0.5">
                Нээх
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>
          </a>

          {/* RECHARGE Card — Subdomain Under Maintenance */}
          <a
            href="https://recharge.candyxen.com"
            className="group relative rounded-2xl border border-border bg-surface/65 backdrop-blur-xl p-6 sm:p-7 flex flex-col justify-between gap-6 text-left transition-all duration-200 hover:border-border-strong hover:-translate-y-0.5"
          >
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-surface-2 text-text-muted">
                  <Gamepad2 className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-gold/35 bg-gold/10 px-2.5 py-1 text-[11px] font-semibold text-gold">
                  <Wrench className="h-3 w-3" aria-hidden="true" />
                  Засвартай
                </span>
              </div>

              <div className="space-y-1.5">
                <h2
                  translate="no"
                  className="font-display text-xl sm:text-2xl font-extrabold tracking-tight text-text"
                >
                  CANDYXEN RECHARGE
                </h2>
                <p className="text-xs sm:text-sm text-text-muted leading-relaxed">
                  Mobile Legends, PUBG Mobile болон бусад тоглоомын шуурхай
                  цэнэглэлтийн хэсэг.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-border/70 text-xs font-semibold text-text-muted">
              <span>recharge.candyxen.com</span>
              <span className="inline-flex items-center gap-1 text-text group-hover:text-accent-text transition-colors">
                Нээх
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>
          </a>
        </div>
      </section>

      <footer className="relative z-10 py-5 px-6 text-center text-[11px] text-text-subtle">
        © 2026 CandyXen
      </footer>
    </div>
  );
}
