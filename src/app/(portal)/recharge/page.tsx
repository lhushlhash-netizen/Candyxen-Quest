import type { Metadata } from "next";
import React from "react";
import { ArrowLeft, ArrowUpRight, Wrench } from "lucide-react";
import { CandyxenMark } from "@/components/brand/CandyxenMark";
import { AlabasterSculpture3D } from "@/components/studio3d/AlabasterSculpture3D";

export const metadata: Metadata = {
  title: "CANDYXEN RECHARGE — Тоглоомын шуурхай цэнэглэлт",
  description:
    "Mobile Legends, PUBG Mobile, Roblox болон бусад тоглоомын шуурхай цэнэглэлтийн CANDYXEN Recharge үйлчилгээ.",
};

export default function CandyxenRechargePage() {
  return (
    <div className="relative min-h-[100svh] w-full overflow-hidden bg-bg text-text flex flex-col">
      {/* Frameless Ambient 3D Gyroscope */}
      <div
        className="pointer-events-none absolute inset-0 overflow-hidden"
        aria-hidden="true"
      >
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[140vw] h-[140svh] max-w-[1600px] max-h-[1100px] opacity-60">
          <AlabasterSculpture3D variant="ambient" />
        </div>
        <div
          className="absolute inset-0"
          style={{
            background:
              "radial-gradient(ellipse 68% 60% at 50% 50%, transparent 0%, color-mix(in srgb, var(--bg) 60%, transparent) 70%, var(--bg) 100%)",
          }}
        />
      </div>

      {/* Minimal Top Bar */}
      <header className="relative z-10 w-full px-6 sm:px-10 py-6 flex items-center justify-between max-w-[1200px] mx-auto">
        <a
          href="https://candyxen.com"
          className="inline-flex items-center gap-2.5 group"
        >
          <CandyxenMark className="h-6 w-auto shrink-0 transition-transform duration-200 group-hover:scale-105" />
          <span
            translate="no"
            className="font-display text-base font-extrabold tracking-[0.04em] text-text"
          >
            CANDYXEN
          </span>
          <span className="hidden sm:inline-block font-mono text-[10.5px] font-medium tracking-[0.08em] text-text-subtle">
            RECHARGE
          </span>
        </a>
        <span className="font-mono text-[11px] tracking-[0.04em] text-text-subtle">
          recharge.candyxen.com
        </span>
      </header>

      {/* Centered Maintenance Notice */}
      <section className="relative z-10 flex-1 flex flex-col items-center justify-center px-5 sm:px-8 pb-16 pt-6 max-w-[680px] mx-auto w-full text-center space-y-7">
        <div className="inline-flex items-center gap-2 rounded-full border border-gold/35 bg-gold/10 px-3.5 py-1.5 text-xs font-semibold text-gold">
          <span
            className="status-dot status-dot-amber status-dot-live"
            aria-hidden="true"
          />
          <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Засвартай байна</span>
        </div>

        <div className="space-y-4">
          <h1 className="font-display text-3xl sm:text-5xl font-extrabold tracking-[-0.03em] leading-[1.1] text-text">
            CandyXen Recharge
            <br />
            <span className="text-accent-text">түр засвартай байна</span>
          </h1>
          <p className="text-sm sm:text-base text-text-muted leading-relaxed">
            Mobile Legends, PUBG Mobile, Roblox болон бусад тоглоомын шуурхай
            цэнэглэлтийн хэсэг одоогоор шинэчлэлт, засварын шатанд явж байна.
            Удахгүй нээгдэнэ.
          </p>
        </div>

        <div className="w-full rounded-2xl border border-border-strong bg-surface/75 backdrop-blur-xl p-5 text-xs sm:text-sm text-text-muted leading-relaxed">
          Одоогоор та{" "}
          <strong className="text-text font-semibold">CandyXen Quest</strong>{" "}
          дээр судалгаа, даалгавар биелүүлж үнэгүй цэнэглэлт болон бэлэн мөнгө
          авах боломжтой.
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 w-full sm:w-auto">
          <a
            href="https://quest.candyxen.com"
            className="ink-btn-primary min-h-[46px] rounded-full px-6 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2"
          >
            <span>CandyXen Quest руу орох</span>
            <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
          </a>
          <a
            href="https://candyxen.com"
            className="ink-btn-secondary min-h-[46px] rounded-full px-6 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Үндсэн хуудас руу буцах</span>
          </a>
        </div>
      </section>

      <footer className="relative z-10 py-5 px-6 text-center text-[11px] text-text-subtle">
        © 2026 CandyXen
      </footer>
    </div>
  );
}
