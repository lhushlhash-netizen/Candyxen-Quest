"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Coins,
  HelpCircle,
  Search,
  ShieldCheck,
} from "lucide-react";
import { useAppStore } from "@/components/AppStoreProvider";
import {
  SculpturalCard,
  DepthLayer,
} from "@/components/studio3d/SculpturalCard";
import { formatMnt, formatPoints, pointsToMnt } from "@/lib/config";
import type { RewardCategory } from "@/lib/types";

type ProofFilter = "all" | RewardCategory;

const PROOF_FILTERS: { key: ProofFilter; label: string }[] = [
  { key: "all", label: "Бүгд" },
  { key: "roblox", label: "Roblox" },
  { key: "mlbb", label: "MLBB" },
  { key: "pubg", label: "PUBG" },
  { key: "freefire", label: "Free Fire" },
  { key: "genshin", label: "Genshin" },
  { key: "valorant", label: "Valorant" },
  { key: "cash", label: "Бэлэн мөнгө" },
];

const CATEGORY_LABELS: Record<RewardCategory, string> = {
  roblox: "Roblox Robux",
  mlbb: "MLBB DIAMOND",
  pubg: "PUBG UC",
  freefire: "Free Fire",
  genshin: "Genshin Impact",
  valorant: "Valorant",
  cash: "Бэлэн мөнгө",
};

const CATEGORY_BADGE_CLASSES: Record<RewardCategory, string> = {
  roblox: "border-border-strong bg-surface-2 text-text",
  mlbb: "border-border-strong bg-surface-2 text-text",
  pubg: "border-gold/40 bg-gold/10 text-gold",
  freefire: "border-border-strong bg-surface-2 text-text",
  genshin: "border-border-strong bg-surface-2 text-text",
  valorant: "border-danger/35 bg-danger/10 text-danger",
  cash: "border-good/35 bg-good/10 text-good",
};

function detectProofCategory(rewardTitle: string): RewardCategory {
  const lower = rewardTitle.toLowerCase();
  if (lower.includes("roblox") || lower.includes("robux")) return "roblox";
  if (lower.includes("free fire") || lower.includes("ff_")) return "freefire";
  if (lower.includes("mlbb") || lower.includes("diamond")) {
    return "mlbb";
  }
  if (lower.includes("pubg") || lower.includes("uc")) return "pubg";
  if (lower.includes("genshin") || lower.includes("welkin")) return "genshin";
  if (lower.includes("valorant") || lower.includes("vp")) return "valorant";
  return "cash";
}

export default function ProofsPage() {
  const { proofs, isAuthenticated } = useAppStore();
  const [filter, setFilter] = useState<ProofFilter>("all");
  const [query, setQuery] = useState("");

  const enrichedProofs = useMemo(
    () =>
      proofs.map((p) => ({
        ...p,
        category: detectProofCategory(p.rewardTitle),
      })),
    [proofs]
  );

  const stats = useMemo(() => {
    const totalPoints = proofs.reduce((sum, p) => sum + p.pointsCost, 0);
    const totalCount = proofs.length;
    const avgPoints = totalCount > 0 ? Math.round(totalPoints / totalCount) : 0;
    return {
      totalMnt: pointsToMnt(totalPoints),
      totalCount,
      avgMnt: pointsToMnt(avgPoints),
    };
  }, [proofs]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return enrichedProofs.filter((p) => {
      if (filter !== "all" && p.category !== filter) return false;
      if (!q) return true;
      const hay = `${p.maskedUser} ${p.rewardTitle} ${p.dateLabel}`.toLowerCase();
      return hay.includes(q);
    });
  }, [enrichedProofs, filter, query]);

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-text-muted hover:text-text"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Нүүр хуудас руу буцах
        </Link>
        <div className="flex items-center gap-2.5">
          <Link
            href="/faq"
            className="ink-btn-secondary h-8 rounded-full px-3.5 text-xs font-semibold gap-1.5"
          >
            <HelpCircle className="h-3.5 w-3.5 text-accent-text" aria-hidden="true" />
            <span>Түгээмэл асуулт</span>
          </Link>
          <Link
            href={isAuthenticated ? "/redeem" : "/auth?mode=register"}
            className="ink-btn-primary h-8 rounded-full px-4 text-xs font-semibold gap-1.5"
          >
            <span>{isAuthenticated ? "Шагнал татах" : "Эхлэх"}</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>

      {/* Header + 3 KPI Bento Strip */}
      <SculpturalCard className="p-6 sm:p-7 space-y-5">
        <DepthLayer depth="float" className="space-y-3">
          <div className="inline-flex items-center gap-2 rounded-full border border-good/35 bg-good/10 px-3 py-1 text-[11px] font-semibold text-good">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Бодит шилжүүлэг · Хувийн мэдээлэл нууцалсан</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-text">
            Төлөгдсөн шагналын самбар
          </h1>
          <p className="text-xs sm:text-sm text-text-muted max-w-2xl leading-relaxed">
            Хэрэглэгчдийн татсан Roblox Plus Send, MLBB DIAMOND, PUBG UC болон
            банкны шилжүүлгийн баталгаажсан бүртгэл. Хэрэглэгчийн нэр
            болон тоглоомын ID нь нууцлалын үүднээс хэсэгчлэн халхлагдсан болно.
          </p>
        </DepthLayer>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-px overflow-hidden rounded-2xl border border-border bg-border">
          <div className="bg-surface p-4 sm:p-5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-text-subtle">
              Нийт олгосон дүн
            </p>
            <p className="mt-1 font-mono text-2xl font-extrabold tabular-nums text-good">
              ~{formatMnt(stats.totalMnt)}
            </p>
          </div>
          <div className="bg-surface p-4 sm:p-5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-text-subtle">
              Баталгаажсан олголт
            </p>
            <p className="mt-1 font-mono text-2xl font-extrabold tabular-nums text-text">
              {stats.totalCount}+
            </p>
          </div>
          <div className="bg-surface p-4 sm:p-5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-text-subtle">
              Дундаж шилжүүлэг
            </p>
            <p className="mt-1 font-mono text-2xl font-extrabold tabular-nums text-accent-text">
              ~{formatMnt(stats.avgMnt)}
            </p>
          </div>
        </div>
      </SculpturalCard>

      {/* Filter Pills + Search */}
      <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {PROOF_FILTERS.map((f) => {
            const active = filter === f.key;
            return (
              <button
                key={f.key}
                type="button"
                onClick={() => setFilter(f.key)}
                className={`min-h-[34px] rounded-full border px-3.5 text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? "border-accent-border bg-accent text-accent-fg"
                    : "border-border bg-surface text-text-muted hover:text-text hover:border-border-strong"
                }`}
              >
                {f.label}
              </button>
            );
          })}
        </div>

        <div className="relative flex items-center sm:w-64">
          <Search
            className="pointer-events-none absolute left-3.5 h-3.5 w-3.5 text-text-subtle"
            aria-hidden="true"
          />
          <label htmlFor="proofs_search_input" className="visually-hidden">
            Баримтаас хайх
          </label>
          <input
            id="proofs_search_input"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Шагнал эсвэл нэрээр хайх..."
            className="h-9 w-full rounded-full border border-border bg-surface pl-9 pr-3.5 text-xs text-text placeholder:text-text-subtle focus:border-accent focus:outline-none"
          />
        </div>
      </section>

      {/* Verified Payout Rows */}
      <section className="ink-card overflow-hidden">
        <div className="hidden md:grid grid-cols-12 gap-3 border-b border-border bg-surface-2 px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-text-subtle">
          <span className="col-span-3">Хэрэглэгч</span>
          <span className="col-span-4">Шагнал ба Төрөл</span>
          <span className="col-span-2 text-right">Оноо / Дүн</span>
          <span className="col-span-2 text-right">Огноо</span>
          <span className="col-span-1 text-right">Төлөв</span>
        </div>

        {filtered.length === 0 ? (
          <div className="p-8 text-center space-y-1.5">
            <p className="text-sm font-semibold text-text">
              Тохирох баримт олдсонгүй
            </p>
            <p className="text-xs text-text-muted">
              Шүүлтүүрээ цэвэрлээд бүх олголтыг хараарай.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-border">
            {filtered.map((item) => (
              <div
                key={item.id}
                className="flex flex-col md:grid md:grid-cols-12 md:items-center gap-2.5 md:gap-3 px-4 sm:px-5 py-3.5 hover:bg-surface-2/40 transition-colors text-xs"
              >
                <div className="md:col-span-3 flex items-center justify-between md:justify-start gap-2 min-w-0">
                  <span className="font-mono font-bold text-text truncate">
                    {item.maskedUser}
                  </span>
                  <span className="md:hidden inline-flex items-center gap-1 rounded-full border border-good/35 bg-good/10 px-2 py-0.5 text-[10px] font-semibold text-good shrink-0">
                    <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                    Олгосон
                  </span>
                </div>

                <div className="md:col-span-4 flex flex-wrap items-center gap-2 min-w-0">
                  <span
                    className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold shrink-0 ${CATEGORY_BADGE_CLASSES[item.category]}`}
                  >
                    {CATEGORY_LABELS[item.category]}
                  </span>
                  <span className="font-semibold text-text truncate">
                    {item.rewardTitle}
                  </span>
                </div>

                <div className="md:col-span-2 flex items-center justify-between md:justify-end gap-2 font-mono tabular-nums">
                  <span className="inline-flex items-center gap-1 font-bold text-accent-text">
                    <Coins className="h-3.5 w-3.5 md:hidden" aria-hidden="true" />
                    {formatPoints(item.pointsCost)} оноо
                  </span>
                  <span className="text-[11px] text-text-muted">
                    (~{formatMnt(pointsToMnt(item.pointsCost))})
                  </span>
                </div>

                <div className="md:col-span-2 md:text-right text-[11px] text-text-muted tabular-nums">
                  {item.dateLabel}
                </div>

                <div className="hidden md:flex md:col-span-1 justify-end">
                  <span className="inline-flex items-center gap-1 rounded-full border border-good/35 bg-good/10 px-2 py-0.5 text-[10px] font-semibold text-good">
                    <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                    Олгосон
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
