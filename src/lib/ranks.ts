export type RankTierName =
  | "Iron"
  | "Bronze"
  | "Silver"
  | "Gold"
  | "Platinum"
  | "Diamond";

export interface RankTierConfig {
  name: RankTierName;
  minScore: number;
  bonusPercent: number;
  bonusRate: number;
  badgeClass: string;
}

export const RANK_TIERS: RankTierConfig[] = [
  {
    name: "Iron",
    minScore: 0,
    bonusPercent: 0,
    bonusRate: 0,
    badgeClass:
      "border-slate-500/30 bg-slate-500/15 text-slate-700 dark:text-slate-300",
  },
  {
    name: "Bronze",
    minScore: 100,
    bonusPercent: 2,
    bonusRate: 0.02,
    badgeClass:
      "border-amber-700/35 bg-amber-700/15 text-amber-800 dark:text-amber-400",
  },
  {
    name: "Silver",
    minScore: 300,
    bonusPercent: 4,
    bonusRate: 0.04,
    badgeClass:
      "border-zinc-400/45 bg-zinc-400/20 text-zinc-700 dark:text-zinc-200",
  },
  {
    name: "Gold",
    minScore: 600,
    bonusPercent: 6,
    bonusRate: 0.06,
    badgeClass:
      "border-yellow-500/40 bg-yellow-500/15 text-yellow-700 dark:text-yellow-400",
  },
  {
    name: "Platinum",
    minScore: 1000,
    bonusPercent: 8,
    bonusRate: 0.08,
    badgeClass:
      "border-cyan-500/40 bg-cyan-500/15 text-cyan-700 dark:text-cyan-300",
  },
  {
    name: "Diamond",
    minScore: 1600,
    bonusPercent: 10,
    bonusRate: 0.1,
    badgeClass:
      "border-border-strong bg-accent text-accent-fg",
  },
];

export interface RankInfo {
  name: RankTierName;
  bonusPercent: number;
  bonusRate: number;
  badgeClass: string;
  nextTier: RankTierConfig | null;
  progressPercent: number;
}

/**
 * Computes Rank metadata from an internal non-negative score.
 * Negative ranks do not exist; Iron (minScore: 0) is the lowest tier.
 */
export function getRankInfo(hiddenScore: number): RankInfo {
  const safeScore = Math.max(
    0,
    Math.floor(Number.isFinite(hiddenScore) ? hiddenScore : 0)
  );

  let tierIndex = 0;
  for (let i = 0; i < RANK_TIERS.length; i++) {
    if (safeScore >= RANK_TIERS[i].minScore) {
      tierIndex = i;
    }
  }

  const current = RANK_TIERS[tierIndex];
  const nextTier =
    tierIndex + 1 < RANK_TIERS.length ? RANK_TIERS[tierIndex + 1] : null;

  let progressPercent = 100;
  if (nextTier) {
    const span = Math.max(1, nextTier.minScore - current.minScore);
    const gained = Math.max(0, safeScore - current.minScore);
    progressPercent = Math.min(100, Math.max(0, Math.round((gained / span) * 100)));
  }

  return {
    name: current.name,
    bonusPercent: current.bonusPercent,
    bonusRate: current.bonusRate,
    badgeClass: current.badgeClass,
    nextTier,
    progressPercent,
  };
}

export function estimateHiddenScoreForEntry(entry: {
  hiddenRankScore?: number;
  pointsBalance: number;
  surveysCount: number;
}): number {
  if (typeof entry.hiddenRankScore === "number") {
    return Math.max(0, entry.hiddenRankScore);
  }
  return Math.max(0, Math.round(entry.pointsBalance / 42) + entry.surveysCount * 30);
}
