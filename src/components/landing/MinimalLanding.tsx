"use client";

import React, { useMemo } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Award,
  Banknote,
  CheckCircle2,
  ClipboardList,
  Lock,
  LogIn,
  ShieldCheck,
  Wallet,
  Zap,
} from "lucide-react";
import { CandyxenMark } from "@/components/brand/CandyxenMark";
import { AlabasterSculpture3D } from "@/components/studio3d/AlabasterSculpture3D";
import {
  DepthLayer,
  SculpturalCard,
} from "@/components/studio3d/SculpturalCard";
import { RevealIn } from "@/components/studio3d/TactileAction";
import {
  formatMnt,
  formatPoints,
  REWARDS,
  SITE_DOMAIN,
  SITE_NAME,
} from "@/lib/config";

const TRUST_LAYERS = [
  {
    code: "01",
    badge: "Шударга шалгалт",
    title: "Шударга хяналт",
    desc: "Судалгааны асуулт бүрээс сэжигтэй холбоос болон хувийн мэдээлэл нэхэх оролдлогыг автоматаар хааж, хариултын чанарыг сервер дээр баталгаажуулна.",
    icon: ShieldCheck,
    dotClass: "status-dot-good",
  },
  {
    code: "02",
    badge: "Шуурхай олголт",
    title: "Бэлэн мөнгө болон шуурхай цэнэглэлт",
    desc: "Монгол IBAN данс руу бэлэн мөнгө, MLBB / PUBG / Free Fire автомат цэнэглэлт болон Roblox Robux (100 Robux = 40,000 оноо) шууд шилжүүлнэ.",
    icon: Zap,
    dotClass: "status-dot-coral",
  },
  {
    code: "03",
    badge: "Эрсдэлгүй",
    title: "100% үнэгүй · Луйвар биш",
    desc: "Хэрэглэгчээс хэзээ ч мөнгө, урьдчилгаа, нууц үг эсвэл регистрийн дугаар нэхэхгүй. Зөвхөн судалгаа ба Offerwall даалгавраар оноо цуглуулна.",
    icon: Lock,
    dotClass: "status-dot-good",
  },
  {
    code: "04",
    badge: "Ил тод түүх",
    title: "Баталгаат хяналт · Шууд тусламж",
    desc: "Таталт бүрийн явц, шилжүүлгийн баталгааны код хэтэвчинд шууд бүртгэгдэнэ. Асуудал гарвал Тусламж хэсгээс хүсэлт илгээж шийдвэрлүүлнэ.",
    icon: Wallet,
    dotClass: "status-dot-amber",
  },
];

export function MinimalLanding({
  tasksCount,
  rewardsCount,
  usersCount,
  totalPaidOutMnt,
  isHydrated = true,
}: {
  tasksCount: number;
  rewardsCount: number;
  usersCount: number;
  totalPaidOutMnt: number;
  isHydrated?: boolean;
}) {
  const rewardRails = useMemo(() => {
    const byCategory = (cat: "roblox" | "mlbb" | "pubg" | "cash") => {
      const items = REWARDS.filter((r) => r.category === cat);
      const minPts = Math.min(...items.map((i) => i.pointsCost));
      return Number.isFinite(minPts) ? minPts : 0;
    };

    // Verified invariant: Cash (IBAN) FIRST
    return [
      {
        title: "Бэлэн мөнгө · IBAN",
        tag: "10 оноо = 1 ₮",
        dotClass: "status-dot-good",
        isCash: true,
        minPoints: byCategory("cash"),
        desc: "5,000–50,000 ₮ өөрийн Монгол IBAN (16–20) дансруу шууд татах.",
      },
      {
        title: "Roblox · Robux",
        tag: "Plus Send",
        dotClass: "status-dot-coral",
        isCash: false,
        minPoints: byCategory("roblox"),
        desc: "Таны @Username хаяг руу Roblox Plus-аар түргэн найдвартай илгээнэ.",
      },
      {
        title: "MLBB · DIAMOND",
        tag: "Автомат цэнэглэлт",
        dotClass: "status-dot-good",
        isCash: false,
        minPoints: byCategory("mlbb"),
        desc: "Тоглогчийн ID, Zone ID шалгаад шууд цэнэглэнэ.",
      },
      {
        title: "PUBG / Free Fire / Valorant",
        tag: "Автомат цэнэглэлт",
        dotClass: "status-dot-amber",
        isCash: false,
        minPoints: byCategory("pubg"),
        desc: "UC, DIAMOND, Genshin Crystals болон Valorant код.",
      },
    ];
  }, []);

  return (
    <div className="space-y-24 sm:space-y-28 pb-10">
      {/* ================================================================
          1. PURE-BLACK #000000 CINEMATIC HERO
          - Desktop: full-viewport 100svh centered 3D Quest Core + corner telemetry
          - Mobile: edge-to-edge top-bleed 3D visual melting seamlessly into #000000
          ================================================================ */}
      <section className="relative w-full min-h-[560px] lg:min-h-[calc(100svh-84px)] flex flex-col justify-between overflow-hidden">
        {/* Subtle volumetric emerald-gold ambient aura & dot matrix */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 studio-hero-glow"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 studio-dot-grid"
        />

        <AlabasterSculpture3D
          variant="ambient"
          interactive
          className="absolute inset-0 z-0 h-full w-full"
        />

        {/* Desktop corner micro-telemetry (top row) */}
        <div className="hidden lg:flex relative z-10 w-full max-w-[1280px] mx-auto px-8 pt-6 items-center justify-between text-xs font-mono text-text-muted tabular-nums">
          <span className="inline-flex items-center gap-2">
            <span className="status-dot status-dot-coral status-dot-live" aria-hidden="true" />
            <span>
              {isHydrated && tasksCount > 0
                ? `${tasksCount}+ идэвхтэй даалгавар`
                : "Дотоод судалгаа ба Offerwall"}
            </span>
          </span>
          <span className="inline-flex items-center gap-2 whitespace-nowrap">
            {isHydrated && totalPaidOutMnt > 0 ? (
              <>
                <span className="text-good font-semibold">
                  ~{formatMnt(totalPaidOutMnt)}
                </span>
                <span>олгогдсон</span>
              </>
            ) : (
              <span className="text-good font-semibold">
                10 оноо = 1 ₮ · Шуурхай олголт
              </span>
            )}
            <span className="status-dot status-dot-good" aria-hidden="true" />
          </span>
        </div>

        {/* Center stack */}
        <div className="relative z-10 mx-auto flex w-full max-w-4xl flex-col items-center justify-center px-5 sm:px-6 py-12 sm:py-16 lg:py-14 text-center">
          <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-border-strong bg-surface/90 backdrop-blur-md px-3.5 py-1.5">
            <CandyxenMark className="h-4 w-auto shrink-0" />
            <span className="font-mono text-[11px] font-semibold text-text">
              <span translate="no">{SITE_NAME}</span>
              <span className="text-text-subtle"> · </span>
              <span className="text-text-muted">{SITE_DOMAIN}</span>
            </span>
          </div>

          <h1 className="font-display text-[clamp(2.3rem,5.6vw,4.85rem)] font-extrabold leading-[1.02] tracking-[-0.04em] text-text">
            Даалгавар биелүүлж{" "}
            <span className="text-text-muted font-bold">шагнал ав.</span>
          </h1>

          <p className="mt-4 sm:mt-5 max-w-2xl text-sm sm:text-base text-text-muted leading-relaxed">
            Судалгаа, гадны Offerwall даалгавраас оноо цуглуулаад{" "}
            <strong className="font-semibold text-text">Бэлэн мөнгө</strong>,{" "}
            <strong className="font-semibold text-text">Roblox Robux</strong>,{" "}
            <strong className="font-semibold text-text">MLBB Diamond</strong>{" "}
            болон{" "}
            <strong className="font-semibold text-text">PUBG UC</strong> болгон
            татаарай.
          </p>

          <p className="mt-3.5 inline-flex items-center gap-2 text-xs font-medium text-good">
            <span className="status-dot status-dot-good" aria-hidden="true" />
            <span>
              Хэрэглэгчээс ямар ч мөнгө авахгүй · Telegram луйвар биш
            </span>
          </p>

          <div className="mt-7 flex flex-wrap items-center justify-center gap-3 w-full sm:w-auto">
            <Link
              href="/auth?mode=register"
              className="ink-btn-primary min-h-[48px] w-full sm:w-auto rounded-full px-8 text-sm font-semibold gap-2"
            >
              <span>Эхлэх</span>
              <ArrowRight className="h-4 w-4 ink-arrow" aria-hidden="true" />
            </Link>
            <Link
              href="/auth"
              className="ink-btn-secondary min-h-[48px] w-full sm:w-auto rounded-full px-7 text-sm font-semibold gap-2"
            >
              <LogIn className="h-4 w-4 text-text-muted" aria-hidden="true" />
              <span>Нэвтрэх</span>
            </Link>
          </div>

          {/* Mobile single hairline-divided 2x2 telemetry strip */}
          <div className="mt-9 w-full lg:hidden ink-card overflow-hidden grid grid-cols-2 divide-x divide-y divide-border text-left">
            <div className="p-4">
              <p className="text-[11px] text-text-subtle">Даалгавар</p>
              <p className="mt-1 font-mono text-lg font-bold tabular-nums text-text">
                {tasksCount}+ идэвхтэй
              </p>
            </div>
            <div className="p-4">
              <p className="text-[11px] text-text-subtle">Нийт таталт</p>
              <p className="mt-1 font-mono text-lg font-bold tabular-nums text-good whitespace-nowrap">
                ~{formatMnt(totalPaidOutMnt)}
              </p>
            </div>
            <div className="p-4">
              <p className="text-[11px] text-text-subtle">Ханш</p>
              <p className="mt-1 font-mono text-sm font-bold tabular-nums text-text whitespace-nowrap">
                10 оноо = 1 ₮
              </p>
            </div>
            <div className="p-4">
              <p className="text-[11px] text-text-subtle">Олголт</p>
              <p className="mt-1 inline-flex items-center gap-1.5 font-mono text-sm font-bold text-text">
                <span className="status-dot status-dot-good" aria-hidden="true" />
                IBAN + Roblox
              </p>
            </div>
          </div>
        </div>

        {/* Desktop corner micro-telemetry (bottom row) */}
        <div className="hidden lg:flex relative z-10 w-full max-w-[1280px] mx-auto px-8 pb-6 items-center justify-between text-xs font-mono text-text-subtle tabular-nums">
          <span className="whitespace-nowrap">
            10 оноо = 1 ₮ · {rewardsCount} шагналын төрөл · {formatPoints(usersCount)}+ гишүүн
          </span>
          <span className="inline-flex items-center gap-2 text-text-muted">
            <span className="status-dot status-dot-good" aria-hidden="true" />
            <span>IBAN (16–20) + Roblox Plus шууд</span>
          </span>
        </div>
      </section>

      {/* Below-fold sections constrained cleanly to 1280px */}
      <div className="mx-auto w-full max-w-[1280px] px-4 sm:px-6 lg:px-8 space-y-24 sm:space-y-28">
      {/* ================================================================
          2. INTERACTIVE MINI-UI BENTO STEPS (#how-it-works)
          ================================================================ */}
      <section id="how-it-works" className="scroll-mt-24 space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
          <div className="space-y-1">
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-text">
              Хэрхэн ажилладаг вэ?
            </h2>
            <p className="text-xs sm:text-sm text-text-muted">
              Зөвхөн 3 энгийн алхмаар оноо цуглуулж бодит шагналаа татаарай.
            </p>
          </div>
          <Link
            href="/auth?mode=register"
            className="ink-btn-primary h-10 rounded-full px-5 text-xs font-semibold gap-1.5"
          >
            <span>Эхлэх</span>
            <ArrowRight className="h-3.5 w-3.5 ink-arrow" aria-hidden="true" />
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <SculpturalCard className="p-5 sm:p-6 flex flex-col justify-between gap-5">
            <DepthLayer depth="float" className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-semibold text-accent-text">
                  01
                </span>
                <ClipboardList className="h-4 w-4 text-text-subtle" aria-hidden="true" />
              </div>

              <div className="bento-visual-chip p-3 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-text truncate">
                    <span className="status-dot status-dot-good" aria-hidden="true" />
                    Хэрэглэгчийн судалгаа
                  </span>
                  <span className="font-mono font-bold text-text whitespace-nowrap">
                    +4,500
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-text-subtle font-mono">
                  <span>~3 мин · 32/100 квот</span>
                  <span className="text-good font-semibold whitespace-nowrap">450 ₮</span>
                </div>
              </div>

              <div className="space-y-1.5">
                <h3 className="text-base font-bold text-text">
                  Судалгаа, даалгавар сонгох
                </h3>
                <p className="text-xs sm:text-sm text-text-muted leading-relaxed">
                  Богино судалгаа болон Offerwall даалгавраас өөрт тохирохоо
                  сонгон зааврын дагуу бодитой гүйцэтгэнэ.
                </p>
              </div>
            </DepthLayer>
          </SculpturalCard>

          <SculpturalCard className="p-5 sm:p-6 flex flex-col justify-between gap-5">
            <DepthLayer depth="float" className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-semibold text-accent-text">
                  02
                </span>
                <Award className="h-4 w-4 text-text-subtle" aria-hidden="true" />
              </div>

              <div className="bento-visual-chip p-3 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-text">Gold цол</span>
                  <span className="font-mono font-bold text-good">+6% бонус</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-3">
                  <div className="h-full w-[72%] rounded-full bg-accent" />
                </div>
                <div className="flex items-center justify-between text-[11px] text-text-subtle font-mono">
                  <span>Өдөр тутмын ирц</span>
                  <span>+30 / +150 оноо</span>
                </div>
              </div>

              <div className="space-y-1.5">
                <h3 className="text-base font-bold text-text">
                  Оноо ба цолоо өсгөх
                </h3>
                <p className="text-xs sm:text-sm text-text-muted leading-relaxed">
                  Даалгавар бүрт оноо цуглуулж, идэвхтэй оролцоогоороо цол ахин
                  нэмэлт урамшуулал болон өдрийн бонус авна.
                </p>
              </div>
            </DepthLayer>
          </SculpturalCard>

          <SculpturalCard className="p-5 sm:p-6 flex flex-col justify-between gap-5">
            <DepthLayer depth="float" className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-semibold text-accent-text">
                  03
                </span>
                <Banknote className="h-4 w-4 text-text-subtle" aria-hidden="true" />
              </div>

              <div className="bento-visual-chip p-3 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-text">Бэлэн мөнгө · IBAN</span>
                  <span className="inline-flex items-center gap-1 font-mono font-bold text-good">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Бэлэн
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-text-subtle font-mono">
                  <span>MN•• •••• ••••</span>
                  <span className="font-bold text-text whitespace-nowrap">5,000 ₮</span>
                </div>
              </div>

              <div className="space-y-1.5">
                <h3 className="text-base font-bold text-text">
                  Шагналаа татах
                </h3>
                <p className="text-xs sm:text-sm text-text-muted leading-relaxed">
                  Цуглуулсан оноогоо Бэлэн мөнгө (IBAN), Roblox Robux, MLBB
                  Diamond эсвэл PUBG UC болгон өөрийн дансруу татна.
                </p>
              </div>
            </DepthLayer>
          </SculpturalCard>
        </div>
      </section>

      {/* ================================================================
          3. REWARDS SHOWCASE (#rewards-showcase) — Cash IBAN FIRST
          ================================================================ */}
      <section id="rewards-showcase" className="scroll-mt-24 space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border pb-4">
          <div className="space-y-1">
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-text">
              Шагнал
            </h2>
            <p className="text-xs sm:text-sm text-text-muted">
              10 оноо = 1 ₮ тогтмол ханштай шууд шилжүүлэг.
            </p>
          </div>
          <Link
            href="/auth?mode=register"
            className="ink-btn-ghost h-9 rounded-full px-4 text-xs font-semibold gap-1.5"
          >
            Бүртгүүлээд шагнал үзэх
            <ArrowRight className="h-3.5 w-3.5 ink-arrow" aria-hidden="true" />
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {rewardRails.map((rail) => (
            <SculpturalCard
              key={rail.title}
              className={`p-5 flex flex-col justify-between gap-5 ${
                rail.isCash ? "border-t-2 border-t-accent/70" : ""
              }`}
            >
              <DepthLayer depth="float" className="space-y-3">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-text-muted">
                  <span
                    className={`status-dot ${rail.dotClass}`}
                    aria-hidden="true"
                  />
                  {rail.tag}
                </span>
                <div className="space-y-1.5">
                  <h3 className="text-base font-bold text-text">{rail.title}</h3>
                  <p className="text-xs text-text-muted leading-relaxed">
                    {rail.desc}
                  </p>
                </div>
              </DepthLayer>

              <DepthLayer
                depth="peak"
                className="pt-3.5 border-t border-border flex items-center justify-between gap-2"
              >
                <span className="font-mono text-xs font-semibold tabular-nums text-good whitespace-nowrap">
                  {formatPoints(rail.minPoints)}+ оноо
                </span>
                <Link
                  href="/auth?mode=register"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-accent-text hover:underline group"
                >
                  Эхлэх
                  <ArrowRight
                    className="h-3 w-3 transition-transform group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </Link>
              </DepthLayer>
            </SculpturalCard>
          ))}
        </div>
      </section>

      {/* ================================================================
          4. TRUST & SECURITY ARCHITECTURE (#trust-layers)
          ================================================================ */}
      <RevealIn className="space-y-6">
        <div
          id="trust-layers"
          className="scroll-mt-24 ink-card p-6 sm:p-8 space-y-6"
        >
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-border pb-5">
            <div className="space-y-2 max-w-2xl">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-good">
                <span className="status-dot status-dot-good" aria-hidden="true" />
                Аюулгүй байдлын баталгаа
              </span>
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-text">
                Яагаад бидэнд итгэж болох вэ?
              </h2>
              <p className="text-xs sm:text-sm text-text-muted leading-relaxed">
                Шударга хиймэл оюуны шалгалт, бодит API цэнэглэлт болон
                хэрэглэгчийн хувийн мэдээллийг бүрэн хамгаалсан ил тод систем.
              </p>
            </div>
            <Link
              href="/faq#support"
              className="ink-btn-secondary h-10 rounded-full px-4 text-xs font-semibold gap-1.5 shrink-0 self-start sm:self-auto"
            >
              <span>Тусламж &amp; Хүсэлт илгээх</span>
              <ArrowRight className="h-3.5 w-3.5 ink-arrow" aria-hidden="true" />
            </Link>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:gap-x-8 md:gap-y-6">
            {TRUST_LAYERS.map((pillar) => {
              const Icon = pillar.icon;
              return (
                <article
                  key={pillar.code}
                  className="py-5 first:pt-0 last:pb-0 md:py-0 flex flex-col gap-2.5 border-b border-border md:border-b-0 last:border-b-0 md:pb-6 md:[&:nth-child(n+3)]:pb-0 md:[&:nth-child(-n+2)]:border-b md:[&:nth-child(-n+2)]:border-border"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <Icon
                        className="h-4 w-4 text-accent-text shrink-0"
                        aria-hidden="true"
                      />
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-text-muted">
                        <span
                          className={`status-dot ${pillar.dotClass}`}
                          aria-hidden="true"
                        />
                        {pillar.badge}
                      </span>
                    </div>
                    <span className="font-mono text-xs text-text-subtle">
                      {pillar.code}
                    </span>
                  </div>
                  <h3 className="text-sm sm:text-base font-bold text-text">
                    {pillar.title}
                  </h3>
                  <p className="text-xs sm:text-sm text-text-muted leading-relaxed">
                    {pillar.desc}
                  </p>
                </article>
              );
            })}
          </div>
        </div>
      </RevealIn>
      </div>
    </div>
  );
}
