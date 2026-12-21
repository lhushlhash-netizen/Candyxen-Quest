"use client";

import React from "react";
import { useAppStore } from "@/components/AppStoreProvider";
import { MinimalLanding } from "@/components/landing/MinimalLanding";
import { pointsToMnt, REWARDS } from "@/lib/config";

export default function WelcomePage() {
  const {
    tasks,
    proofs,
    leaderboardPeers,
    platformStats,
    isLiveSupabase,
    isHydrated,
  } = useAppStore();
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
