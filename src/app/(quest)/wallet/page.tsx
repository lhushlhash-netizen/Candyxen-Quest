"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  Copy,
  Eye,
  EyeOff,
  Loader2,
  LogIn,
  Ticket,
  UserPlus,
  Wallet,
  X,
} from "lucide-react";
import { useAppStore } from "@/components/AppStoreProvider";
import { SupportTicketPanel } from "@/components/SupportTicketPanel";
import {
  launchRewardBurst,
  RollingNumber,
} from "@/components/studio3d/TactileAction";
import {
  formatPoints,
  getReferralTier,
  REFERRAL_TIERS,
  SITE_URL,
} from "@/lib/config";
import { getRankInfo } from "@/lib/ranks";

export default function WalletPage() {
  const {
    user,
    ledger,
    redemptions,
    invitedFriendsCount,
    isAuthenticated,
    redeemPromoCode,
    cancelRedemption,
    toggleHidePoints,
    refreshLiveData,
  } = useAppStore();
  const [copied, setCopied] = useState(false);
  const [copiedDeliveryId, setCopiedDeliveryId] = useState<string | null>(null);
  const [promoInput, setPromoInput] = useState("");
  const [promoNotice, setPromoNotice] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [redemptionNotice, setRedemptionNotice] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const tierInfo = getReferralTier(invitedFriendsCount);
  const referralPercent = tierInfo.current.percent;

  const [origin, setOrigin] = useState(SITE_URL);

  useEffect(() => {
    const t = window.setTimeout(() => setOrigin(window.location.origin), 0);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => {
    if (!redemptionNotice) return;
    const timer = window.setTimeout(() => setRedemptionNotice(null), 10_000);
    return () => window.clearTimeout(timer);
  }, [redemptionNotice]);

  const referralLink = `${origin}/auth?ref=${user.referralCode}`;
  const rank = getRankInfo(user.hiddenRankScore);

  const copyReferral = async (e: React.MouseEvent<HTMLButtonElement>) => {
    const btn = e.currentTarget;
    await navigator.clipboard.writeText(referralLink);
    setCopied(true);
    launchRewardBurst(btn, "ХУУЛЛАА ✓");
    setTimeout(() => setCopied(false), 1500);
  };

  const copyDeliveryNote = async (redId: string, note: string) => {
    await navigator.clipboard.writeText(note);
    setCopiedDeliveryId(redId);
    window.setTimeout(() => setCopiedDeliveryId(null), 1500);
  };

  if (!isAuthenticated) {
    return (
      <div className="ink-card mx-auto max-w-md p-6 text-center space-y-4">
        <Wallet
          className="mx-auto h-10 w-10 text-accent-text"
          aria-hidden="true"
        />
        <h1 className="font-display text-lg font-bold text-text">
          Миний хэтэвч
        </h1>
        <p className="text-xs text-text-muted leading-relaxed">
          Онооны үлдэгдэл, шагнал таталтын түүх болон урилгын линкээ харахын
          тулд бүртгэлдээ нэвтэрнэ үү.
        </p>
        <Link
          href="/auth"
          className="ink-btn-primary min-h-[42px] rounded-lg px-5 py-2.5 text-xs font-semibold gap-1.5"
        >
          <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
          Нэвтрэх / Бүртгүүлэх
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 4-Column Segmented Architectural Metrics Strip */}
      <section
        aria-label="Хэтэвчний нэгдсэн үзүүлэлт"
        className="ink-card grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-border overflow-hidden"
      >
        <div className="p-4 sm:p-5 flex items-start justify-between gap-2">
          <div>
            <p className="text-xs font-semibold text-text-muted">
              Онооны үлдэгдэл
            </p>
            <p className="mt-1.5 font-mono text-xl sm:text-2xl font-bold tabular-nums text-accent-text">
              {user.hidePoints ? (
                "••••"
              ) : (
                <RollingNumber
                  value={user.pointsBalance}
                  formatter={formatPoints}
                />
              )}
            </p>
            <p className="text-[11px] text-text-muted mt-0.5 tabular-nums">
              {user.completedSurveysCount} судалгаа бөглөсөн
            </p>
          </div>
          <button
            type="button"
            onClick={toggleHidePoints}
            aria-label={user.hidePoints ? "Оноо харуулах" : "Оноо нуух"}
            aria-pressed={user.hidePoints}
            className="ink-btn-secondary h-7 w-7 rounded-lg cursor-pointer"
          >
            {user.hidePoints ? (
              <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        </div>

        <div className="p-4 sm:p-5">
          <p className="text-xs font-semibold text-text-muted">
            Цолны нэмэгдэл
          </p>
          <p className="mt-1.5 font-mono text-xl sm:text-2xl font-bold tabular-nums text-text">
            +{rank.bonusPercent}%
          </p>
          <p className="text-[11px] text-text-muted mt-0.5">
            {rank.name} түвшин
          </p>
        </div>

        <div className="p-4 sm:p-5">
          <p className="text-xs font-semibold text-text-muted">Урьсан найз</p>
          <p className="mt-1.5 font-mono text-xl sm:text-2xl font-bold tabular-nums text-text">
            {invitedFriendsCount}
          </p>
          <p className="text-[11px] text-text-muted mt-0.5 tabular-nums">
            Шимтгэл: {referralPercent}% ({tierInfo.current.label})
          </p>
        </div>

        <div className="p-4 sm:p-5">
          <p className="text-xs font-semibold text-text-muted">
            Урилгаас олсон
          </p>
          <p className="mt-1.5 font-mono text-xl sm:text-2xl font-bold tabular-nums text-good">
            +{formatPoints(user.referralEarnedPoints)}
          </p>
          <p className="text-[11px] text-text-muted mt-0.5">Нийт бонус оноо</p>
        </div>
      </section>

      {/* Referral & Promo Section (Compact Minimalist Strip) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-3.5">
        <div className="ink-card lg:col-span-7 p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <UserPlus
                className="h-4 w-4 text-accent-text shrink-0"
                aria-hidden="true"
              />
              <h2 className="text-xs sm:text-sm font-bold text-text">
                Найзаа урих ({referralPercent}%)
              </h2>
              <div className="hidden sm:flex items-center gap-1">
                {REFERRAL_TIERS.map((tier) => {
                  const active = tier.percent === tierInfo.current.percent;
                  return (
                    <span
                      key={tier.minFriends}
                      className={`rounded-md px-2 py-0.5 text-[10px] font-semibold border tabular-nums ${
                        active
                          ? "border-border-strong bg-surface-2 text-text"
                          : "border-border bg-surface-2 text-text-muted"
                      }`}
                    >
                      {tier.minFriends}+: {tier.percent}%
                    </span>
                  );
                })}
              </div>
            </div>
            <span className="font-mono text-[11px] font-bold tabular-nums text-good">
              +{formatPoints(user.referralEarnedPoints)} оноо
            </span>
          </div>

          <div className="flex items-center gap-2 rounded-xl border border-border bg-surface-2 pl-3 pr-1.5 py-1">
            <code className="text-[11px] font-mono text-text truncate flex-1">
              {referralLink}
            </code>
            <button
              type="button"
              onClick={copyReferral}
              className="ink-btn-primary min-h-[30px] rounded-full px-3 py-1 text-[11px] font-semibold gap-1 shrink-0 cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="h-3 w-3" aria-hidden="true" /> Хуулсан
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" aria-hidden="true" /> Хуулах
                </>
              )}
            </button>
          </div>
        </div>

        <div className="ink-card lg:col-span-5 p-4 flex flex-col justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <Ticket
              className="h-4 w-4 text-accent-text shrink-0"
              aria-hidden="true"
            />
            <h2 className="text-xs sm:text-sm font-bold text-text">Промо код</h2>
          </div>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const formEl = e.currentTarget;
              const res = await redeemPromoCode(promoInput);
              setPromoNotice({ ok: res.ok, text: res.message });
              if (res.ok) {
                setPromoInput("");
                launchRewardBurst(formEl, "ПРОМО ИДЭВХЖЛЭЭ ✓");
              }
            }}
            className="flex gap-2"
          >
            <label htmlFor="promo_code_input" className="visually-hidden">
              Промо код
            </label>
            <input
              id="promo_code_input"
              type="text"
              spellCheck={false}
              value={promoInput}
              onChange={(e) => setPromoInput(e.target.value)}
              placeholder="Промо код оруулах"
              className="min-h-[36px] flex-1 rounded-xl border border-border bg-surface-2 px-3 text-xs font-mono uppercase text-text"
            />
            <button
              type="submit"
              className="ink-btn-primary min-h-[36px] rounded-full px-4 text-xs font-semibold cursor-pointer shrink-0"
            >
              Идэвхжүүлэх
            </button>
          </form>
          {promoNotice && (
            <p
              role="status"
              aria-live="polite"
              className={`text-[11px] font-semibold ${
                promoNotice.ok ? "text-good" : "text-danger"
              }`}
            >
              {promoNotice.text}
            </p>
          )}
        </div>
      </section>

      {/* User's Redemptions */}
      <section className="ink-card p-5 space-y-3">
        <h2 className="text-sm font-bold text-text">Миний шагнал таталтууд</h2>
        {redemptionNotice && (
          <p
            role="status"
            aria-live="polite"
            className={`text-xs font-semibold ${
              redemptionNotice.ok ? "text-good" : "text-danger"
            }`}
          >
            {redemptionNotice.text}
          </p>
        )}
        {redemptions.filter((r) => r.userId === user.id).length === 0 ? (
          <p className="text-xs text-text-muted">
            Одоогоор таталтын хүсэлт байхгүй байна.
          </p>
        ) : (
          <div className="space-y-3">
            {redemptions
              .filter((r) => r.userId === user.id)
              .map((r) => {
                const dateLabel = Number.isNaN(Date.parse(r.createdAt))
                  ? ""
                  : new Date(r.createdAt).toLocaleString("mn-MN", {
                      month: "short",
                      day: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    });
                const isPaid = r.status === "paid";
                const isPending = r.status === "pending";
                const isProcessing = r.status === "processing";
                const isRejected =
                  r.status === "refunded" || r.status === "cancelled";

                return (
                  <div
                    key={r.id}
                    className="rounded-xl border border-border bg-surface-2 p-3.5 sm:p-4 text-xs space-y-3"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div>
                        <p className="font-bold text-text tabular-nums">
                          {r.rewardTitle} · -{formatPoints(r.pointsCost)} оноо
                        </p>
                        <p className="text-text-muted mt-0.5">
                          Хаяг/ID: {r.destination}
                          {dateLabel && (
                            <span className="text-text-subtle">
                              {" "}
                              · {dateLabel}
                            </span>
                          )}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 self-start sm:self-center shrink-0">
                        <span
                          className={`rounded-md px-2.5 py-1 font-bold ${
                            isPaid
                              ? "bg-good/15 text-good"
                              : isProcessing
                                ? "bg-accent-soft text-accent-text"
                                : r.status === "refunded"
                                  ? "bg-danger/15 text-danger"
                                  : r.status === "cancelled"
                                    ? "border border-border bg-surface text-text-muted"
                                    : "bg-gold/15 text-gold"
                          }`}
                        >
                          {isPaid
                            ? "Олгосон"
                            : isProcessing
                              ? "Боловсруулж байна"
                              : r.status === "refunded"
                                ? "Буцаагдсан"
                                : r.status === "cancelled"
                                  ? "Цуцалсан"
                                  : "Хүлээгдэж буй"}
                        </span>
                        {isProcessing && (
                          <button
                            type="button"
                            disabled={checkingId === r.id}
                            onClick={async () => {
                              setCheckingId(r.id);
                              try {
                                const resp = await fetch(
                                  "/api/redemptions/check-status",
                                  {
                                    method: "POST",
                                    headers: {
                                      "Content-Type": "application/json",
                                    },
                                    body: JSON.stringify({
                                      redemptionId: r.id,
                                    }),
                                  }
                                );
                                const data = (await resp
                                  .json()
                                  .catch(() => ({}))) as {
                                  ok?: boolean;
                                  status?: string;
                                  deliveryNote?: string;
                                  message?: string;
                                  error?: string;
                                };
                                if (!resp.ok || !data.ok) {
                                  setRedemptionNotice({
                                    ok: false,
                                    text:
                                      data.error ??
                                      "Төлөв шалгаж чадсангүй. Түр хүлээнэ үү.",
                                  });
                                } else if (data.status === "paid") {
                                  await refreshLiveData();
                                  setRedemptionNotice({
                                    ok: true,
                                    text: `Амжилттай олгогдлоо! ${data.deliveryNote ?? ""}`,
                                  });
                                } else if (data.status === "refunded") {
                                  await refreshLiveData();
                                  setRedemptionNotice({
                                    ok: false,
                                    text: `Захиалга амжилтгүй болж оноо буцаагдлаа. ${data.deliveryNote ?? ""}`,
                                  });
                                } else {
                                  setRedemptionNotice({
                                    ok: true,
                                    text:
                                      data.message ??
                                      "Захиалга боловсруулагдаж байна. Түр хүлээгээд дахин шалгана уу.",
                                  });
                                }
                              } catch {
                                setRedemptionNotice({
                                  ok: false,
                                  text: "Сүлжээний алдаа гарлаа.",
                                });
                              } finally {
                                setCheckingId(null);
                              }
                            }}
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-accent-border bg-accent-soft px-3 py-1 text-xs font-semibold text-accent-text hover:opacity-90 disabled:opacity-50 cursor-pointer"
                          >
                            {checkingId === r.id && (
                              <Loader2
                                className="h-3 w-3 animate-spin"
                                aria-hidden="true"
                              />
                            )}
                            Төлөв шалгах
                          </button>
                        )}
                        {isPending && (
                          <button
                            type="button"
                            disabled={cancellingId === r.id}
                            onClick={async () => {
                              setCancellingId(r.id);
                              try {
                                const res = await cancelRedemption(r.id);
                                setRedemptionNotice({
                                  ok: res.ok,
                                  text: res.message,
                                });
                              } finally {
                                setCancellingId(null);
                              }
                            }}
                            className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-danger/35 px-3 py-1 text-xs font-bold text-danger hover:bg-danger/10 disabled:opacity-50 transition-colors cursor-pointer"
                          >
                            {cancellingId === r.id ? (
                              <Loader2
                                className="h-3 w-3 animate-spin"
                                aria-hidden="true"
                              />
                            ) : (
                              <X className="h-3 w-3" aria-hidden="true" />
                            )}
                            Цуцлах
                          </button>
                        )}
                      </div>
                    </div>

                    {/* 3-Step Redemption Progress Timeline */}
                    <div className="grid grid-cols-3 gap-2 pt-1 text-[11px]">
                      <div className="flex items-center gap-1.5 text-good font-semibold">
                        <span className="h-2 w-2 rounded-full bg-good shrink-0" />
                        <span className="truncate">1. Хүсэлт илгээсэн</span>
                      </div>
                      <div
                        className={`flex items-center gap-1.5 font-semibold ${
                          isPaid
                            ? "text-good"
                            : isProcessing
                              ? "text-accent-text"
                              : isPending
                                ? "text-gold"
                                : "text-text-muted"
                        }`}
                      >
                        <span
                          className={`h-2 w-2 rounded-full shrink-0 ${
                            isPaid
                              ? "bg-good"
                              : isProcessing
                                ? "bg-accent animate-pulse"
                                : isPending
                                  ? "bg-gold animate-pulse"
                                  : "bg-border-strong"
                          }`}
                        />
                        <span className="truncate">
                          {isProcessing
                            ? "2. Боловсруулж байна"
                            : "2. Шалгагдаж байна"}
                        </span>
                      </div>
                      <div
                        className={`flex items-center gap-1.5 font-semibold ${
                          isPaid
                            ? "text-good"
                            : isRejected
                              ? "text-danger"
                              : "text-text-subtle"
                        }`}
                      >
                        <span
                          className={`h-2 w-2 rounded-full shrink-0 ${
                            isPaid
                              ? "bg-good"
                              : isRejected
                                ? "bg-danger"
                                : "bg-border-strong"
                          }`}
                        />
                        <span className="truncate">
                          {r.status === "refunded"
                            ? "3. Буцаагдсан"
                            : r.status === "cancelled"
                              ? "3. Цуцалсан"
                              : "3. Шилжүүлсэн"}
                        </span>
                      </div>
                    </div>

                    {isPending && (
                      <p className="text-[11px] text-text-muted">
                        Ихэвчлэн 20:00–22:00 цагийн хооронд (24 цагт багтаан)
                        олгогдоно.
                      </p>
                    )}

                    {r.deliveryNote && r.status !== "cancelled" && (
                      <div
                        className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 ${
                          isPaid
                            ? "border-good/35 bg-good/10"
                            : isProcessing
                              ? "border-accent-border bg-accent-soft"
                              : "border-danger/35 bg-danger/10"
                        }`}
                      >
                        <div className="min-w-0">
                          <span className="block text-[10px] font-semibold text-text-muted">
                            Баталгааны код / Тэмдэглэл
                          </span>
                          <span
                            className={`font-mono font-bold break-all ${
                              isPaid
                                ? "text-good"
                                : isProcessing
                                  ? "text-accent-text"
                                  : "text-danger"
                            }`}
                          >
                            {r.deliveryNote}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            void copyDeliveryNote(r.id, r.deliveryNote!)
                          }
                          className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-border bg-surface px-2.5 text-[11px] font-semibold text-text hover:border-accent-border cursor-pointer shrink-0"
                        >
                          {copiedDeliveryId === r.id ? (
                            <>
                              <Check
                                className="h-3 w-3 text-good"
                                aria-hidden="true"
                              />
                              <span>Хуулсан</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" aria-hidden="true" />
                              <span>Хуулах</span>
                            </>
                          )}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
          </div>
        )}
      </section>

      {/* Support Tickets */}
      <SupportTicketPanel />

      {/* Point Ledger */}
      <section className="ink-card p-5 space-y-3">
        <h2 className="text-sm font-bold text-text">Онооны гүйлгээний түүх</h2>
        <div className="divide-y divide-border">
          {ledger.map((entry) => {
            const positive = entry.amount >= 0;
            return (
              <div
                key={entry.id}
                className="flex items-center justify-between gap-3 py-3 text-xs"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    aria-hidden="true"
                    className={`flex h-7 w-7 items-center justify-center rounded-lg shrink-0 ${
                      positive
                        ? "bg-good/12 text-good"
                        : "bg-danger/12 text-danger"
                    }`}
                  >
                    {positive ? (
                      <ArrowDownLeft className="h-3.5 w-3.5" />
                    ) : (
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <p className="font-semibold text-text truncate">
                      {entry.description}
                    </p>
                    <p className="text-[11px] font-mono tabular-nums text-text-muted">
                      {entry.createdAt.slice(0, 16).replace("T", " ")}
                    </p>
                  </div>
                </div>
                <span
                  className={`font-mono font-extrabold tabular-nums shrink-0 ${
                    positive ? "text-good" : "text-danger"
                  }`}
                >
                  {positive ? "+" : ""}
                  {formatPoints(entry.amount)} оноо
                </span>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
