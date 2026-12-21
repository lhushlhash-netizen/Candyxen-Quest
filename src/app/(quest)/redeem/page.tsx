"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { motion } from "motion/react";
import {
  ArrowRight,
  Banknote,
  CheckCircle2,
  Crosshair,
  Flame,
  Gamepad2,
  Gem,
  Loader2,
  Search,
  ShieldAlert,
  Sparkles,
  Swords,
  Target,
  X,
} from "lucide-react";
import { useAppStore } from "@/components/AppStoreProvider";
import { StudioModal } from "@/components/overlay/StudioModal";
import { launchRewardBurst } from "@/components/studio3d/TactileAction";
import {
  SculpturalCard,
  DepthLayer,
} from "@/components/studio3d/SculpturalCard";
import {
  BANK_OPTIONS,
  type CommercialBankCode,
  formatIbanDisplay,
  getBankLabel,
  isValidMongolianIban,
} from "@/lib/banks";
import { formatPoints, REWARDS } from "@/lib/config";
import type { RewardCatalogItem, RewardCategory } from "@/lib/types";

const REWARD_FILTERS: { key: "all" | RewardCategory; label: string }[] = [
  { key: "all", label: "Бүгд" },
  { key: "cash", label: "Бэлэн мөнгө" },
  { key: "mlbb", label: "Mobile Legends" },
  { key: "pubg", label: "PUBG Mobile" },
  { key: "roblox", label: "Roblox" },
  { key: "freefire", label: "Free Fire" },
  { key: "genshin", label: "Genshin" },
  { key: "valorant", label: "Valorant" },
];

const CATEGORY_VISUAL: Record<
  RewardCategory,
  {
    label: string;
    icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  }
> = {
  mlbb: { label: "Mobile Legends", icon: Gem },
  pubg: { label: "PUBG Mobile", icon: Crosshair },
  roblox: { label: "Roblox Plus Send", icon: Gamepad2 },
  freefire: { label: "Free Fire", icon: Flame },
  genshin: { label: "Genshin Impact", icon: Sparkles },
  valorant: { label: "Valorant", icon: Swords },
  cash: { label: "Бэлэн мөнгө", icon: Banknote },
};

interface VerifiedMlbbProfile {
  roleId: number;
  zoneId: number;
  name: string;
  country?: string | null;
  regionSupported?: boolean;
  regionChecked?: boolean;
  regionLabel?: string | null;
}

const ROBLOX_PLUS_WARNING = (
  <div className="rounded-xl border border-gold/35 bg-gold/10 p-3.5 text-xs space-y-1.5">
    <p className="font-bold text-gold flex items-center gap-1.5">
      <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
      Roblox Plus Send анхааруулга
    </p>
    <ul className="list-disc pl-5 space-y-1 text-text-muted leading-relaxed">
      <li>
        <strong>16+ нас:</strong> Roblox хаяг дээр <strong>Age Check</strong>{" "}
        баталгаажуулсан байх.
      </li>
      <li>
        <strong>16-аас доош нас:</strong> Эцэг эх / Асран хамгаалагчийн хаяг (
        <strong>Parent account</strong>) холбогдсон бөгөөд 7 хоногийн дотор{" "}
        <strong>Approve</strong> хийх шаардлагатай.
      </li>
      <li>
        Display Name бус жинхэнэ <code>@Username</code> оруулна уу.
      </li>
    </ul>
  </div>
);

export default function RedeemPage() {
  const {
    user,
    isAuthenticated,
    canRequestPayout,
    goalRewardKey,
    setGoalRewardKey,
    requestRedemption,
    updateSavedBankAccount,
  } = useAppStore();
  const [inlineBankCode, setInlineBankCode] = useState<CommercialBankCode>("KHAN");
  const [inlineIban, setInlineIban] = useState("");
  const [inlineHolder, setInlineHolder] = useState("");
  const [inlineBankSaving, setInlineBankSaving] = useState(false);
  const [inlineBankError, setInlineBankError] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | RewardCategory>("all");
  const [selectedReward, setSelectedReward] =
    useState<RewardCatalogItem | null>(null);
  const [destination, setDestination] = useState("");
  const [confirmedOrder, setConfirmedOrder] = useState(false);
  const [submittingRedemption, setSubmittingRedemption] = useState(false);
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(
    null
  );

  // MLBB codeless direct verification state
  const [mlbbRoleId, setMlbbRoleId] = useState("");
  const [mlbbZoneId, setMlbbZoneId] = useState("");
  const [mlbbLoading, setMlbbLoading] = useState(false);
  const [mlbbUpstreamUnavailable, setMlbbUpstreamUnavailable] = useState(false);
  const [mlbbNotice, setMlbbNotice] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [mlbbVerified, setMlbbVerified] = useState<VerifiedMlbbProfile | null>(
    null
  );
  const [mlbbRegionBlocked, setMlbbRegionBlocked] =
    useState<VerifiedMlbbProfile | null>(null);
  const mlbbAbortRef = useRef<AbortController | null>(null);
  const mlbbSeqRef = useRef(0);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 10_000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const filteredRewards = useMemo(() => {
    if (filter === "all") return REWARDS;
    return REWARDS.filter((r) => r.category === filter);
  }, [filter]);

  const resetModalInputs = useCallback(() => {
    mlbbAbortRef.current?.abort();
    mlbbAbortRef.current = null;
    mlbbSeqRef.current += 1;
    setDestination("");
    setConfirmedOrder(false);
    setMlbbRoleId("");
    setMlbbZoneId("");
    setMlbbLoading(false);
    setMlbbUpstreamUnavailable(false);
    setMlbbNotice(null);
    setMlbbVerified(null);
    setMlbbRegionBlocked(null);
  }, []);

  const verifyMlbbAccount = useCallback(
    async (
      rawRole: string,
      rawZone: string
    ): Promise<VerifiedMlbbProfile | "unavailable" | null> => {
      const r = rawRole.trim();
      const z = rawZone.trim();
      if (!/^\d{5,12}$/.test(r) || !/^\d{3,6}$/.test(z)) {
        setMlbbVerified(null);
        setMlbbNotice({
          ok: false,
          text: "Player ID (5–12 орон) болон Zone ID (3–6 орон) тоон утгаа оруулна уу.",
        });
        return null;
      }

      mlbbAbortRef.current?.abort();
      const controller = new AbortController();
      mlbbAbortRef.current = controller;
      const seq = ++mlbbSeqRef.current;

      setMlbbLoading(true);
      setMlbbNotice(null);
      setMlbbRegionBlocked(null);

      try {
        const resp = await fetch("/api/verify-mlbb", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ roleId: r, zoneId: z }),
          signal: controller.signal,
        });
        if (seq !== mlbbSeqRef.current) return null;

        const data = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          upstreamUnavailable?: boolean;
          regionRestricted?: boolean;
          profile?: VerifiedMlbbProfile;
        };

        if (data.regionRestricted || resp.status === 422) {
          setMlbbVerified(null);
          setMlbbRegionBlocked(data.profile ?? null);
          setMlbbUpstreamUnavailable(false);
          setMlbbNotice({
            ok: false,
            text:
              data.error ??
              "Энэ бүсийн MLBB хаягт цэнэглэх боломжгүй байна.",
          });
          return null;
        }

        if (data.upstreamUnavailable || resp.status === 503) {
          setMlbbVerified(null);
          setMlbbRegionBlocked(null);
          setMlbbUpstreamUnavailable(true);
          setMlbbNotice({
            ok: false,
            text:
              data.error ??
              "MLBB шалгах сервер түр завгүй байна. Та ID-гаа нягтлаад шууд илгээж болно.",
          });
          return "unavailable";
        }

        if (!resp.ok || !data.ok || !data.profile) {
          setMlbbVerified(null);
          setMlbbRegionBlocked(null);
          setMlbbUpstreamUnavailable(false);
          setMlbbNotice({
            ok: false,
            text:
              data.error ??
              "Тоглогчийн ID эсвэл Бүсийн ID олдсонгүй. Дугаараа шалгаад дахин оролдоно уу.",
          });
          return null;
        }

        setMlbbRegionBlocked(null);
        setMlbbVerified(data.profile);
        setMlbbUpstreamUnavailable(false);
        setMlbbNotice(null);
        return data.profile;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return null;
        }
        if (seq !== mlbbSeqRef.current) return null;
        setMlbbVerified(null);
        setMlbbUpstreamUnavailable(true);
        setMlbbNotice({
          ok: false,
          text: "MLBB сервертэй холбогдож чадсангүй. Та ID-гаа нягтлаад шууд илгээж болно.",
        });
        return "unavailable";
      } finally {
        if (seq === mlbbSeqRef.current) {
          setMlbbLoading(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    if (selectedReward?.category !== "mlbb") return;
    const r = mlbbRoleId.trim();
    const z = mlbbZoneId.trim();
    if (
      !/^\d{5,12}$/.test(r) ||
      !/^\d{3,6}$/.test(z) ||
      mlbbVerified ||
      mlbbRegionBlocked ||
      mlbbNotice ||
      mlbbLoading ||
      mlbbUpstreamUnavailable
    ) {
      return;
    }

    const timer = window.setTimeout(() => {
      void verifyMlbbAccount(r, z);
    }, 550);

    return () => window.clearTimeout(timer);
  }, [
    selectedReward?.category,
    mlbbRoleId,
    mlbbZoneId,
    mlbbVerified,
    mlbbRegionBlocked,
    mlbbNotice,
    mlbbLoading,
    mlbbUpstreamUnavailable,
    verifyMlbbAccount,
  ]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedReward || !confirmedOrder || submittingRedemption) return;

    let finalDestination = destination.trim();

    if (selectedReward.category === "mlbb") {
      if (mlbbRegionBlocked) return;
      const r = mlbbRoleId.trim();
      const z = mlbbZoneId.trim();
      if (!/^\d{5,12}$/.test(r) || !/^\d{3,6}$/.test(z)) {
        setMlbbNotice({
          ok: false,
          text: "MLBB Player ID (5–12 орон) болон Zone ID (3–6 орон)-г зөв оруулна уу.",
        });
        return;
      }

      setSubmittingRedemption(true);
      try {
        let activeProfile = mlbbVerified;
        let allowUnverified = mlbbUpstreamUnavailable;

        if (!activeProfile && !allowUnverified) {
          const checkResult = await verifyMlbbAccount(r, z);
          if (checkResult === "unavailable") {
            allowUnverified = true;
          } else if (checkResult) {
            activeProfile = checkResult;
          } else {
            return;
          }
        }

        finalDestination = activeProfile
          ? `${activeProfile.roleId} (${activeProfile.zoneId}) · ${activeProfile.name}`
          : `${r} (${z})`;

        const res = await requestRedemption(selectedReward.key, finalDestination);
        setToast({ ok: res.ok, text: res.message });
        if (res.ok) {
          launchRewardBurst(null, "ХҮСЭЛТ ИЛГЭЭЛЭЭ ✓");
          setSelectedReward(null);
          resetModalInputs();
        } else {
          setMlbbNotice({ ok: false, text: res.message });
        }
      } finally {
        setSubmittingRedemption(false);
      }
      return;
    } else if (selectedReward.category === "pubg") {
      if (!/^\d{8,12}$/.test(finalDestination)) {
        setToast({
          ok: false,
          text: "PUBG Mobile Character ID (8–12 оронтой тоо) зөв оруулна уу.",
        });
        return;
      }
    } else if (selectedReward.category === "freefire") {
      if (!/^\d{5,15}$/.test(finalDestination)) {
        setToast({
          ok: false,
          text: "Free Fire Player ID (5–15 оронтой тоо) зөв оруулна уу.",
        });
        return;
      }
    } else if (selectedReward.category === "genshin") {
      if (
        !/^\d{8,12}(?:\s*(?:\((?:asia|eu|europe|na|america|tw_hk_mo|tw|hk|mo)\)|(?:asia|eu|europe|na|america|tw_hk_mo|tw|hk|mo)))?$/i.test(
          finalDestination
        )
      ) {
        setToast({
          ok: false,
          text: "Genshin Impact UID (8–12 оронтой тоо, жнь: 800123456 (Asia)) зөв оруулна уу.",
        });
        return;
      }
    } else if (selectedReward.category === "roblox") {
      if (!/^@?[a-zA-Z0-9_]{3,20}$/.test(finalDestination)) {
        setToast({
          ok: false,
          text: "Roblox @Username (3–20 латин үсэг, тоо эсвэл _) зөв оруулна уу.",
        });
        return;
      }
    } else if (selectedReward.category === "valorant") {
      if (!/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(finalDestination)) {
        setToast({
          ok: false,
          text: "Код хүлээн авах хүчинтэй и-мэйл хаяг оруулна уу.",
        });
        return;
      }
    } else if (selectedReward.category === "cash") {
      const saved = user.savedBankAccount;
      if (!saved) {
        setToast({
          ok: false,
          text: "Эхлээд Профайл хэсэгт банкны дансаа хадгална уу.",
        });
        return;
      }
      finalDestination = `${getBankLabel(saved.bankCode)} · ${saved.accountNumber} · ${saved.holderName}`;
    }

    setSubmittingRedemption(true);
    try {
      const res = await requestRedemption(selectedReward.key, finalDestination);
      setToast({ ok: res.ok, text: res.message });
      if (res.ok) {
        launchRewardBurst(null, "ХҮСЭЛТ ИЛГЭЭЛЭЭ ✓");
        setSelectedReward(null);
        resetModalInputs();
      }
    } finally {
      setSubmittingRedemption(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Rewards Header */}
      <section className="ink-card relative overflow-hidden p-5 sm:p-7">
        <div className="space-y-2 max-w-2xl">
          <div className="flex flex-wrap items-center gap-3 text-xs font-mono">
            <span className="inline-flex items-center gap-1.5 text-good">
              <span className="status-dot status-dot-good status-dot-live" aria-hidden="true" />
              Шууд олголт идэвхтэй
            </span>
            <span className="text-text-subtle tabular-nums whitespace-nowrap">
              10 оноо = 1 ₮
            </span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-text">
            Шагналын сан · Бэлэн мөнгө &amp; Тоглоом
          </h1>
          <p className="text-xs sm:text-sm text-text-muted leading-relaxed">
            Монгол IBAN (16–20 тэмдэгт) данс руу бэлэн мөнгө эсвэл Roblox Plus Send, MLBB, PUBG, Free Fire цэнэглэлт шууд татаарай.
          </p>
        </div>
      </section>
      {isAuthenticated && !canRequestPayout && (
        <div className="flex items-start gap-2.5 rounded-xl border border-gold/35 bg-gold/10 px-4 py-3 text-xs text-gold">
          <ShieldAlert
            className="h-4 w-4 shrink-0 mt-0.5"
            aria-hidden="true"
          />
          <span>
            Анхны шагнал татахын өмнө дор хаяж 1 судалгаа эсвэл баталгаажсан
            даалгавар биелүүлсэн байх шаардлагатай.
          </span>
        </div>
      )}

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`flex items-center justify-between gap-2 rounded-xl border px-4 py-3 text-sm font-medium ${
            toast.ok
              ? "border-good/40 bg-good/10 text-good"
              : "border-danger/40 bg-danger/10 text-danger"
          }`}
        >
          <span>{toast.text}</span>
          <button
            type="button"
            aria-label="Мэдэгдэл хаах"
            onClick={() => setToast(null)}
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg opacity-75 hover:opacity-100 cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      <div className="overflow-x-auto no-scrollbar pb-1">
        <div
          role="group"
          aria-label="Шагналын ангилал"
          className="nav-dock min-w-max"
        >
          {REWARD_FILTERS.map((f) => {
            const active = filter === f.key;
            const count =
              f.key === "all"
                ? REWARDS.length
                : REWARDS.filter((r) => r.category === f.key).length;
            return (
              <button
                key={f.key}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(f.key)}
                className={`relative inline-flex min-h-[34px] items-center gap-1.5 rounded-full px-3.5 py-1 text-xs cursor-pointer whitespace-nowrap ${
                  active
                    ? "text-text font-semibold"
                    : "text-text-muted hover:text-text font-medium"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="redeem-filter-pill"
                    transition={{
                      type: "spring",
                      stiffness: 460,
                      damping: 36,
                    }}
                    className="absolute inset-0 -z-10 rounded-full bg-surface border border-border-strong shadow-xs"
                  />
                )}
                {active && (
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 rounded-full bg-coral shrink-0"
                  />
                )}
                <span>{f.label}</span>
                <span className="font-mono text-[10px] text-text-subtle">
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredRewards.map((item) => {
          const canAfford = user.pointsBalance >= item.pointsCost;
          const isGoal = goalRewardKey === item.key;
          const pct = Math.min(
            100,
            Math.max(0, Math.round((user.pointsBalance / item.pointsCost) * 100))
          );
          const missingPoints = Math.max(
            0,
            item.pointsCost - user.pointsBalance
          );
          const vis = CATEGORY_VISUAL[item.category];
          const Icon = vis.icon;
          const isCash = item.category === "cash";

          return (
            <SculpturalCard
              as="article"
              key={item.key}
              className={`flex flex-col justify-between p-5 ${
                isCash ? "border-t-2 border-t-accent/70" : ""
              } ${
                isGoal ? "border-accent-border ring-1 ring-accent-border" : ""
              }`}
            >
              <DepthLayer depth="float">
                <div className="flex items-start justify-between gap-2 mb-3">
                  <span
                    className={`inline-flex h-10 w-10 items-center justify-center rounded-xl border ${
                      isCash
                        ? "border-good/30 bg-good/10 text-good"
                        : "border-border-strong bg-surface-2 text-accent-text"
                    }`}
                  >
                    <Icon className="h-5 w-5" aria-hidden={true} />
                  </span>
                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    {item.badge && (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-2 px-2.5 py-0.5 text-[11px] font-medium text-text-muted">
                        <span className="status-dot status-dot-coral" aria-hidden="true" />
                        {item.badge}
                      </span>
                    )}
                    {isAuthenticated && (
                      <button
                        type="button"
                        onClick={(e) => {
                          setGoalRewardKey(isGoal ? null : item.key);
                          launchRewardBurst(
                            e.currentTarget,
                            isGoal ? "ЗОРИЛТ ХАССАН" : "ЗОРИЛТ ✓"
                          );
                        }}
                        aria-pressed={isGoal}
                        className={`inline-flex min-h-[28px] items-center gap-1 rounded-md border px-2.5 py-0.5 text-[11px] font-medium transition-colors cursor-pointer ${
                          isGoal
                            ? "border-border-strong bg-surface-2 text-text"
                            : "border-border text-text-muted hover:text-text hover:border-border-strong"
                        }`}
                      >
                        <Target className="h-3 w-3" aria-hidden="true" />
                        {isGoal ? "Зорилт ✓" : "Зорилт"}
                      </button>
                    )}
                  </div>
                </div>

                <h2 className="text-base font-bold text-text leading-snug">
                  {item.title}
                </h2>
                <p className="text-xs text-text-muted mt-1.5 leading-relaxed">
                  {item.note}
                </p>
              </DepthLayer>

              <div className="mt-4 pt-3.5 border-t border-border space-y-3">
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-medium tabular-nums">
                    <span
                      className={
                        canAfford
                          ? "inline-flex items-center gap-1.5 font-semibold text-good"
                          : "text-text-muted"
                      }
                    >
                      {canAfford && (
                        <span className="status-dot status-dot-good" aria-hidden="true" />
                      )}
                      {canAfford
                        ? "Боломжтой"
                        : `${formatPoints(missingPoints)} оноо дутуу`}
                    </span>
                    <span className="text-text-subtle">{pct}%</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-3">
                    <div
                      className={`h-full rounded-full ${
                        canAfford ? "bg-good" : "bg-accent"
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <p className="font-mono text-sm font-bold tabular-nums text-accent-text">
                    {formatPoints(item.pointsCost)} оноо
                  </p>

                  <button
                    type="button"
                    disabled={!canAfford}
                    onClick={() => {
                      resetModalInputs();
                      setSelectedReward(item);
                    }}
                    className={`min-h-[36px] rounded-full px-5 py-1.5 text-xs font-semibold gap-1.5 ${
                      canAfford
                        ? "ink-btn-primary cursor-pointer"
                        : "bg-surface-2 border border-border text-text-subtle cursor-not-allowed"
                    }`}
                  >
                    <span>{canAfford ? "Татах" : "Дутуу"}</span>
                    {canAfford && (
                      <ArrowRight
                        className="h-3.5 w-3.5 ink-arrow"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                </div>
              </div>
            </SculpturalCard>
          );
        })}
      </section>

      <StudioModal
        open={Boolean(selectedReward)}
        onClose={() => {
          setSelectedReward(null);
          resetModalInputs();
        }}
        labelledBy="redeem-modal-title"
      >
        {selectedReward && (
          <div className="p-5 sm:p-6">
            <div className="flex items-start justify-between gap-3 mb-3">
              <div>
                <span className="font-mono text-xs font-extrabold tabular-nums text-accent-text">
                  {formatPoints(selectedReward.pointsCost)} оноо
                </span>
                <h1
                  id="redeem-modal-title"
                  className="font-display text-base sm:text-lg font-bold text-text mt-0.5"
                >
                  {selectedReward.title}
                </h1>
              </div>
              <button
                type="button"
                aria-label="Цонх хаах"
                onClick={() => {
                  setSelectedReward(null);
                  resetModalInputs();
                }}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-muted hover:bg-surface-2 hover:text-text cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <p className="rounded-xl border border-border bg-surface-2 p-3 text-xs text-text-muted leading-relaxed mb-4">
              {selectedReward.note}
            </p>

            <form onSubmit={handleSubmit} className="space-y-3.5">
              {selectedReward.regionWarning && (
                <div className="flex items-start gap-2 rounded-xl border border-gold/35 bg-gold/10 p-3 text-xs text-gold leading-relaxed">
                  <ShieldAlert
                    className="h-4 w-4 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <span>{selectedReward.regionWarning}</span>
                </div>
              )}

              {selectedReward.category === "mlbb" ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-3 gap-2.5">
                    <div className="col-span-2">
                      <label
                        htmlFor="mlbb_role_id"
                        className="block text-xs font-semibold text-text mb-1"
                      >
                        Тоглогчийн ID (Player ID)
                      </label>
                      <input
                        id="mlbb_role_id"
                        type="text"
                        inputMode="numeric"
                        spellCheck={false}
                        required
                        value={mlbbRoleId}
                        onChange={(e) => {
                          mlbbAbortRef.current?.abort();
                          mlbbAbortRef.current = null;
                          mlbbSeqRef.current += 1;
                          setMlbbRoleId(e.target.value.replace(/\D/g, ""));
                          setMlbbLoading(false);
                          setMlbbVerified(null);
                          setMlbbRegionBlocked(null);
                          setMlbbNotice(null);
                          setMlbbUpstreamUnavailable(false);
                        }}
                        placeholder="123456789…"
                        className="ink-input font-mono"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="mlbb_zone_id"
                        className="block text-xs font-semibold text-text mb-1"
                      >
                        Бүсийн ID
                      </label>
                      <input
                        id="mlbb_zone_id"
                        type="text"
                        inputMode="numeric"
                        spellCheck={false}
                        required
                        value={mlbbZoneId}
                        onChange={(e) => {
                          mlbbAbortRef.current?.abort();
                          mlbbAbortRef.current = null;
                          mlbbSeqRef.current += 1;
                          setMlbbZoneId(e.target.value.replace(/\D/g, ""));
                          setMlbbLoading(false);
                          setMlbbVerified(null);
                          setMlbbRegionBlocked(null);
                          setMlbbNotice(null);
                          setMlbbUpstreamUnavailable(false);
                        }}
                        placeholder="1234…"
                        className="ink-input font-mono"
                      />
                    </div>
                  </div>

                  {!mlbbVerified && (
                    <button
                      id="mlbb_check_btn"
                      type="button"
                      disabled={mlbbLoading}
                      onClick={() =>
                        void verifyMlbbAccount(mlbbRoleId, mlbbZoneId)
                      }
                      className="ink-btn-secondary w-full min-h-[40px] gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold disabled:opacity-50 cursor-pointer"
                    >
                      {mlbbLoading ? (
                        <Loader2
                          className="h-3.5 w-3.5 animate-spin text-accent-text"
                          aria-hidden="true"
                        />
                      ) : (
                        <Search
                          className="h-3.5 w-3.5 text-accent-text"
                          aria-hidden="true"
                        />
                      )}
                      {mlbbLoading ? "Шалгаж байна…" : "Хаяг шалгах"}
                    </button>
                  )}

                  {mlbbVerified && (
                    <div className="rounded-xl border border-good/35 bg-good/10 p-3 text-xs space-y-0.5">
                      <p className="font-bold text-good flex items-center gap-1.5">
                        <CheckCircle2
                          className="h-4 w-4 shrink-0"
                          aria-hidden="true"
                        />
                        Баталгаажсан: {mlbbVerified.name}
                      </p>
                      <p className="text-text-muted tabular-nums font-mono">
                        ID: {mlbbVerified.roleId} ({mlbbVerified.zoneId})
                        {mlbbVerified.country
                          ? ` · Бүс: ${mlbbVerified.country} (Цэнэглэх боломжтой)`
                          : ""}
                      </p>
                    </div>
                  )}

                  {mlbbRegionBlocked && (
                    <div
                      role="alert"
                      className="rounded-xl border border-danger/40 bg-danger/10 p-3 text-xs space-y-1 text-danger"
                    >
                      <p className="font-bold flex items-center gap-1.5">
                        <ShieldAlert
                          className="h-4 w-4 shrink-0"
                          aria-hidden="true"
                        />
                        Цэнэглэх боломжгүй бүс
                      </p>
                      <p className="font-mono tabular-nums text-text">
                        {mlbbRegionBlocked.name} · ID:{" "}
                        {mlbbRegionBlocked.roleId} ({mlbbRegionBlocked.zoneId})
                        {" · "}Бүс:{" "}
                        <strong>
                          {mlbbRegionBlocked.regionLabel ??
                            mlbbRegionBlocked.country}
                        </strong>
                      </p>
                      <p className="text-danger/95 leading-relaxed">
                        {mlbbNotice?.text ??
                          "Энэ бүсийн MLBB хаягт цэнэглэх боломжгүй байна."}
                      </p>
                    </div>
                  )}

                  {mlbbNotice && !mlbbVerified && !mlbbRegionBlocked && (
                    <div
                      className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-xs ${
                        mlbbNotice.ok
                          ? "border-good/35 bg-good/10 text-good"
                          : "border-danger/35 bg-danger/10 text-danger"
                      }`}
                    >
                      <ShieldAlert
                        className="h-4 w-4 shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                      <span>{mlbbNotice.text}</span>
                    </div>
                  )}
                </div>
              ) : selectedReward.category === "cash" ? (
                <div className="space-y-3">
                  <div className="flex items-start gap-2 rounded-xl border border-gold/35 bg-gold/10 p-3 text-xs text-gold leading-relaxed">
                    <ShieldAlert
                      className="h-4 w-4 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <span>
                      Хаан Банк болон бусад арилжааны банкны данс руу шилжүүлэхэд
                      банк хоорондын <strong>50–200 ₮</strong> шимтгэл
                      суутгагдана.
                    </span>
                  </div>

                  {user.savedBankAccount ? (
                    <div className="rounded-xl border border-good/35 bg-good/10 p-3.5 text-xs space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-bold text-good flex items-center gap-1.5">
                          <CheckCircle2
                            className="h-4 w-4 shrink-0"
                            aria-hidden="true"
                          />
                          Хадгалсан банкны данс
                        </p>
                        <Link
                          href="/profile#bank-payout"
                          onClick={() => {
                            setSelectedReward(null);
                            resetModalInputs();
                          }}
                          className="text-[11px] font-semibold text-accent-text hover:underline"
                        >
                          Данс солих →
                        </Link>
                      </div>
                      <div className="grid grid-cols-1 gap-1 text-text-muted">
                        <p>
                          Банк:{" "}
                          <strong className="text-text">
                            {getBankLabel(user.savedBankAccount.bankCode)}
                          </strong>
                        </p>
                        <p className="font-mono tabular-nums">
                          IBAN дансны дугаар:{" "}
                          <strong className="text-text">
                            {formatIbanDisplay(user.savedBankAccount.accountNumber)}
                          </strong>
                        </p>
                        <p>
                          Хүлээн авагч:{" "}
                          <strong className="text-text">
                            {user.savedBankAccount.holderName}
                          </strong>
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-accent-border bg-surface-2/80 p-3.5 text-xs space-y-3">
                      <p className="font-bold text-text flex items-center gap-1.5">
                        <Banknote
                          className="h-4 w-4 text-accent-text shrink-0"
                          aria-hidden="true"
                        />
                        Банкны дансаа энд шууд хадгалах
                      </p>
                      <div className="space-y-2">
                        <select
                          aria-label="Банк сонгох"
                          value={inlineBankCode}
                          onChange={(e) =>
                            setInlineBankCode(e.target.value as CommercialBankCode)
                          }
                          className="w-full min-h-[42px] rounded-lg border border-border bg-surface px-3 text-xs text-text focus:outline-none focus:ring-2 focus:ring-accent"
                        >
                          {BANK_OPTIONS.map((b) => (
                            <option key={b.code} value={b.code}>
                              {b.label}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          value={inlineIban}
                          onChange={(e) => {
                            setInlineIban(e.target.value.toUpperCase());
                            setInlineBankError(null);
                          }}
                          placeholder="MN... (16–20 тэмдэгт)"
                          className="w-full min-h-[42px] rounded-lg border border-border bg-surface px-3 font-mono text-xs text-text focus:outline-none focus:ring-2 focus:ring-accent"
                        />
                        <input
                          type="text"
                          value={inlineHolder}
                          onChange={(e) => {
                            setInlineHolder(e.target.value);
                            setInlineBankError(null);
                          }}
                          placeholder="Данс эзэмшигчийн нэр"
                          className="w-full min-h-[42px] rounded-lg border border-border bg-surface px-3 text-xs text-text focus:outline-none focus:ring-2 focus:ring-accent"
                        />
                        {inlineBankError && (
                          <p className="text-[11px] font-medium text-danger">
                            {inlineBankError}
                          </p>
                        )}
                        <button
                          type="button"
                          disabled={inlineBankSaving}
                          onClick={async () => {
                            const cleanIban = inlineIban.replace(/[\s-]/g, "").toUpperCase();
                            if (!isValidMongolianIban(cleanIban)) {
                              setInlineBankError(
                                "Монгол IBAN (MN..., 16–20 тэмдэгт) зөв оруулна уу."
                              );
                              return;
                            }
                            if (inlineHolder.trim().length < 2) {
                              setInlineBankError("Данс эзэмшигчийн нэрээ оруулна уу.");
                              return;
                            }
                            setInlineBankSaving(true);
                            try {
                              const res = await updateSavedBankAccount({
                                bankCode: inlineBankCode,
                                accountNumber: cleanIban,
                                holderName: inlineHolder.trim(),
                              });
                              if (!res.ok) {
                                setInlineBankError(res.message);
                              } else {
                                setInlineIban("");
                                setInlineHolder("");
                                setToast({ ok: true, text: res.message });
                              }
                            } finally {
                              setInlineBankSaving(false);
                            }
                          }}
                          className="ink-btn-primary w-full min-h-[42px] rounded-lg px-4 text-xs font-semibold cursor-pointer disabled:opacity-50"
                        >
                          {inlineBankSaving ? "Хадгалж байна…" : "Данс хадгалаад үргэлжлүүлэх"}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : selectedReward.category === "pubg" ? (
                <div className="space-y-1.5">
                  <label
                    htmlFor="pubg_char_id"
                    className="block text-xs font-semibold text-text"
                  >
                    {selectedReward.inputLabel}
                  </label>
                  <input
                    id="pubg_char_id"
                    type="text"
                    inputMode="numeric"
                    spellCheck={false}
                    maxLength={12}
                    required
                    value={destination}
                    onChange={(e) =>
                      setDestination(e.target.value.replace(/\D/g, ""))
                    }
                    placeholder={`${selectedReward.inputPlaceholder}…`}
                    className="ink-input font-mono"
                  />
                  {/^\d{8,12}$/.test(destination.trim()) && (
                    <p className="text-xs font-semibold text-good flex items-center gap-1.5">
                      <CheckCircle2
                        className="h-3.5 w-3.5 shrink-0"
                        aria-hidden="true"
                      />
                      Character ID формат зөв: {destination.trim()}
                    </p>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  {(selectedReward.key === "robux_70_gp" ||
                    selectedReward.key === "robux_100_pin") &&
                    ROBLOX_PLUS_WARNING}
                  <div>
                    <label
                      htmlFor="reward_destination_input"
                      className="block text-xs font-semibold text-text mb-1"
                    >
                      {selectedReward.inputLabel}
                    </label>
                    <input
                      id="reward_destination_input"
                      type="text"
                      required
                      spellCheck={false}
                      value={destination}
                      onChange={(e) => setDestination(e.target.value)}
                      placeholder={selectedReward.inputPlaceholder}
                      className="ink-input"
                    />
                  </div>
                </div>
              )}

              <div className="rounded-xl border border-border bg-surface-2 p-3.5 text-xs space-y-1.5">
                <p className="font-bold text-text">Таталтын хураангуй</p>
                <div className="flex items-center justify-between gap-2 text-text-muted">
                  <span>Шимтгэл:</span>
                  <span className="font-semibold text-text tabular-nums">
                    {selectedReward.feeLabel ?? "0 ₮ (Шимтгэлгүй)"}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-text-muted">
                  <span>Танд очих цэвэр дүн:</span>
                  <strong className="text-good tabular-nums">
                    {selectedReward.netDeliveryLabel ?? selectedReward.title}
                  </strong>
                </div>
                <div className="flex items-center justify-between gap-2 text-text-muted">
                  <span>Олгох хугацаа:</span>
                  <span className="font-semibold text-text tabular-nums">
                    {selectedReward.deliverySlaLabel ??
                      "20:00–22:00 (24 цагийн дотор)"}
                  </span>
                </div>
              </div>

              <label
                htmlFor="confirm_non_returnable"
                className="flex items-start gap-2.5 rounded-xl border border-border bg-surface p-3 text-xs text-text-muted cursor-pointer"
              >
                <input
                  id="confirm_non_returnable"
                  type="checkbox"
                  checked={confirmedOrder}
                  onChange={(e) => setConfirmedOrder(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-accent shrink-0 cursor-pointer"
                />
                <span>
                  Оруулсан ID / хаяг зөв эсэхийг нягталсан бөгөөд шагнал
                  олгогдсоны дараа буцаах боломжгүйг зөвшөөрч байна.
                </span>
              </label>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedReward(null);
                    resetModalInputs();
                  }}
                  className="ink-btn-secondary min-h-[40px] rounded-lg px-4 py-2 text-xs font-semibold cursor-pointer"
                >
                  Болих
                </button>
                <button
                  type="submit"
                  disabled={
                    submittingRedemption ||
                    mlbbLoading ||
                    !confirmedOrder ||
                    (selectedReward.category === "mlbb" &&
                      Boolean(mlbbRegionBlocked)) ||
                    (selectedReward.category === "cash" &&
                      !user.savedBankAccount)
                  }
                  className="ink-btn-primary min-h-[40px] rounded-lg px-5 py-2 text-xs font-semibold disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {submittingRedemption ? "Илгээж байна…" : "Хүсэлт илгээх"}
                </button>
              </div>
            </form>
          </div>
        )}
      </StudioModal>
    </div>
  );
}
