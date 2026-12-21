"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowDownUp,
  ArrowRight,
  Award,
  CalendarCheck,
  CheckCircle2,
  ClipboardList,
  Clock,
  Eye,
  EyeOff,
  Gift,
  Info,
  LayoutGrid,
  ListChecks,
  Search,
  Table2,
  Target,
  Trophy,
  Users,
  X,
} from "lucide-react";
import { useAppStore } from "@/components/AppStoreProvider";
import { LeaderboardSection } from "@/components/LeaderboardSection";
import { TaskProofModal } from "@/components/TaskProofModal";
import { StudioModal } from "@/components/overlay/StudioModal";
import { MinimalLanding } from "@/components/landing/MinimalLanding";
import {
  launchRewardBurst,
  RollingNumber,
} from "@/components/studio3d/TactileAction";
import {
  SculpturalCard,
  DepthLayer,
} from "@/components/studio3d/SculpturalCard";
import { motion } from "motion/react";
import {
  formatMnt,
  formatPoints,
  pointsToMnt,
  REWARDS,
} from "@/lib/config";
import { isTaskClosedOrExpired } from "@/lib/taskStatus";
import {
  formatTargetAgeLabel,
  formatTargetOccupationLabel,
} from "@/lib/demographics";
import { MILESTONE_QUESTS } from "@/lib/milestones";
import { getRankInfo } from "@/lib/ranks";
import type { TaskCategory, TaskItem, TaskPlatform } from "@/lib/types";

type SelectionFilter = "all" | "survey" | "quiz" | "leaderboard";
type SortMode = "reward" | "time";

const SURVEY_FILTERS: { key: SelectionFilter; label: string }[] = [
  { key: "all", label: "Бүгд" },
  { key: "survey", label: "Судалгаа" },
  { key: "quiz", label: "Богино сорил" },
  { key: "leaderboard", label: "Чансаа" },
];

const CATEGORY_BADGE: Record<TaskCategory, string> = {
  survey: "Судалгаа",
  social: "Сошиал",
  quiz: "Богино сорил",
};

export default function HomePage() {
  const {
    user,
    tasks,
    submissions,
    proofs,
    leaderboardPeers,
    platformStats,
    isLiveSupabase,
    isHydrated,
    isAuthenticated,
    completedTasksCount,
    invitedFriendsCount,
    claimedMilestoneKeys,
    claimMilestoneBonus,
    goalRewardKey,
    setGoalRewardKey,
    dailyCheckin,
    toggleHidePoints,
  } = useAppStore();

  const [filter, setFilter] = useState<SelectionFilter>("all");
  const [platformFilter, setPlatformFilter] = useState<TaskPlatform>("all");
  const [sortBy, setSortBy] = useState<SortMode>("reward");
  const [viewMode, setViewMode] = useState<"table" | "cards">("table");
  const [showAllMilestones, setShowAllMilestones] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(
    null
  );
  const [activeTask, setActiveTask] = useState<TaskItem | null>(null);
  const [detailTask, setDetailTask] = useState<TaskItem | null>(null);
  const [today, setToday] = useState("");
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const t = window.setTimeout(
      () => setToday(new Date().toISOString().slice(0, 10)),
      0
    );
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 10_000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // "/" focuses #survey_search_input (Ctrl+K / Cmd+K is owned by global CommandPalette)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const tag = document.activeElement?.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const checkedInToday = Boolean(today && user.lastCheckinDate === today);
  const rank = getRankInfo(user.hiddenRankScore);
  const streakDaysCompleted = Math.min(7, Math.max(0, user.checkinStreak ?? 0));

  const surveyTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = tasks.filter((t) => {
      if (isTaskClosedOrExpired(t)) return false;
      if (t.category !== "survey" && t.category !== "quiz") return false;
      if (filter !== "all" && filter !== "leaderboard" && t.category !== filter) {
        return false;
      }
      const taskPlatform = t.platform ?? "all";
      if (
        platformFilter !== "all" &&
        taskPlatform !== "all" &&
        taskPlatform !== platformFilter
      ) {
        return false;
      }
      if (q) {
        const hay = `${t.title} ${t.description}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) =>
      sortBy === "time"
        ? a.estimatedMinutes - b.estimatedMinutes
        : b.rewardPoints - a.rewardPoints
    );
  }, [filter, platformFilter, searchQuery, sortBy, tasks]);

  const submissionByTaskId = useMemo(() => {
    const map = new Map<string, string>();
    for (const sub of submissions) {
      if (sub.userId === user.id && !map.has(sub.taskId)) {
        map.set(sub.taskId, sub.status);
      }
    }
    return map;
  }, [submissions, user.id]);

  const goalReward = goalRewardKey
    ? REWARDS.find((r) => r.key === goalRewardKey) ?? null
    : null;

  const milestoneStates = useMemo(() => {
    return MILESTONE_QUESTS.map((mq) => {
      const progress =
        mq.metric === "surveys"
          ? user.completedSurveysCount
          : mq.metric === "tasks"
            ? completedTasksCount
            : invitedFriendsCount;
      const clamped = Math.min(mq.target, progress);
      const pct = Math.min(100, Math.round((clamped / mq.target) * 100));
      const claimed = claimedMilestoneKeys.includes(mq.key);
      const ready = progress >= mq.target && !claimed;
      return { mq, clamped, pct, claimed, ready };
    });
  }, [
    claimedMilestoneKeys,
    completedTasksCount,
    invitedFriendsCount,
    user.completedSurveysCount,
  ]);

  const featuredMilestone =
    milestoneStates.find((m) => m.ready) ??
    milestoneStates.find((m) => !m.claimed) ??
    milestoneStates[milestoneStates.length - 1];

  const handleCheckin = async (e: React.MouseEvent<HTMLButtonElement>) => {
    const btn = e.currentTarget;
    const yesterdayUtc = new Date(Date.now() - 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    const isDay7Bonus =
      user.checkinStreak === 6 && user.lastCheckinDate === yesterdayUtc;
    const bonusText = isDay7Bonus ? "+150 ОНОО" : "+30 ОНОО";
    const res = await dailyCheckin();
    setToast({ ok: res.ok, text: res.message });
    if (res.ok) {
      launchRewardBurst(btn, bonusText);
    }
  };

  if (!isAuthenticated) {
    const totalPaidOutMnt = platformStats
      ? platformStats.totalPaidOutMnt
      : isLiveSupabase
        ? 0
        : pointsToMnt(proofs.reduce((sum, p) => sum + p.pointsCost, 0));
    return (
      <MinimalLanding
        tasksCount={
          platformStats
            ? platformStats.activeTasks
            : isLiveSupabase
              ? 0
              : tasks.length
        }
        rewardsCount={REWARDS.length}
        usersCount={
          platformStats
            ? platformStats.totalUsers
            : isLiveSupabase
              ? 0
              : leaderboardPeers.length
        }
        totalPaidOutMnt={totalPaidOutMnt}
        isHydrated={isHydrated}
      />
    );
  }

  return (
    <div className="space-y-6">
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`flex items-center justify-between gap-2 rounded-xl border px-4 py-3 text-xs sm:text-sm font-medium ${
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

      {/* ================================================================
          1. ASYMMETRIC 3D BENTO CONTROL DECK
          ================================================================ */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-1">
        {/* Vault Balance + Rank */}
        <SculpturalCard className="lg:col-span-5 p-5 flex flex-col justify-between gap-4">
              <div className="flex items-start justify-between gap-3">
                <DepthLayer depth="peak">
                  <div className="flex items-center gap-2">
                    <p className="text-xs font-semibold text-text-muted">
                      Миний хэтэвч
                    </p>
                    {Boolean(user.savedBankAccount?.accountNumber) && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-good">
                        <span
                          className="status-dot status-dot-good"
                          aria-hidden="true"
                        />
                        IBAN баталгаажсан
                      </span>
                    )}
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-baseline gap-2.5">
                    <span className="font-mono text-3xl sm:text-4xl font-extrabold tracking-tight tabular-nums text-text">
                      {user.hidePoints ? (
                        "••••"
                      ) : (
                        <RollingNumber
                          value={user.pointsBalance}
                          formatter={formatPoints}
                        />
                      )}
                    </span>
                    <span className="text-xs font-semibold text-text-muted">
                      оноо
                    </span>
                    {!user.hidePoints && (
                      <span className="font-mono text-sm font-semibold tabular-nums text-good whitespace-nowrap">
                        ≈ {formatMnt(pointsToMnt(user.pointsBalance))}
                      </span>
                    )}
                  </div>
                </DepthLayer>

                <button
                  type="button"
                  onClick={toggleHidePoints}
                  aria-label={user.hidePoints ? "Оноо харуулах" : "Оноо нуух"}
                  aria-pressed={user.hidePoints}
                  className="ink-btn-secondary h-8 w-8 rounded-lg cursor-pointer shrink-0"
                >
                  {user.hidePoints ? (
                    <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
              </div>

              <div className="space-y-2.5 pt-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-text">
                    <Award
                      className="h-4 w-4 text-accent-text"
                      aria-hidden="true"
                    />
                    {rank.name} цол{" "}
                    {rank.bonusPercent > 0 ? `(+${rank.bonusPercent}%)` : ""}
                  </span>
                  <span className="text-text-muted">
                    {rank.nextTier
                      ? `${rank.nextTier.name} · ${rank.progressPercent}%`
                      : "Дээд цол"}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-surface-3">
                  <div
                    className="h-full rounded-full bg-accent transition-transform duration-300 origin-left"
                    style={{ width: `${rank.progressPercent}%` }}
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Link
                    href="/redeem"
                    className="ink-btn-primary rounded-lg px-4 py-2 text-xs font-semibold gap-1.5"
                  >
                    <Gift className="h-3.5 w-3.5" aria-hidden="true" />
                    Шагнал татах
                  </Link>
                  <Link
                    href="/wallet"
                    className="ink-btn-secondary rounded-lg px-4 py-2 text-xs font-semibold"
                  >
                    Хэтэвч &amp; Урилга
                  </Link>
                </div>
              </div>
        </SculpturalCard>

        {/* 7-Day Daily Streak Check-in */}
        <SculpturalCard className="lg:col-span-4 p-5 flex flex-col justify-between gap-4">
          <DepthLayer depth="float" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-text-muted">
                Өдөр тутмын ирц
              </p>
              <span className="font-mono text-xs font-bold tabular-nums text-accent-text">
                {streakDaysCompleted}/7 өдөр
              </span>
            </div>
            <div>
              <p className="font-mono text-2xl sm:text-3xl font-extrabold tabular-nums text-text">
                {user.checkinStreak === 6 ? "+150 оноо" : "+30 оноо"}
              </p>
              <p className="text-xs text-text-muted mt-1 leading-relaxed">
                Өдөр бүр ирцээ бүртгүүлж урамшууллын оноо цуглуулаарай.
              </p>
            </div>
            {/* 7 clean minimalist dash segments (zero day-text labels) */}
            <div
              aria-hidden="true"
              className="grid grid-cols-7 gap-1.5"
            >
              {Array.from({ length: 7 }, (_, i) => (
                <span
                  key={i}
                  className={`h-1.5 rounded-full ${
                    i < streakDaysCompleted ? "bg-accent" : "bg-surface-3"
                  }`}
                />
              ))}
            </div>
          </DepthLayer>

          <button
            type="button"
            disabled={checkedInToday}
            onClick={handleCheckin}
            className={`min-h-[40px] w-full rounded-full px-4 text-xs font-semibold gap-1.5 ${
              checkedInToday
                ? "ink-btn-secondary text-text-muted cursor-not-allowed"
                : "ink-btn-primary cursor-pointer"
            }`}
          >
            <CalendarCheck className="h-3.5 w-3.5" aria-hidden="true" />
            {checkedInToday
              ? "Өнөөдрийн ирц авсан ✓"
              : "Өнөөдрийн ирц өгөх"}
          </button>
        </SculpturalCard>

        {/* Goal & Active Milestone */}
        <SculpturalCard className="lg:col-span-3 p-5 flex flex-col justify-between gap-3">
          <DepthLayer depth="float" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-text-muted">
                Зорилт &amp; Бонус
              </p>
              <button
                type="button"
                onClick={() => setShowAllMilestones((prev) => !prev)}
                className="text-[11px] font-semibold text-accent-text hover:underline cursor-pointer"
              >
                {showAllMilestones
                  ? "Хураах"
                  : `Бүгд (${milestoneStates.length})`}
              </button>
            </div>

            {goalReward ? (
              <div className="rounded-xl border border-border bg-surface-2 p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-1 text-xs">
                  <span className="font-bold text-text truncate">
                    {goalReward.title}
                  </span>
                  <button
                    type="button"
                    onClick={() => setGoalRewardKey(null)}
                    aria-label="Зорилт арилгах"
                    className="text-text-muted hover:text-text cursor-pointer shrink-0"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
                {(() => {
                  const pct = Math.min(
                    100,
                    Math.round(
                      (user.pointsBalance / goalReward.pointsCost) * 100
                    )
                  );
                  return (
                    <>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-3">
                        <div
                          className="h-full rounded-full bg-accent"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[11px] tabular-nums text-text-muted">
                        <span className="font-semibold text-accent-text">
                          {pct}%
                        </span>
                        <Link
                          href="/redeem"
                          className="hover:text-text font-medium"
                        >
                          Татах
                        </Link>
                      </div>
                    </>
                  );
                })()}
              </div>
            ) : (
              <Link
                href="/redeem"
                className="flex items-center justify-between rounded-xl border border-dashed border-border-strong bg-surface-2 p-3 text-xs text-text-muted hover:text-text hover:border-accent-border transition-colors"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Target
                    className="h-3.5 w-3.5 text-accent-text"
                    aria-hidden="true"
                  />
                  Зорилтот шагнал сонгох
                </span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            )}

            {featuredMilestone && (
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between gap-1 text-xs">
                  <span className="font-semibold text-text truncate">
                    {featuredMilestone.mq.title}
                  </span>
                  <span className="font-mono font-bold tabular-nums text-accent-text shrink-0">
                    +{formatPoints(featuredMilestone.mq.rewardPoints)}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-3">
                  <div
                    className={`h-full rounded-full ${
                      featuredMilestone.claimed ? "bg-good" : "bg-accent"
                    }`}
                    style={{ width: `${featuredMilestone.pct}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] tabular-nums">
                  <span className="text-text-muted">
                    {featuredMilestone.clamped}/{featuredMilestone.mq.target}
                  </span>
                  {featuredMilestone.claimed ? (
                    <span className="font-semibold text-good">Авсан ✓</span>
                  ) : featuredMilestone.ready ? (
                    <button
                      type="button"
                      onClick={async (e) => {
                        const btn = e.currentTarget;
                        const res = await claimMilestoneBonus(
                          featuredMilestone.mq.key
                        );
                        setToast({ ok: res.ok, text: res.message });
                        if (res.ok) {
                          launchRewardBurst(
                            btn,
                            `+${formatPoints(
                              featuredMilestone.mq.rewardPoints
                            )} ОНОО`
                          );
                        }
                      }}
                      className="ink-btn-primary rounded-lg px-3 py-0.5 text-[11px] font-semibold cursor-pointer"
                    >
                      Авах
                    </button>
                  ) : (
                    <span className="text-text-subtle">Дутуу</span>
                  )}
                </div>
              </div>
            )}
          </DepthLayer>
        </SculpturalCard>
      </section>

      {/* Expanded 4-Milestone Strip */}
      {showAllMilestones && (
        <section className="ink-card p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {milestoneStates.map(({ mq, clamped, pct, claimed, ready }) => (
            <div
              key={mq.key}
              className="rounded-xl border border-border bg-surface-2 p-3 flex flex-col justify-between gap-2"
            >
              <div>
                <div className="flex items-center justify-between gap-1 text-xs">
                  <span className="font-bold text-text">{mq.title}</span>
                  <span className="font-mono font-bold tabular-nums text-accent-text shrink-0">
                    +{formatPoints(mq.rewardPoints)}
                  </span>
                </div>
                <p className="text-[11px] text-text-muted mt-0.5">
                  {mq.description}
                </p>
              </div>
              <div className="space-y-1.5">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-3">
                  <div
                    className={`h-full rounded-full ${
                      claimed ? "bg-good" : "bg-accent"
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] tabular-nums">
                  <span className="text-text-muted">
                    {clamped}/{mq.target}
                  </span>
                  {claimed ? (
                    <span className="font-semibold text-good">Авсан ✓</span>
                  ) : ready ? (
                    <button
                      type="button"
                      onClick={async (e) => {
                        const btn = e.currentTarget;
                        const res = await claimMilestoneBonus(mq.key);
                        setToast({ ok: res.ok, text: res.message });
                        if (res.ok) {
                          launchRewardBurst(
                            btn,
                            `+${formatPoints(mq.rewardPoints)} ОНОО`
                          );
                        }
                      }}
                      className="ink-btn-primary rounded-lg px-3 py-0.5 text-[11px] font-semibold cursor-pointer"
                    >
                      Авах
                    </button>
                  ) : (
                    <span className="text-text-subtle">Дутуу</span>
                  )}
                </div>
              </div>
            </div>
          ))}
        </section>
      )}

      {/* ================================================================
          2. LIVE OPPORTUNITIES HUB
          ================================================================ */}
      <section id="opportunities-hub" className="space-y-5 pt-2">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-text">
                Нээлттэй судалгаа &amp; сорил
              </h2>
              {filter !== "leaderboard" && (
                <span className="inline-flex items-center rounded-full border border-border bg-surface-2 px-2.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-text-muted">
                  {surveyTasks.length}
                </span>
              )}
            </div>
            <p className="text-xs sm:text-sm text-text-muted mt-1">
              Өөрт тохирох судалгаагаа сонгож шууд оноо цуглуулна уу.
            </p>
          </div>

          <div
            role="group"
            aria-label="Ангилал шүүлтүүр"
            className="nav-dock flex-wrap"
          >
            {SURVEY_FILTERS.map((cat) => {
              const active = filter === cat.key;
              return (
                <button
                  key={cat.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setFilter(cat.key)}
                  className={`relative inline-flex min-h-[32px] items-center gap-1.5 rounded-full px-3.5 py-1 text-xs cursor-pointer ${
                    active
                      ? "text-text font-semibold"
                      : "text-text-muted hover:text-text font-medium"
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="home-filter-pill"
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
                  {cat.key === "leaderboard" && (
                    <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {cat.label}
                </button>
              );
            })}
          </div>
        </div>

        {filter !== "leaderboard" && (
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
            {/* Compact Search Pill (Ctrl+K) */}
            <div className="flex-1 lg:max-w-sm flex items-center gap-2 rounded-full border border-border bg-surface px-3.5 h-9 focus-within:border-accent-border transition-colors">
              <Search
                className="h-3.5 w-3.5 text-text-subtle shrink-0 pointer-events-none"
                aria-hidden="true"
              />
              <label htmlFor="survey_search_input" className="visually-hidden">
                Судалгаа болон сорил хайх
              </label>
              <input
                ref={searchInputRef}
                id="survey_search_input"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Судалгаа, сорил хайх…"
                className="w-full bg-transparent text-xs sm:text-sm text-text placeholder:text-text-subtle focus:outline-none"
              />
              <kbd className="hidden sm:inline-flex items-center rounded-md border border-border bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] font-medium text-text-subtle shrink-0">
                /
              </kbd>
            </div>

            {/* Unified Compact Utility Controls */}
            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="Төхөөрөмжийн шүүлтүүр"
                className="inline-flex items-center rounded-full border border-border bg-surface p-0.5"
              >
                {(
                  [
                    { key: "all" as const, label: "Бүгд" },
                    { key: "mobile" as const, label: "Утас" },
                    { key: "desktop" as const, label: "PC" },
                  ]
                ).map((pf) => (
                  <button
                    key={pf.key}
                    type="button"
                    aria-pressed={platformFilter === pf.key}
                    onClick={() => setPlatformFilter(pf.key)}
                    className={`min-h-[30px] rounded-full px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                      platformFilter === pf.key
                        ? "bg-accent-soft text-accent-text"
                        : "text-text-muted hover:text-text"
                    }`}
                  >
                    {pf.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() =>
                  setSortBy((prev) => (prev === "reward" ? "time" : "reward"))
                }
                className="ink-btn-secondary min-h-[34px] rounded-full px-3.5 py-1 text-xs font-semibold gap-1.5 cursor-pointer"
              >
                <ArrowDownUp className="h-3 w-3" aria-hidden="true" />
                <span>
                  {sortBy === "reward" ? "Өндөр оноо" : "Богино хугацаа"}
                </span>
              </button>

              <Link
                href="/offerwalls"
                className="ink-btn-secondary min-h-[34px] rounded-full px-3.5 py-1 text-xs font-semibold gap-1.5"
              >
                <ListChecks className="h-3.5 w-3.5" aria-hidden="true" />
                Сошиал даалгавар
              </Link>

              <div className="hidden md:inline-flex items-center rounded-full border border-border bg-surface p-0.5">
                <button
                  type="button"
                  onClick={() => setViewMode("table")}
                  aria-label="Хүснэгтээр харах"
                  aria-pressed={viewMode === "table"}
                  className={`inline-flex h-7 w-7 items-center justify-center rounded-full transition-colors cursor-pointer ${
                    viewMode === "table"
                      ? "bg-accent text-accent-fg"
                      : "text-text-muted hover:text-text"
                  }`}
                >
                  <Table2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("cards")}
                  aria-label="3D Картаар харах"
                  aria-pressed={viewMode === "cards"}
                  className={`inline-flex h-7 w-7 items-center justify-center rounded-full transition-colors cursor-pointer ${
                    viewMode === "cards"
                      ? "bg-accent text-accent-fg"
                      : "text-text-muted hover:text-text"
                  }`}
                >
                  <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        )}

        {filter === "leaderboard" ? (
          <LeaderboardSection />
        ) : surveyTasks.length === 0 ? (
          <div className="ink-card p-10 text-center space-y-2">
            <Search
              className="mx-auto h-6 w-6 text-text-subtle"
              aria-hidden="true"
            />
            <p className="text-sm font-semibold text-text">
              Тохирох судалгаа одоогоор алга байна
            </p>
            <p className="text-xs text-text-muted">
              Хайлтын үг эсвэл төхөөрөмжийн шүүлтүүрээ өөрчлөөд дахин хараарай.
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Precision Table */}
            {viewMode === "table" && (
              <div className="hidden md:block ink-card overflow-hidden">
                <div className="grid grid-cols-[minmax(0,1fr)_132px_84px_116px_228px] items-center gap-4 border-b border-border bg-surface-2 px-5 py-3 text-xs font-medium text-text-subtle tabular-nums">
                  <div>Судалгаа &amp; Сорил ({surveyTasks.length})</div>
                  <div className="text-right">Шагнал</div>
                  <div className="text-right">Хугацаа</div>
                  <div className="text-right">Үлдсэн квот</div>
                  <div className="text-right">Үйлдэл</div>
                </div>

                <div className="divide-y divide-border/75">
                  {surveyTasks.map((task) => {
                    const remaining = Math.max(
                      0,
                      task.quotaTotal - task.quotaUsed
                    );
                    const quotaPct = Math.min(
                      100,
                      Math.round(
                        (remaining / Math.max(1, task.quotaTotal)) * 100
                      )
                    );
                    const subStatus = submissionByTaskId.get(task.id);
                    const isInteractiveSurvey = Boolean(
                      task.questions && task.questions.length > 0
                    );

                    return (
                      <div
                        key={task.id}
                        className="group grid grid-cols-[minmax(0,1fr)_132px_84px_116px_228px] items-center gap-4 px-5 py-4 min-h-[72px] hover:bg-surface-2/45 transition-colors"
                      >
                        <div className="flex items-center gap-3.5 min-w-0">
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border bg-surface-2/90 text-accent-text">
                            <ClipboardList
                              className="h-4 w-4"
                              aria-hidden="true"
                            />
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-text leading-snug line-clamp-1">
                              {task.title}
                            </p>
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-text-muted mt-0.5">
                              <span>{CATEGORY_BADGE[task.category]}</span>
                              {task.isFeatured && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-semibold text-accent-text">
                                    Онцлох
                                  </span>
                                </>
                              )}
                              {formatTargetAgeLabel(task.targetAgeGroup) && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>
                                    {formatTargetAgeLabel(task.targetAgeGroup)}
                                  </span>
                                </>
                              )}
                              {formatTargetOccupationLabel(
                                task.targetOccupation
                              ) && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>
                                    {formatTargetOccupationLabel(
                                      task.targetOccupation
                                    )}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="text-right font-mono font-bold tabular-nums text-sm text-accent-text whitespace-nowrap">
                          +{formatPoints(task.rewardPoints)}{" "}
                          <span className="text-[11px] font-medium text-text-subtle">
                            оноо
                          </span>
                        </div>

                        <div className="text-right text-xs font-medium tabular-nums text-text-muted whitespace-nowrap">
                          ~{task.estimatedMinutes} мин
                        </div>

                        <div className="flex flex-col items-end gap-1.5">
                          <span className="font-mono text-xs font-medium tabular-nums text-text">
                            {remaining}/{task.quotaTotal}
                          </span>
                          <div className="h-1 w-20 overflow-hidden rounded-full bg-surface-3">
                            <div
                              className="h-full rounded-full bg-accent"
                              style={{ width: `${quotaPct}%` }}
                            />
                          </div>
                        </div>

                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setDetailTask(task)}
                            className="inline-flex h-8 items-center gap-1 rounded-full border border-border bg-surface-2 px-3 text-xs font-medium text-text-muted hover:text-text hover:border-border-strong transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <Info className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Дэлгэрэнгүй</span>
                          </button>

                          {subStatus === "approved" ? (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-good whitespace-nowrap">
                              <CheckCircle2
                                className="h-4 w-4"
                                aria-hidden="true"
                              />
                              Биелүүлсэн
                            </span>
                          ) : subStatus === "pending" ? (
                            <span className="text-xs font-semibold text-gold whitespace-nowrap">
                              Шалгагдаж байна
                            </span>
                          ) : subStatus === "rejected" ? (
                            <span className="text-xs font-semibold text-danger whitespace-nowrap">
                              Татгалзсан
                            </span>
                          ) : remaining === 0 ? (
                            <span className="text-xs text-text-subtle whitespace-nowrap">
                              Дууссан
                            </span>
                          ) : isInteractiveSurvey ? (
                            <Link
                              href={`/survey/${task.id}`}
                              className="ink-btn-primary h-8 rounded-full px-3.5 text-xs font-semibold gap-1.5 whitespace-nowrap"
                            >
                              <span>Эхлүүлэх</span>
                              <ArrowRight
                                className="h-3.5 w-3.5 ink-arrow"
                                aria-hidden="true"
                              />
                            </Link>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setActiveTask(task)}
                              className="ink-btn-primary h-8 rounded-full px-3.5 text-xs font-semibold gap-1.5 cursor-pointer whitespace-nowrap"
                            >
                              <span>Гүйцэтгэх</span>
                              <ArrowRight
                                className="h-3.5 w-3.5 ink-arrow"
                                aria-hidden="true"
                              />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 3D Bento Grid (Cards mode & Mobile) */}
            <div
              className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 ${
                viewMode === "table" ? "md:hidden" : ""
              }`}
            >
              {surveyTasks.map((task) => {
                const remaining = Math.max(0, task.quotaTotal - task.quotaUsed);
                const quotaPct = Math.min(
                  100,
                  Math.round((remaining / Math.max(1, task.quotaTotal)) * 100)
                );
                const subStatus = submissionByTaskId.get(task.id);
                const isInteractiveSurvey = Boolean(
                  task.questions && task.questions.length > 0
                );

                return (
                  <SculpturalCard
                    as="article"
                    key={task.id}
                    className="p-5 flex flex-col justify-between gap-4"
                  >
                    <DepthLayer depth="float" className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-md border border-border bg-surface-2 px-2.5 py-0.5 text-[11px] font-medium text-text-muted">
                            {CATEGORY_BADGE[task.category]}
                          </span>
                          {task.isFeatured && (
                            <span className="rounded-md border border-accent-border bg-accent-soft px-2.5 py-0.5 text-[11px] font-semibold text-accent-text">
                              Онцлох
                            </span>
                          )}
                        </div>
                        <span className="font-mono font-bold tabular-nums text-sm text-accent-text shrink-0">
                          +{formatPoints(task.rewardPoints)} оноо
                        </span>
                      </div>

                      <h3 className="text-base font-bold text-text leading-snug">
                        {task.title}
                      </h3>
                      <p className="text-xs text-text-muted line-clamp-2 leading-relaxed">
                        {task.description}
                      </p>
                    </DepthLayer>

                    <div className="pt-3 border-t border-border space-y-3">
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-3">
                        <div
                          className="h-full rounded-full bg-accent"
                          style={{ width: `${quotaPct}%` }}
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-3 text-xs text-text-muted tabular-nums">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                            ~{task.estimatedMinutes} мин
                          </span>
                          <span className="inline-flex items-center gap-1 font-mono">
                            <Users className="h-3.5 w-3.5" aria-hidden="true" />
                            {remaining}/{task.quotaTotal}
                          </span>
                        </div>

                        <div className="flex items-center gap-2 ml-auto">
                          <button
                            type="button"
                            onClick={() => setDetailTask(task)}
                            className="inline-flex h-8 items-center gap-1 rounded-full border border-border bg-surface-2 px-3 text-xs font-medium text-text-muted hover:text-text hover:border-border-strong transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <Info className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Дэлгэрэнгүй</span>
                          </button>

                          {subStatus === "approved" ? (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-good whitespace-nowrap">
                              <CheckCircle2
                                className="h-4 w-4"
                                aria-hidden="true"
                              />
                              Биелүүлсэн
                            </span>
                          ) : subStatus === "pending" ? (
                            <span className="text-xs font-semibold text-gold whitespace-nowrap">
                              Шалгагдаж байна
                            </span>
                          ) : subStatus === "rejected" ? (
                            <span className="text-xs font-semibold text-danger whitespace-nowrap">
                              Татгалзсан
                            </span>
                          ) : remaining === 0 ? (
                            <span className="text-xs text-text-subtle whitespace-nowrap">
                              Дууссан
                            </span>
                          ) : isInteractiveSurvey ? (
                            <Link
                              href={`/survey/${task.id}`}
                              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-accent-border bg-accent-soft px-3.5 text-xs font-semibold text-accent-text hover:bg-accent hover:text-accent-fg hover:border-accent transition-all whitespace-nowrap"
                            >
                              <span>Эхлүүлэх</span>
                              <ArrowRight
                                className="h-3.5 w-3.5"
                                aria-hidden="true"
                              />
                            </Link>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setActiveTask(task)}
                              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-accent-border bg-accent-soft px-3.5 text-xs font-semibold text-accent-text hover:bg-accent hover:text-accent-fg hover:border-accent transition-all cursor-pointer whitespace-nowrap"
                            >
                              <span>Гүйцэтгэх</span>
                              <ArrowRight
                                className="h-3.5 w-3.5"
                                aria-hidden="true"
                              />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </SculpturalCard>
                );
              })}
            </div>
          </>
        )}
      </section>

      {activeTask && (
        <TaskProofModal
          task={activeTask}
          onClose={() => setActiveTask(null)}
          onSuccess={(msg) => setToast({ ok: true, text: msg })}
        />
      )}

      <StudioModal
        open={Boolean(detailTask)}
        onClose={() => setDetailTask(null)}
        labelledBy="task-detail-modal-title"
        maxWidthClass="max-w-lg"
      >
        {detailTask &&
          (() => {
            const remaining = Math.max(
              0,
              detailTask.quotaTotal - detailTask.quotaUsed
            );
            const quotaPct = Math.min(
              100,
              Math.round((remaining / Math.max(1, detailTask.quotaTotal)) * 100)
            );
            const subStatus = submissionByTaskId.get(detailTask.id);
            const isInteractiveSurvey = Boolean(
              detailTask.questions && detailTask.questions.length > 0
            );
            const platformLabel =
              detailTask.platform === "mobile"
                ? "Гар утас"
                : detailTask.platform === "desktop"
                  ? "Веб · PC"
                  : "Бүх төхөөрөмж";

            return (
              <div className="p-6 space-y-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-2 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-full border border-border bg-surface-2 px-2.5 py-0.5 text-[11px] font-medium text-text-muted">
                        {CATEGORY_BADGE[detailTask.category]}
                      </span>
                      {detailTask.isFeatured && (
                        <span className="rounded-full border border-accent-border bg-accent-soft px-2.5 py-0.5 text-[11px] font-semibold text-accent-text">
                          Онцлох
                        </span>
                      )}
                    </div>
                    <h3
                      id="task-detail-modal-title"
                      className="font-display text-lg font-bold text-text leading-snug"
                    >
                      {detailTask.title}
                    </h3>
                  </div>

                  <button
                    type="button"
                    aria-label="Дэлгэрэнгүй цонх хаах"
                    onClick={() => setDetailTask(null)}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border bg-surface-2 text-text-muted hover:text-text cursor-pointer"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                <p className="text-xs sm:text-sm text-text-muted leading-relaxed">
                  {detailTask.description}
                </p>

                <div className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-surface-2/65 p-4 text-xs">
                  <div>
                    <p className="text-[11px] text-text-subtle">Шагнал</p>
                    <p className="font-mono text-base font-bold tabular-nums text-accent-text mt-0.5">
                      +{formatPoints(detailTask.rewardPoints)} оноо
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-text-subtle">Хугацаа</p>
                    <p className="text-sm font-semibold tabular-nums text-text mt-0.5">
                      ~{detailTask.estimatedMinutes} мин
                      {isInteractiveSurvey && detailTask.questions
                        ? ` · ${detailTask.questions.length} асуулт`
                        : ""}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-text-subtle">Үлдсэн квот</p>
                    <div className="mt-1 space-y-1">
                      <span className="font-mono font-semibold tabular-nums text-text">
                        {remaining}/{detailTask.quotaTotal}
                      </span>
                      <div className="h-1 w-24 overflow-hidden rounded-full bg-surface-3">
                        <div
                          className="h-full rounded-full bg-accent"
                          style={{ width: `${quotaPct}%` }}
                        />
                      </div>
                    </div>
                  </div>
                  <div>
                    <p className="text-[11px] text-text-subtle">
                      Төхөөрөмж &amp; Хүрээ
                    </p>
                    <p className="text-xs font-medium text-text mt-0.5">
                      {platformLabel}
                      {formatTargetAgeLabel(detailTask.targetAgeGroup)
                        ? ` · ${formatTargetAgeLabel(detailTask.targetAgeGroup)}`
                        : ""}
                      {formatTargetOccupationLabel(detailTask.targetOccupation)
                        ? ` · ${formatTargetOccupationLabel(detailTask.targetOccupation)}`
                        : ""}
                    </p>
                  </div>
                </div>

                {detailTask.instructions && (
                  <div
                    role="note"
                    className="rounded-xl border border-gold/55 border-l-4 border-l-gold bg-gold/12 p-4 shadow-[0_0_24px_rgba(245,158,11,0.10)] flex items-start gap-3"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-gold/45 bg-gold/20 text-gold">
                      <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div className="space-y-1 min-w-0">
                      <p className="text-xs font-extrabold uppercase tracking-[0.06em] text-gold">
                        Заавар &amp; Анхаарах зүйл
                      </p>
                      <p className="text-xs sm:text-[13px] font-semibold text-text leading-relaxed whitespace-pre-line">
                        {detailTask.instructions}
                      </p>
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-end gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setDetailTask(null)}
                    className="ink-btn-secondary h-9 rounded-full px-4 text-xs font-semibold cursor-pointer"
                  >
                    Хаах
                  </button>

                  {subStatus === "approved" ? (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-good">
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                      Биелүүлсэн
                    </span>
                  ) : subStatus === "pending" ? (
                    <span className="text-xs font-semibold text-gold">
                      Шалгагдаж байна
                    </span>
                  ) : subStatus === "rejected" ? (
                    <span className="text-xs font-semibold text-danger">
                      Татгалзсан
                    </span>
                  ) : remaining === 0 ? (
                    <span className="text-xs text-text-subtle">Дууссан</span>
                  ) : isInteractiveSurvey ? (
                    <Link
                      href={`/survey/${detailTask.id}`}
                      onClick={() => setDetailTask(null)}
                      className="ink-btn-primary h-9 rounded-full px-5 text-xs font-semibold gap-1.5"
                    >
                      <span>Эхлүүлэх</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        const target = detailTask;
                        setDetailTask(null);
                        setActiveTask(target);
                      }}
                      className="ink-btn-primary h-9 rounded-full px-5 text-xs font-semibold gap-1.5 cursor-pointer"
                    >
                      <span>Гүйцэтгэх</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            );
          })()}
      </StudioModal>
    </div>
  );
}
