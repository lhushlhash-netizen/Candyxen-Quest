"use client";

import React from "react";
import { LeaderboardSection } from "@/components/LeaderboardSection";

export default function LeaderboardPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="space-y-1">
        <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-text">
          Шилдэг гишүүдийн чансаа
        </h1>
        <p className="text-xs sm:text-sm text-text-muted">
          Хамгийн их оноо цуглуулж, судалгаанд идэвхтэй оролцсон гишүүд.
        </p>
      </div>
      <LeaderboardSection />
    </div>
  );
}
