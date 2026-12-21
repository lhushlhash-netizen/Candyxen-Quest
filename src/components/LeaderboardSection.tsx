"use client";

import React, { useMemo } from "react";
import { Award, Crown } from "lucide-react";
import { useAppStore } from "@/components/AppStoreProvider";
import {
  SculpturalCard,
  DepthLayer,
} from "@/components/studio3d/SculpturalCard";
import { formatPoints } from "@/lib/config";
import {
  estimateHiddenScoreForEntry,
  getRankInfo,
  type RankInfo,
} from "@/lib/ranks";
import type { LeaderboardEntry } from "@/lib/types";

interface RankedRow extends LeaderboardEntry {
  position: number;
  rankInfo: RankInfo;
}

const PODIUM_BADGE: Record<number, { ring: string; label: string }> = {
  1: {
    ring: "border-gold/55 bg-gold/15 text-gold",
    label: "Тэргүүлэгч",
  },
  2: {
    ring: "border-border-strong bg-surface-2 text-text",
    label: "Дэд байр",
  },
  3: {
    ring: "border-border-strong bg-surface-2 text-text-muted",
    label: "Гуравдугаар",
  },
};

export function LeaderboardSection() {
  const {
    user,
    visibleDisplayName,
    isAuthenticated,
    leaderboardPeers,
  } = useAppStore();

  const { topTen, currentUserRow } = useMemo(() => {
    const pool = [...leaderboardPeers];
    const hasMe = pool.some(
      (p) => p.isCurrentUser || (isAuthenticated && p.id === user.id)
    );
    if (isAuthenticated && !hasMe) {
      pool.push({
        id: user.id,
        displayName: visibleDisplayName,
        pointsBalance: user.pointsBalance,
        pointsHidden: user.hidePoints,
        surveysCount: user.completedSurveysCount,
        hiddenRankScore: user.hiddenRankScore,
        isCurrentUser: true,
      });
    }

    const prepared = pool.map((entry) => ({
      ...entry,
      isCurrentUser:
        Boolean(entry.isCurrentUser) || (isAuthenticated && entry.id === user.id),
    }));

    const hasServerRanks = prepared.some(
      (entry) => typeof entry.rankPosition === "number" && entry.rankPosition > 0
    );

    const sorted: RankedRow[] = prepared
      .sort((a, b) => {
        if (hasServerRanks) {
          const ra = a.rankPosition ?? Number.MAX_SAFE_INTEGER;
          const rb = b.rankPosition ?? Number.MAX_SAFE_INTEGER;
          if (ra !== rb) return ra - rb;
        }
        if (b.pointsBalance !== a.pointsBalance) {
          return b.pointsBalance - a.pointsBalance;
        }
        return b.surveysCount - a.surveysCount;
      })
      .map((entry, idx) => ({
        ...entry,
        position: entry.rankPosition ?? idx + 1,
        rankInfo: getRankInfo(estimateHiddenScoreForEntry(entry)),
      }));

    const top10 = sorted.slice(0, 10);
    const mine = sorted.find((r) => r.isCurrentUser) ?? null;
    return { topTen: top10, currentUserRow: mine };
  }, [
    isAuthenticated,
    leaderboardPeers,
    user.completedSurveysCount,
    user.hiddenRankScore,
    user.hidePoints,
    user.id,
    user.pointsBalance,
    visibleDisplayName,
  ]);

  const isOutsideTopTen = Boolean(
    currentUserRow && currentUserRow.position > 10
  );
  const tenthRow = topTen[9];
  const tenthScoreHidden = Boolean(tenthRow?.pointsHidden);
  const tenthScore = tenthScoreHidden ? 0 : (tenthRow?.pointsBalance ?? 0);
  const pointsToTopTen = Math.max(1, tenthScore - user.pointsBalance + 1);

  const renderScore = (row: RankedRow) => {
    if (row.pointsHidden || (row.isCurrentUser && user.hidePoints)) {
      return "•••• оноо";
    }
    return `${formatPoints(row.pointsBalance)} оноо`;
  };

  const renderRow = (row: RankedRow) => {
    const pod = PODIUM_BADGE[row.position];
    return (
      <div
        key={row.id}
        className={`flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 text-sm transition-colors ${
          row.isCurrentUser ? "bg-accent-soft" : "hover:bg-surface-2"
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <span
            className={`flex h-8 w-8 items-center justify-center rounded-lg border font-mono text-xs font-bold tabular-nums shrink-0 ${
              pod
                ? pod.ring
                : row.isCurrentUser
                  ? "border-accent-border bg-accent text-accent-fg"
                  : "border-border bg-surface-2 text-text-muted"
            }`}
          >
            #{row.position}
          </span>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="font-semibold text-text truncate">
                {row.displayName}{" "}
                {row.isCurrentUser && (
                  <span className="text-xs font-bold text-accent-text">
                    (Та)
                  </span>
                )}
              </p>
              <span
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-semibold ${row.rankInfo.badgeClass}`}
              >
                {row.rankInfo.name}
                {row.rankInfo.bonusPercent > 0 &&
                  ` +${row.rankInfo.bonusPercent}%`}
              </span>
            </div>
            <p className="text-[11px] font-medium tabular-nums text-text-muted mt-0.5">
              {row.surveysCount} судалгаа биелүүлсэн
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 font-mono font-bold tabular-nums text-accent-text shrink-0 text-xs sm:text-sm">
          {row.position <= 3 && <Award className="h-4 w-4" aria-hidden="true" />}
          <span>{renderScore(row)}</span>
        </div>
      </div>
    );
  };

  const showPodium = topTen.length >= 3;
  const tableRows = showPodium ? topTen.slice(3) : topTen;

  return (
    <div className="space-y-5">
      {showPodium && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          {topTen.slice(0, 3).map((entry) => {
            const pod = PODIUM_BADGE[entry.position];
            return (
              <SculpturalCard
                key={`pod-${entry.id}`}
                className="p-4 flex flex-col justify-between gap-3"
              >
                <DepthLayer depth="float" className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px] font-bold whitespace-nowrap shrink-0 ${pod.ring}`}
                    >
                      {entry.position === 1 && (
                        <Crown className="h-3 w-3 shrink-0" aria-hidden="true" />
                      )}
                      #{entry.position} {pod.label}
                    </span>
                    <span className="text-[11px] font-medium text-text-muted tabular-nums whitespace-nowrap shrink-0">
                      {entry.surveysCount} судалгаа
                    </span>
                  </div>
                  <p className="font-bold text-base text-text truncate">
                    {entry.displayName}{" "}
                    {entry.isCurrentUser && (
                      <span className="text-xs text-accent-text">(Та)</span>
                    )}
                  </p>
                </DepthLayer>
                <DepthLayer
                  depth="peak"
                  className="pt-2.5 border-t border-border flex items-center justify-between"
                >
                  <span className="text-[11px] text-text-muted">
                    {entry.rankInfo.name}
                  </span>
                  <span className="font-mono text-sm font-bold tabular-nums text-accent-text">
                    {renderScore(entry)}
                  </span>
                </DepthLayer>
              </SculpturalCard>
            );
          })}
        </div>
      )}

      {(tableRows.length > 0 || (isOutsideTopTen && currentUserRow)) && (
        <section className="ink-card overflow-hidden">
          <div className="flex items-center justify-between border-b border-border px-4 sm:px-5 py-3 text-[11px] font-semibold text-text-subtle">
            <span>Байр &amp; Гишүүн</span>
            <span>Нийт оноо</span>
          </div>
          <div className="divide-y divide-border">
            {tableRows.map((row) => renderRow(row))}

            {isOutsideTopTen && currentUserRow && (
              <>
                {renderRow(currentUserRow)}

                <div className="bg-surface-2 px-4 py-2.5 text-center text-[11px] font-medium tabular-nums text-text-muted">
                  {tenthScoreHidden ? (
                    "Топ 10-д орохын тулд судалгаа, даалгавраа үргэлжлүүлэн биелүүлээрэй."
                  ) : (
                    <>
                      Эхний 10-т ороход{" "}
                      <strong className="text-accent-text font-bold">
                        +{formatPoints(pointsToTopTen)} оноо
                      </strong>{" "}
                      үлдсэн байна.
                    </>
                  )}
                </div>
              </>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
