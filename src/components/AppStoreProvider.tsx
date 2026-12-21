"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { usePathname } from "next/navigation";
import {
  type CommercialBankCode,
  isValidCommercialAccountFormat,
  isValidCommercialBankCode,
  normalizeBankAccountInput,
} from "@/lib/banks";
import type { SavedBankAccount } from "@/lib/types";
import {
  calcReferralBonus,
  DAILY_CHECKIN_POINTS,
  formatPoints,
  getReferralTier,
  isManualPayoutReward,
  isSupabaseConfigured,
  POINTS_PER_MNT,
  REWARDS,
} from "@/lib/config";
import { MILESTONE_QUESTS } from "@/lib/milestones";
import {
  mapEbarimtDataFromRow,
  mapEbarimtStatusFromRow,
} from "@/lib/ebarimt";
import { downloadAnonymizedAdvertiserCsv } from "@/lib/csvExport";
import {
  canonicalizeEmail,
  hashLocalPassword,
  isValidEmail,
  isValidMongolianPhone,
  isValidUsername,
  normalizePhone,
  normalizeUsername,
  verifyLocalPassword,
} from "@/lib/localAuth";
import {
  INITIAL_ADVERTISER_ORDERS,
  INITIAL_CREATOR_REQUESTS,
  INITIAL_LEADERBOARD_PEERS,
  INITIAL_LEDGER,
  INITIAL_PROMO_CODES,
  INITIAL_PROOFS,
  INITIAL_REDEMPTIONS,
  INITIAL_SPONSOR_BANNER,
  INITIAL_SUBMISSIONS,
  INITIAL_SUPPORT_TICKETS,
  INITIAL_TASKS,
  INITIAL_USER,
} from "@/lib/mockData";
import { createDynamicTrapQuestion } from "@/lib/attentionTraps";
import {
  buildAnonymizedSurveyReport,
  maskHiddenName,
  validateCampaignPrivacy,
  type AnonymizedSurveyReport,
} from "@/lib/privacyGuard";
import { inspectTaskUrlSafety } from "@/lib/phishingGuard";
import {
  matchesTargetAge,
  matchesTargetOccupation,
} from "@/lib/demographics";
import { getRankInfo } from "@/lib/ranks";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  sanitizeHttpUrl,
  sanitizeImageDataUrl,
  sanitizeSafeHref,
  sanitizeSupportImageUrl,
} from "@/lib/url";
import type {
  AdvertiserOrder,
  AgeGroup,
  AutomatedCampaignInput,
  CreatorAccessRequest,
  EbarimtReceiptData,
  InAppNotification,
  LeaderboardEntry,
  LedgerEntry,
  LocationType,
  OccupationType,
  OfferwallElapsedWindow,
  PayoutProof,
  PromoCodeItem,
  QPayPaymentReceipt,
  RedemptionRequest,
  SponsorBannerConfig,
  SupportTicket,
  SupportTicketCategory,
  SurveyQuestion,
  TaskItem,
  TaskSubmission,
  UserProfile,
} from "@/lib/types";

const STORAGE_KEY = "daalgavar_app_state_v1";
const AUTH_MODE_KEY = "daalgavar_auth_mode_v2";
const LOCAL_ACCOUNTS_KEY = "daalgavar_local_accounts_v1";
const PENDING_REF_KEY = "daalgavar_pending_ref_v1";
const GOAL_REWARD_KEY_PREFIX = "daalgavar_goal_reward_v1_";
const READ_NOTIFS_KEY_PREFIX = "daalgavar_read_notifs_v1_";
const DEV_TEST_GRANT_KEY = "candyxen_dev_test_grant_100m_v1";
const SAFE_CODE_RE = /^[A-Z0-9_-]{3,24}$/;
export const DEMO_DEFAULT_PASSWORD = "Demo1234!";

interface LocalAccountRecord {
  user: UserProfile;
  saltHex: string;
  hashHex: string;
  submissions: TaskSubmission[];
  ledger: LedgerEntry[];
  redemptions: RedemptionRequest[];
}

interface LocalIdentityEntry {
  id: string;
  usernameLower: string;
  emailLower: string;
  canonicalEmail: string;
  phoneNormalized: string;
}

interface AppState {
  user: UserProfile;
  tasks: TaskItem[];
  submissions: TaskSubmission[];
  ledger: LedgerEntry[];
  redemptions: RedemptionRequest[];
  proofs: PayoutProof[];
  promoCodes: PromoCodeItem[];
  advertiserOrders: AdvertiserOrder[];
  creatorRequests: CreatorAccessRequest[];
  supportTickets: SupportTicket[];
  sponsorBanner: SponsorBannerConfig;
  bannedUserIds: string[];
}

export interface ActionResult {
  ok: boolean;
  message: string;
  code?: string;
  email?: string;
}

export interface PlatformStats {
  activeTasks: number;
  totalUsers: number;
  totalPaidOutMnt: number;
}

interface AppStoreContextValue extends AppState {
  isLiveSupabase: boolean;
  isHydrated: boolean;
  isAuthenticated: boolean;
  authLoading: boolean;
  platformStats: PlatformStats | null;
  leaderboardPeers: LeaderboardEntry[];
  isAdminAuthenticated: boolean;
  adminAuthChecked: boolean;
  refreshLiveData: () => Promise<void>;
  refreshAdminData: () => Promise<void>;
  refreshAdminSession: () => Promise<boolean>;
  visibleDisplayName: string;
  myCreatorRequest: CreatorAccessRequest | null;
  hasCreatorAccess: boolean;
  canRequestPayout: boolean;
  invitedFriendsCount: number;
  completedTasksCount: number;
  claimedMilestoneKeys: string[];
  claimMilestoneBonus: (milestoneKey: string) => Promise<ActionResult>;
  createSupportTicket: (input: {
    category: SupportTicketCategory;
    subject: string;
    message: string;
    relatedTaskId?: string;
    relatedTaskTitle?: string;
    offerwallElapsed?: OfferwallElapsedWindow;
    offerwallTxId?: string;
    proofImageDataUrl?: string;
  }) => Promise<ActionResult>;
  replySupportTicket: (
    ticketId: string,
    adminReply: string,
    options?: {
      status?: "resolved" | "rejected" | "waiting_offerwall";
      markAsFake?: boolean;
    }
  ) => Promise<ActionResult>;
  goalRewardKey: string | null;
  setGoalRewardKey: (rewardKey: string | null) => void;
  notifications: InAppNotification[];
  unreadNotificationsCount: number;
  markNotificationRead: (notificationId: string) => void;
  markAllNotificationsRead: () => void;
  dailyCheckin: () => Promise<ActionResult>;
  submitTaskProof: (
    taskId: string,
    proofText: string,
    proofImageDataUrl?: string,
    meta?: {
      proofImageHash?: string;
      aiVerified?: boolean;
      aiVerificationNote?: string;
    }
  ) => Promise<ActionResult>;
  completeAutoVerifiedTask: (
    taskId: string,
    proofText: string,
    note: string,
    meta?: { serverCredited?: boolean; pointsEarned?: number }
  ) => Promise<ActionResult>;
  completeSurvey: (
    taskId: string,
    audit: {
      passed: boolean;
      durationSec: number;
      qualityScore: number;
      fraudFlags: string[];
      trustPenalty: number;
      reason?: string;
      deviceHash?: string;
      answers?: Record<string, string>;
      serverCredited?: boolean;
      pointsEarned?: number;
    }
  ) => Promise<ActionResult & { pointsEarned: number }>;
  requestRedemption: (
    rewardKey: string,
    destination: string
  ) => Promise<ActionResult>;
  cancelRedemption: (redemptionId: string) => Promise<ActionResult>;
  approveSubmission: (submissionId: string) => Promise<ActionResult>;
  rejectSubmission: (submissionId: string) => Promise<ActionResult>;
  markRedemptionPaid: (
    redemptionId: string,
    deliveryNote?: string
  ) => Promise<ActionResult>;
  refundRedemption: (
    redemptionId: string,
    deliveryNote?: string
  ) => Promise<ActionResult>;
  createTask: (
    input: Omit<TaskItem, "id" | "quotaUsed" | "createdAt">
  ) => Promise<ActionResult>;
  toggleTaskActive: (taskId: string) => Promise<void>;
  deleteTask: (taskId: string) => Promise<void>;
  toggleBanUser: (userId: string) => Promise<void>;
  applyReferralCode: (code: string) => Promise<ActionResult>;
  redeemPromoCode: (code: string) => Promise<ActionResult>;
  createPromoCode: (
    code: string,
    points: number,
    maxUses: number
  ) => Promise<ActionResult>;
  togglePromoCode: (id: string) => Promise<void>;
  submitAdvertiserOrder: (
    input: Omit<AdvertiserOrder, "id" | "status" | "createdAt">
  ) => Promise<ActionResult>;
  markAdvertiserOrderContacted: (id: string) => Promise<void>;
  requestCreatorAccess: (input: {
    orgName: string;
    contact: string;
    purpose: string;
  }) => Promise<ActionResult>;
  reviewCreatorRequest: (
    requestId: string,
    decision: "approved" | "rejected",
    reviewNote?: string
  ) => Promise<ActionResult>;
  createAutomatedCampaign: (
    input: AutomatedCampaignInput
  ) => Promise<
    ActionResult & { orderId?: string; taskId?: string; paymentRef?: string }
  >;
  toggleMyCampaignActive: (taskId: string) => Promise<ActionResult>;
  updateMyCampaign: (input: {
    taskId: string;
    title: string;
    description: string;
    instructions: string;
    targetAgeGroup: string;
    targetOccupation: string;
    closesAt: string | null;
    questions?: SurveyQuestion[];
  }) => Promise<ActionResult>;
  closeMyCampaign: (taskId: string) => Promise<ActionResult>;
  activateAdvertiserOrder: (orderId: string) => Promise<ActionResult>;
  confirmLocalOrderPaid: (
    orderId: string,
    receipt?: QPayPaymentReceipt
  ) => Promise<ActionResult>;
  refundUnfilledCampaign: (input: {
    orderId: string;
    refundMode: "points" | "bank";
    bankDetails?: string;
  }) => Promise<ActionResult>;
  completeAdvertiserBankRefund: (
    orderId: string,
    adminNote?: string
  ) => Promise<ActionResult>;
  markOrderEbarimtCancelled: (
    orderId: string,
    note?: string
  ) => Promise<ActionResult>;
  recordOrderEbarimtIssued: (
    orderId: string,
    receipt: EbarimtReceiptData,
    issuedAt?: string
  ) => void;
  getAdvertiserSurveyReport: (
    taskId: string
  ) => Promise<AnonymizedSurveyReport | null>;
  downloadMyCampaignCsv: (
    taskId: string
  ) => Promise<{ ok: boolean; count: number; message: string }>;
  checkIdentityAvailability: (
    field: "username" | "email" | "phone",
    value: string
  ) => { available: boolean; reason?: string };
  updateSponsorBanner: (cfg: SponsorBannerConfig) => Promise<ActionResult>;
  updateProfileSettings: (patch: {
    displayName?: string;
    hideName?: boolean;
    hidePoints?: boolean;
    ageGroup?: AgeGroup;
    occupation?: OccupationType;
    location?: LocationType;
  }) => Promise<ActionResult>;
  updateSavedBankAccount: (
    input: {
      bankCode: CommercialBankCode;
      accountNumber: string;
      holderName: string;
    } | null
  ) => Promise<ActionResult>;
  toggleHidePoints: () => void;
  loginAdmin: (input: {
    email: string;
    password: string;
    totpCode?: string;
    turnstileToken?: string;
  }) => Promise<ActionResult>;
  logoutAdmin: () => Promise<void>;
  registerAccount: (input: {
    username: string;
    displayName?: string;
    email: string;
    phone: string;
    password: string;
    ageGroup: AgeGroup;
    occupation: OccupationType;
    location: LocationType;
    referralCode?: string;
    acceptedTerms?: boolean;
    turnstileToken?: string;
  }) => Promise<ActionResult>;
  signInWithIdentifier: (
    identifier: string,
    password: string
  ) => Promise<ActionResult>;
  signInDemoAccount: () => Promise<ActionResult>;
  signInWithGoogle: () => Promise<ActionResult>;
  needsOnboarding: boolean;
  completeGoogleOnboarding: (input: {
    username: string;
    password: string;
    phone: string;
    ageGroup: AgeGroup;
    occupation: OccupationType;
    location: LocationType;
    referralCode?: string;
    acceptedTerms: boolean;
  }) => Promise<ActionResult>;
  requestPasswordReset: (
    email: string,
    newLocalPassword?: string
  ) => Promise<ActionResult>;
  isUsingDefaultDemoPassword: boolean;
  completePasswordRecovery: (newPassword: string) => Promise<ActionResult>;
  updatePassword: (
    currentPassword: string,
    newPassword: string
  ) => Promise<ActionResult>;
  updateEmail: (
    newEmail: string,
    currentPassword: string
  ) => Promise<ActionResult>;
  updateUsername: (
    newUsername: string,
    currentPassword: string
  ) => Promise<ActionResult>;
  updateAccountCredentials: (input: {
    currentPassword: string;
    newUsername?: string;
    newEmail?: string;
    newPhone?: string;
    newPassword?: string;
  }) => Promise<ActionResult>;
  deleteMyAccount: (currentPassword: string) => Promise<ActionResult>;
  signOut: () => Promise<void>;
  resetDemoData: () => void;
}

const GUEST_USER: UserProfile = {
  id: "guest",
  username: "guest",
  displayName: "Зочин",
  email: "",
  role: "user",
  pointsBalance: 0,
  trustScore: 100,
  hiddenRankScore: 0,
  referralCode: "",
  referredByCode: null,
  referralEarnedPoints: 0,
  lastCheckinDate: null,
  checkinStreak: 0,
  completedSurveysCount: 0,
  hideName: false,
  hidePoints: false,
  ageGroup: "18-24",
  occupation: "student_uni",
  location: "ulaanbaatar",
};

const DEFAULT_STATE: AppState = {
  user: INITIAL_USER,
  tasks: INITIAL_TASKS,
  submissions: INITIAL_SUBMISSIONS,
  ledger: INITIAL_LEDGER,
  redemptions: INITIAL_REDEMPTIONS,
  proofs: INITIAL_PROOFS,
  promoCodes: INITIAL_PROMO_CODES,
  advertiserOrders: INITIAL_ADVERTISER_ORDERS,
  creatorRequests: INITIAL_CREATOR_REQUESTS,
  supportTickets: INITIAL_SUPPORT_TICKETS,
  sponsorBanner: INITIAL_SPONSOR_BANNER,
  bannedUserIds: [],
};

const AppStoreContext = createContext<AppStoreContextValue | null>(null);

function uid(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function yesterdayIsoDate(): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

function generateLocalReferralCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(7));
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

function generatePaymentRef(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  let out = "DAAL-";
  for (let i = 0; i < bytes.length; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

function safeJsonParse<T>(raw: string): T | null {
  try {
    return JSON.parse(raw, (key, value) =>
      key === "__proto__" || key === "constructor" || key === "prototype"
        ? undefined
        : value
    ) as T;
  } catch {
    return null;
  }
}

function collectAllLocalSubmissions(
  currentSubmissions: TaskSubmission[]
): TaskSubmission[] {
  const byId = new Map<string, TaskSubmission>();
  for (const s of currentSubmissions) {
    byId.set(s.id, s);
  }
  try {
    const rawShared = window.localStorage.getItem(STORAGE_KEY);
    const parsedShared = rawShared
      ? safeJsonParse<Partial<AppState>>(rawShared)
      : null;
    for (const s of parsedShared?.submissions ?? []) {
      if (s?.id && !byId.has(s.id)) byId.set(s.id, s);
    }
    const rawAccs = window.localStorage.getItem(LOCAL_ACCOUNTS_KEY);
    const accounts = rawAccs
      ? safeJsonParse<Record<string, LocalAccountRecord>>(rawAccs)
      : null;
    if (accounts && typeof accounts === "object") {
      for (const acc of Object.values(accounts)) {
        for (const s of acc?.submissions ?? []) {
          if (s?.id && !byId.has(s.id)) byId.set(s.id, s);
        }
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return Array.from(byId.values());
}

function buildLocalIdentityDirectory(): LocalIdentityEntry[] {
  const list: LocalIdentityEntry[] = [];
  const seenIds = new Set<string>();
  try {
    const rawShared = window.localStorage.getItem(STORAGE_KEY);
    const parsedShared = rawShared
      ? safeJsonParse<Partial<AppState>>(rawShared)
      : null;
    const demoUser = parsedShared?.user ?? INITIAL_USER;
    if (demoUser?.id && demoUser.id !== "guest") {
      seenIds.add(demoUser.id);
      const emailLower = (demoUser.email ?? INITIAL_USER.email)
        .trim()
        .toLowerCase();
      list.push({
        id: demoUser.id,
        usernameLower: (demoUser.username ?? INITIAL_USER.username)
          .trim()
          .toLowerCase(),
        emailLower,
        canonicalEmail: canonicalizeEmail(emailLower),
        phoneNormalized: normalizePhone(
          demoUser.phone ?? INITIAL_USER.phone ?? ""
        ),
      });
    }
  } catch {
    seenIds.add(INITIAL_USER.id);
    list.push({
      id: INITIAL_USER.id,
      usernameLower: INITIAL_USER.username.toLowerCase(),
      emailLower: INITIAL_USER.email.toLowerCase(),
      canonicalEmail: canonicalizeEmail(INITIAL_USER.email),
      phoneNormalized: normalizePhone(INITIAL_USER.phone ?? ""),
    });
  }

  const accounts = readLocalAccounts();
  for (const [emailKey, acc] of Object.entries(accounts)) {
    if (!acc?.user?.id || seenIds.has(acc.user.id)) continue;
    seenIds.add(acc.user.id);
    const emailLower = (acc.user.email || emailKey).trim().toLowerCase();
    list.push({
      id: acc.user.id,
      usernameLower: (acc.user.username ?? "").trim().toLowerCase(),
      emailLower,
      canonicalEmail: canonicalizeEmail(emailLower),
      phoneNormalized: normalizePhone(acc.user.phone ?? ""),
    });
  }
  return list;
}

function normalizeMlbbLockKey(dest: string): string {
  const m = dest.trim().toLowerCase().match(/^(\d{5,12})\s*\((\d{3,6})\)/);
  return m ? `${m[1]}(${m[2]})` : dest.trim().toLowerCase();
}

function findLocalReferrerCode(candidateCode: string): string | null {
  const clean = candidateCode.trim().toUpperCase();
  if (!SAFE_CODE_RE.test(clean) || clean.length < 4) return null;
  try {
    const rawShared = window.localStorage.getItem(STORAGE_KEY);
    const parsedShared = rawShared
      ? safeJsonParse<Partial<AppState>>(rawShared)
      : null;
    const demoCode = (
      parsedShared?.user?.referralCode ?? INITIAL_USER.referralCode
    )
      .trim()
      .toUpperCase();
    if (demoCode === clean) return clean;
  } catch {
    if (INITIAL_USER.referralCode.toUpperCase() === clean) return clean;
  }
  const accounts = readLocalAccounts();
  for (const acc of Object.values(accounts)) {
    if (acc?.user?.referralCode?.trim().toUpperCase() === clean) {
      return clean;
    }
  }
  return null;
}

function creditLocalReferrerBonus(
  referredByCode: string | null | undefined,
  earnedPoints: number,
  sourceTitle: string
) {
  const code = referredByCode?.trim().toUpperCase();
  if (!code || earnedPoints <= 0) return;

  try {
    const rawShared = window.localStorage.getItem(STORAGE_KEY);
    const parsedShared = rawShared
      ? safeJsonParse<Partial<AppState>>(rawShared)
      : null;
    const demoUser = parsedShared?.user ?? INITIAL_USER;
    const accounts = readLocalAccounts();

    let inviterCount = 0;
    for (const acc of Object.values(accounts)) {
      if (acc?.user?.referredByCode?.trim().toUpperCase() === code) {
        inviterCount += 1;
      }
    }
    if (
      demoUser.id === INITIAL_USER.id &&
      demoUser.referralCode?.trim().toUpperCase() === code &&
      (demoUser.referralEarnedPoints ?? 0) > 0
    ) {
      inviterCount += 2;
    }

    const tier = getReferralTier(inviterCount).current;
    const bonus = calcReferralBonus(earnedPoints, tier.rate);
    if (bonus <= 0) return;

    const entry: LedgerEntry = {
      id: `led-ref-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      amount: bonus,
      type: "referral_bonus",
      description: `Урилгын ${tier.percent}% урамшуулал (${sourceTitle})`,
      createdAt: new Date().toISOString(),
    };

    if (demoUser.referralCode?.trim().toUpperCase() === code) {
      const nextShared: AppState = {
        ...(parsedShared ? { ...DEFAULT_STATE, ...parsedShared } : DEFAULT_STATE),
        user: {
          ...demoUser,
          pointsBalance: (demoUser.pointsBalance ?? 0) + bonus,
          referralEarnedPoints: (demoUser.referralEarnedPoints ?? 0) + bonus,
        },
        ledger: [entry, ...(parsedShared?.ledger ?? INITIAL_LEDGER)],
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextShared));
      return;
    }

    for (const [k, acc] of Object.entries(accounts)) {
      if (acc?.user?.referralCode?.trim().toUpperCase() === code) {
        accounts[k] = {
          ...acc,
          user: {
            ...acc.user,
            pointsBalance: (acc.user.pointsBalance ?? 0) + bonus,
            referralEarnedPoints: (acc.user.referralEarnedPoints ?? 0) + bonus,
          },
          ledger: [entry, ...(acc.ledger ?? [])],
        };
        writeLocalAccounts(accounts);
        return;
      }
    }
  } catch {
    // Ignore storage quota warnings
  }
}

function collectAllLocalRedemptions(
  currentReds: RedemptionRequest[]
): RedemptionRequest[] {
  const byId = new Map<string, RedemptionRequest>();
  for (const r of currentReds) {
    byId.set(r.id, r);
  }
  try {
    const rawShared = window.localStorage.getItem(STORAGE_KEY);
    const parsedShared = rawShared
      ? safeJsonParse<Partial<AppState>>(rawShared)
      : null;
    for (const r of parsedShared?.redemptions ?? []) {
      if (r?.id && !byId.has(r.id)) byId.set(r.id, r);
    }
    const accounts = readLocalAccounts();
    for (const acc of Object.values(accounts)) {
      for (const r of acc?.redemptions ?? []) {
        if (r?.id && !byId.has(r.id)) byId.set(r.id, r);
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return Array.from(byId.values());
}

function readLocalAccounts(): Record<string, LocalAccountRecord> {
  try {
    const raw = window.localStorage.getItem(LOCAL_ACCOUNTS_KEY);
    if (!raw) return {};
    const parsed = safeJsonParse<Record<string, LocalAccountRecord>>(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocalAccounts(accounts: Record<string, LocalAccountRecord>) {
  try {
    window.localStorage.setItem(LOCAL_ACCOUNTS_KEY, JSON.stringify(accounts));
  } catch {
    // Ignore quota warnings
  }
}

function applyDevTestPointsGrant(
  user: UserProfile,
  ledger: LedgerEntry[]
): { user: UserProfile; ledger: LedgerEntry[]; granted: boolean } {
  if (
    process.env.NODE_ENV === "production" ||
    typeof window === "undefined"
  ) {
    return { user, ledger, granted: false };
  }
  const grantKey = `${DEV_TEST_GRANT_KEY}:${user.id}`;
  try {
    if (window.localStorage.getItem(grantKey)) {
      return { user, ledger, granted: false };
    }
    window.localStorage.setItem(grantKey, "1");
    if (user.pointsBalance >= 100_000_000) {
      return { user, ledger, granted: false };
    }
    const nextUser: UserProfile = {
      ...user,
      pointsBalance: user.pointsBalance + 100_000_000,
    };
    const devEntry: LedgerEntry = {
      id: `led-dev-100m-${user.id}`,
      amount: 100_000_000,
      type: "promo",
      description: "Туршилтын үлдэгдэл (+100,000,000 оноо)",
      createdAt: new Date().toISOString(),
    };
    return {
      user: nextUser,
      ledger: [devEntry, ...ledger],
      granted: true,
    };
  } catch {
    return { user, ledger, granted: false };
  }
}

function normalizeRefundMode(raw: unknown): "points" | "bank" | undefined {
  if (raw === "points" || raw === "points_instant") return "points";
  if (raw === "bank" || raw === "bank_manual" || raw === "bank_transfer") {
    return "bank";
  }
  return undefined;
}

function mapQPayReceiptFromRow(
  rawReceipt: unknown,
  rawPaymentId: unknown
): QPayPaymentReceipt | null {
  if (rawReceipt && typeof rawReceipt === "object") {
    const rec = rawReceipt as Record<string, unknown>;
    const pid = String(rec.paymentId ?? rawPaymentId ?? "").trim();
    if (pid) {
      return {
        paymentId: pid,
        paymentWallet:
          typeof rec.paymentWallet === "string" ? rec.paymentWallet : undefined,
        paymentType:
          typeof rec.paymentType === "string" ? rec.paymentType : undefined,
        paidAt: typeof rec.paidAt === "string" ? rec.paidAt : undefined,
        bankCode: typeof rec.bankCode === "string" ? rec.bankCode : undefined,
        bankTransactionNo:
          typeof rec.bankTransactionNo === "string"
            ? rec.bankTransactionNo
            : undefined,
        bankTransactionId:
          typeof rec.bankTransactionId === "string"
            ? rec.bankTransactionId
            : undefined,
      };
    }
  }
  const fallbackPid =
    typeof rawPaymentId === "string" ? rawPaymentId.trim() : "";
  return fallbackPid ? { paymentId: fallbackPid } : null;
}

function safeInt(val: unknown, fallback: number, max = 1_000_000_000): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(0, Math.floor(n)));
}

function sanitizeSavedBankAccount(raw: unknown): SavedBankAccount | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const bankCode = String(obj.bankCode ?? "").trim().toUpperCase();
  if (!isValidCommercialBankCode(bankCode)) return null;
  const accountNumber = normalizeBankAccountInput(
    String(obj.accountNumber ?? "")
  );
  if (!isValidCommercialAccountFormat(accountNumber)) return null;
  const holderName = String(obj.holderName ?? "")
    .replace(/[\u0000-\u001F\u007F]/g, "")
    .trim()
    .slice(0, 80);
  if (holderName.length < 2) return null;
  const updatedAt =
    typeof obj.updatedAt === "string" && obj.updatedAt
      ? obj.updatedAt
      : new Date().toISOString();
  return { bankCode, accountNumber, holderName, updatedAt };
}

function sanitizeStoredUser(rawUser?: Partial<UserProfile>): UserProfile {
  const fallbackUsername =
    rawUser?.username?.trim().toLowerCase() ||
    rawUser?.email?.split("@")[0]?.replace(/[^a-z0-9_.-]/gi, "_").toLowerCase() ||
    INITIAL_USER.username;
  return {
    ...INITIAL_USER,
    ...rawUser,
    role: "user",
    username: String(fallbackUsername).slice(0, 24),
    displayName: String(rawUser?.displayName ?? INITIAL_USER.displayName).slice(
      0,
      48
    ),
    pointsBalance: safeInt(rawUser?.pointsBalance, INITIAL_USER.pointsBalance),
    trustScore: safeInt(rawUser?.trustScore, INITIAL_USER.trustScore, 100),
    referralEarnedPoints: safeInt(
      rawUser?.referralEarnedPoints,
      INITIAL_USER.referralEarnedPoints
    ),
    hiddenRankScore: safeInt(
      rawUser?.hiddenRankScore,
      INITIAL_USER.hiddenRankScore
    ),
    checkinStreak: safeInt(rawUser?.checkinStreak, 0, 7),
    completedSurveysCount: safeInt(
      rawUser?.completedSurveysCount,
      INITIAL_USER.completedSurveysCount,
      100_000
    ),
    hideName: Boolean(rawUser?.hideName ?? false),
    hidePoints: Boolean(rawUser?.hidePoints ?? false),
    savedBankAccount: sanitizeSavedBankAccount(rawUser?.savedBankAccount),
  };
}

export function AppStoreProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [state, setState] = useState<AppState>(() =>
    isSupabaseConfigured()
      ? {
          ...DEFAULT_STATE,
          user: GUEST_USER,
          tasks: [],
          submissions: [],
          ledger: [],
          redemptions: [],
          proofs: [],
          promoCodes: [],
          advertiserOrders: [],
          creatorRequests: [],
          supportTickets: [],
        }
      : DEFAULT_STATE
  );
  const [platformStats, setPlatformStats] = useState<PlatformStats | null>(null);
  const [isHydrated, setIsHydrated] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [remoteLeaderboard, setRemoteLeaderboard] = useState<
    LeaderboardEntry[] | null
  >(null);
  const [localRegisteredPeers, setLocalRegisteredPeers] = useState<
    LeaderboardEntry[]
  >([]);
  const [localIdentities, setLocalIdentities] = useState<LocalIdentityEntry[]>(
    []
  );
  const [isUsingDefaultDemoPassword, setIsUsingDefaultDemoPassword] =
    useState(false);
  const [isAdminAuthenticated, setIsAdminAuthenticated] = useState(false);
  const [adminAuthChecked, setAdminAuthChecked] = useState(false);
  const [goalRewardKey, setGoalRewardKeyState] = useState<string | null>(null);
  const [readNotificationIds, setReadNotificationIds] = useState<string[]>([]);
  const [remoteReferralCount, setRemoteReferralCount] = useState<number | null>(
    null
  );
  const [remoteProgressSummary, setRemoteProgressSummary] = useState<{
    claimedMilestoneKeys: string[];
    offerwallCompletionsCount: number;
    approvedSocialCount: number;
    approvedTotalCount: number;
  } | null>(null);
  const [localReferralCount, setLocalReferralCount] = useState<number>(0);
  const isLiveSupabase = isSupabaseConfigured();

  useEffect(() => {
    if (!isHydrated) return;
    const t = window.setTimeout(() => {
      if (!isAuthenticated) {
        setGoalRewardKeyState(null);
        setReadNotificationIds([]);
        setLocalReferralCount(0);
        return;
      }

      try {
        const savedGoal = window.localStorage.getItem(
          `${GOAL_REWARD_KEY_PREFIX}${state.user.id}`
        );
        if (savedGoal && REWARDS.some((r) => r.key === savedGoal)) {
          setGoalRewardKeyState(savedGoal);
        } else {
          setGoalRewardKeyState(null);
        }

        const rawRead = window.localStorage.getItem(
          `${READ_NOTIFS_KEY_PREFIX}${state.user.id}`
        );
        const parsedRead = rawRead ? safeJsonParse<string[]>(rawRead) : null;
        setReadNotificationIds(
          Array.isArray(parsedRead)
            ? parsedRead.filter((v): v is string => typeof v === "string")
            : []
        );
      } catch {
        setGoalRewardKeyState(null);
        setReadNotificationIds([]);
      }
    }, 0);
    return () => window.clearTimeout(t);
  }, [isAuthenticated, isHydrated, state.user.id]);

  useEffect(() => {
    if (!isHydrated || isLiveSupabase) return;
    const t = window.setTimeout(() => {
      if (!isAuthenticated) {
        setLocalReferralCount(0);
        return;
      }

      const accounts = readLocalAccounts();
      const myCode = state.user.referralCode.trim().toUpperCase();
      let count = 0;
      for (const acc of Object.values(accounts)) {
        if (
          acc?.user?.id &&
          acc.user.id !== state.user.id &&
          acc.user.referredByCode?.trim().toUpperCase() === myCode
        ) {
          count += 1;
        }
      }
      if (state.user.id === INITIAL_USER.id && state.user.referralEarnedPoints > 0) {
        count += 2;
      }
      setLocalReferralCount(count);
    }, 0);
    return () => window.clearTimeout(t);
  }, [
    isAuthenticated,
    isHydrated,
    isLiveSupabase,
    localRegisteredPeers,
    state.user.id,
    state.user.referralCode,
    state.user.referralEarnedPoints,
  ]);

  const invitedFriendsCount = isLiveSupabase
    ? (remoteReferralCount ?? 0)
    : localReferralCount;

  const canRequestPayout = useMemo(() => {
    if (state.user.completedSurveysCount >= 1) return true;
    if (
      remoteProgressSummary &&
      (remoteProgressSummary.offerwallCompletionsCount >= 1 ||
        remoteProgressSummary.approvedTotalCount >= 1)
    ) {
      return true;
    }
    if (
      state.submissions.some(
        (s) => s.userId === state.user.id && s.status === "approved"
      )
    ) {
      return true;
    }
    return state.ledger.some(
      (l) =>
        l.amount > 0 &&
        (l.type === "survey" || l.type === "task" || l.type === "offerwall")
    );
  }, [
    remoteProgressSummary,
    state.ledger,
    state.submissions,
    state.user.completedSurveysCount,
    state.user.id,
  ]);

  const setGoalRewardKey = useCallback(
    (rewardKey: string | null) => {
      if (!isAuthenticated) return;
      const validKey =
        rewardKey && REWARDS.some((r) => r.key === rewardKey)
          ? rewardKey
          : null;
      setGoalRewardKeyState(validKey);
      try {
        const storageKey = `${GOAL_REWARD_KEY_PREFIX}${state.user.id}`;
        if (validKey) {
          window.localStorage.setItem(storageKey, validKey);
        } else {
          window.localStorage.removeItem(storageKey);
        }
      } catch {
        // Ignore storage quota warnings
      }
    },
    [isAuthenticated, state.user.id]
  );

  const refreshLocalPeers = useCallback(
    (activeUserId: string) => {
      const accounts = readLocalAccounts();
      const list: LeaderboardEntry[] = [];
      for (const acc of Object.values(accounts)) {
        if (acc?.user?.id && acc.user.id !== activeUserId) {
          list.push({
            id: acc.user.id,
            displayName: acc.user.hideName
              ? maskHiddenName(acc.user.displayName)
              : acc.user.displayName,
            pointsBalance: acc.user.pointsBalance,
            surveysCount: acc.user.completedSurveysCount,
            hiddenRankScore: acc.user.hiddenRankScore,
          });
        }
      }
      setLocalRegisteredPeers(list);
      setLocalIdentities(buildLocalIdentityDirectory());

      const demoHasCustomPass =
        activeUserId === INITIAL_USER.id &&
        Object.values(accounts).some(
          (acc) => acc?.user?.id === INITIAL_USER.id && Boolean(acc.hashHex)
        );
      setIsUsingDefaultDemoPassword(
        !isLiveSupabase &&
          activeUserId === INITIAL_USER.id &&
          !demoHasCustomPass
      );
    },
    [isLiveSupabase]
  );

  const loadSupabaseData = useCallback(async () => {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;

    try {
      const [
        { data: authData },
        tasksRes,
        settingsRes,
        lbRes,
        proofsRes,
        statsRes,
      ] = await Promise.all([
        supabase.auth.getUser(),
        supabase.rpc("get_public_tasks"),
        supabase
          .from("site_settings")
          .select("value")
          .eq("key", "sponsor_banner")
          .maybeSingle(),
        supabase.rpc("get_leaderboard"),
        supabase.rpc("get_recent_payout_proofs"),
        supabase.rpc("get_public_platform_stats"),
      ]);

      const rawTasksArr = Array.isArray(tasksRes.data) ? tasksRes.data : [];
      const mappedTasks: TaskItem[] = rawTasksArr.map((row) => ({
        id: String(row.id),
        creatorUserId: row.creator_id ? String(row.creator_id) : undefined,
        title: String(row.title ?? ""),
        description: String(row.description ?? ""),
        category: row.category as TaskItem["category"],
        rewardPoints: Number(row.reward_points ?? 0),
        estimatedMinutes: Number(row.estimated_minutes ?? 2),
        quotaTotal: Number(row.quota_total ?? 100),
        quotaUsed: Number(row.quota_used ?? 0),
        externalUrl: sanitizeHttpUrl(
          typeof row.external_url === "string" ? row.external_url : undefined
        ),
        instructions: String(row.instructions ?? ""),
        requireScreenshot: Boolean(row.require_screenshot),
        verificationMode: row.verification_mode ?? undefined,
        targetHandle: row.target_handle ?? undefined,
        telegramChannel: row.telegram_channel ?? undefined,
        targetAgeGroup: row.target_age_group ?? "all",
        targetOccupation: row.target_occupation ?? "all",
        isFeatured: Boolean(row.is_featured),
        isActive: row.is_active !== false,
        closesAt: row.closes_at ? String(row.closes_at) : null,
        platform: (row.platform as TaskItem["platform"]) ?? "all",
        questions: Array.isArray(row.questions) ? row.questions : undefined,
        createdAt: String(row.created_at ?? ""),
      }));

      if (statsRes.data && typeof statsRes.data === "object") {
        const st = statsRes.data as {
          active_tasks?: number;
          total_users?: number;
          paid_redemptions_mnt?: number;
        };
        setPlatformStats({
          activeTasks: Number(st.active_tasks ?? 0),
          totalUsers: Number(st.total_users ?? 0),
          totalPaidOutMnt: Number(st.paid_redemptions_mnt ?? 0),
        });
      }

      const rawBanner = settingsRes.data?.value as
        | Partial<SponsorBannerConfig>
        | undefined;
      const isBannerExpired = Boolean(
        rawBanner?.expiresAt &&
          !Number.isNaN(Date.parse(String(rawBanner.expiresAt))) &&
          Date.parse(String(rawBanner.expiresAt)) <= Date.now()
      );
      const mappedBanner: SponsorBannerConfig = rawBanner
        ? {
            enabled: Boolean(rawBanner.enabled) && !isBannerExpired,
            badge: String(rawBanner.badge ?? "Спонсор"),
            title: String(rawBanner.title ?? ""),
            ctaLabel: String(rawBanner.ctaLabel ?? "Үзэх"),
            targetUrl:
              sanitizeSafeHref(String(rawBanner.targetUrl ?? "/advertise")) ??
              "/advertise",
            expiresAt:
              typeof rawBanner.expiresAt === "string"
                ? rawBanner.expiresAt
                : undefined,
            orderId:
              typeof rawBanner.orderId === "string"
                ? rawBanner.orderId
                : undefined,
          }
        : INITIAL_SPONSOR_BANNER;

      if (Array.isArray(lbRes.data)) {
        setRemoteLeaderboard(
          lbRes.data.map((r) => {
            const rawName = String(r.display_name ?? "Хэрэглэгч");
            return {
              id: String(r.id),
              displayName: /Нууц гишүүн/i.test(rawName)
                ? maskHiddenName(rawName)
                : rawName,
              pointsBalance: Number(r.points_balance ?? 0),
              pointsHidden: r.points_balance === null || r.points_balance === undefined,
              surveysCount: Number(r.surveys_count ?? 0),
              hiddenRankScore: Number(r.hidden_rank_score ?? 0),
              isCurrentUser: Boolean(r.is_me),
              rankPosition:
                r.rank_position !== undefined && r.rank_position !== null
                  ? Number(r.rank_position)
                  : undefined,
            };
          })
        );
      }

      const mappedProofs: PayoutProof[] = Array.isArray(proofsRes.data)
        ? proofsRes.data.map((p) => ({
            id: String(p.id),
            maskedUser: String(p.masked_user ?? "Г***"),
            rewardTitle: String(p.reward_title ?? ""),
            pointsCost: Number(p.points_cost ?? 0),
            dateLabel: String(p.created_at ?? "")
              .slice(0, 16)
              .replace("T", " "),
          }))
        : [];

      const authUser = authData.user;
      if (!authUser) {
        setIsAuthenticated(false);
        setNeedsOnboarding(false);
        setRemoteReferralCount(0);
        setRemoteProgressSummary(null);
        setState((prev) => ({
          ...prev,
          user: GUEST_USER,
          tasks: mappedTasks,
          submissions: [],
          ledger: [],
          redemptions: [],
          advertiserOrders: [],
          creatorRequests: [],
          supportTickets: [],
          proofs: mappedProofs,
          sponsorBanner: mappedBanner,
        }));
        return;
      }

      setIsAuthenticated(true);
      const [
        profileRes,
        subsRes,
        ledgerRes,
        redsRes,
        myOrdersRes,
        myReqRes,
        refCountRes,
        myTicketsRes,
        myTasksRes,
        progressRes,
      ] = await Promise.all([
        supabase.from("profiles").select("*").eq("id", authUser.id).single(),
        supabase.rpc("get_my_submissions"),
        supabase
          .from("point_ledger")
          .select("*")
          .eq("user_id", authUser.id)
          .order("created_at", { ascending: false })
          .limit(50),
        supabase
          .from("redemptions")
          .select("*")
          .eq("user_id", authUser.id)
          .order("created_at", { ascending: false }),
        supabase
          .from("advertiser_orders")
          .select("*")
          .eq("creator_id", authUser.id)
          .order("created_at", { ascending: false }),
        supabase
          .from("creator_access_requests")
          .select("*")
          .eq("user_id", authUser.id)
          .maybeSingle(),
        supabase.rpc("get_my_referral_count"),
        supabase
          .from("support_tickets")
          .select("*")
          .eq("user_id", authUser.id)
          .order("updated_at", { ascending: false }),
        supabase.rpc("get_my_tasks"),
        supabase.rpc("get_my_progress_summary"),
      ]);

      if (progressRes.data && typeof progressRes.data === "object") {
        const ps = progressRes.data as {
          claimed_milestone_keys?: unknown;
          offerwall_completions_count?: unknown;
          approved_social_count?: unknown;
          approved_total_count?: unknown;
        };
        setRemoteProgressSummary({
          claimedMilestoneKeys: Array.isArray(ps.claimed_milestone_keys)
            ? ps.claimed_milestone_keys.map(String).filter(Boolean)
            : [],
          offerwallCompletionsCount: Number(ps.offerwall_completions_count ?? 0),
          approvedSocialCount: Number(ps.approved_social_count ?? 0),
          approvedTotalCount: Number(ps.approved_total_count ?? 0),
        });
      }

      // Merge creator's own inactive/closed/expired tasks so they never vanish from /advertise/manage
      const mergedTasksMap = new Map<string, TaskItem>();
      for (const t of mappedTasks) mergedTasksMap.set(t.id, t);
      if (Array.isArray(myTasksRes.data)) {
        for (const row of myTasksRes.data as Array<Record<string, unknown>>) {
          const id = String(row.id);
          mergedTasksMap.set(id, {
            id,
            creatorUserId: row.creator_id ? String(row.creator_id) : authUser.id,
            title: String(row.title ?? ""),
            description: String(row.description ?? ""),
            category: row.category as TaskItem["category"],
            rewardPoints: Number(row.reward_points ?? 0),
            estimatedMinutes: Number(row.estimated_minutes ?? 2),
            quotaTotal: Number(row.quota_total ?? 100),
            quotaUsed: Number(row.quota_used ?? 0),
            approvedCount:
              typeof row.approved_count === "number"
                ? row.approved_count
                : undefined,
            pendingCount:
              typeof row.pending_count === "number"
                ? row.pending_count
                : undefined,
            rejectedCount:
              typeof row.rejected_count === "number"
                ? row.rejected_count
                : undefined,
            externalUrl: sanitizeHttpUrl(
              typeof row.external_url === "string" ? row.external_url : undefined
            ),
            instructions: String(row.instructions ?? ""),
            requireScreenshot: Boolean(row.require_screenshot),
            verificationMode:
              (row.verification_mode as TaskItem["verificationMode"]) ?? undefined,
            targetHandle:
              typeof row.target_handle === "string" ? row.target_handle : undefined,
            telegramChannel:
              typeof row.telegram_channel === "string"
                ? row.telegram_channel
                : undefined,
            targetAgeGroup:
              (row.target_age_group as TaskItem["targetAgeGroup"]) ?? "all",
            targetOccupation:
              (row.target_occupation as TaskItem["targetOccupation"]) ?? "all",
            isFeatured: Boolean(row.is_featured),
            isActive: row.is_active !== false,
            closesAt: row.closes_at ? String(row.closes_at) : null,
            platform: (row.platform as TaskItem["platform"]) ?? "all",
            questions: Array.isArray(row.questions)
              ? (row.questions as TaskItem["questions"])
              : undefined,
            createdAt: String(row.created_at ?? ""),
          });
        }
      }
      const combinedTasks = Array.from(mergedTasksMap.values());

      setRemoteReferralCount(
        typeof refCountRes.data === "number" ? refCountRes.data : 0
      );

      const p = profileRes.data;
      const hasProfPhone = Boolean(String(p?.phone ?? "").trim());
      const hasProfDemographics = Boolean(
        p?.age_group && p?.occupation && p?.location
      );
      const onboardingDone =
        typeof p?.onboarding_completed === "boolean"
          ? Boolean(p.onboarding_completed || (hasProfPhone && hasProfDemographics))
          : Boolean(hasProfPhone && hasProfDemographics);
      setNeedsOnboarding(!onboardingDone);
      let referredByCode: string | null = null;
      if (p?.referred_by) {
        referredByCode = "ХОЛБОГДСОН";
      }

      const liveUser: UserProfile = {
        id: authUser.id,
        username: String(
          p?.username ?? authUser.email?.split("@")[0] ?? "user"
        ).slice(0, 24),
        displayName: String(
          p?.display_name ??
            (authUser.user_metadata?.full_name as string | undefined) ??
            authUser.email?.split("@")[0] ??
            "Хэрэглэгч"
        ).slice(0, 48),
        email: String(p?.email ?? authUser.email ?? ""),
        phone:
          typeof p?.phone === "string"
            ? p.phone
            : typeof authUser.user_metadata?.phone === "string"
              ? authUser.user_metadata.phone
              : undefined,
        role: "user",
        pointsBalance: Number(p?.points_balance ?? 0),
        trustScore: Number(p?.trust_score ?? 100),
        hiddenRankScore: Math.max(0, Number(p?.hidden_rank_score ?? 0)),
        referralCode: String(p?.referral_code ?? ""),
        referredByCode,
        referralEarnedPoints: Number(p?.referral_earned_points ?? 0),
        lastCheckinDate: p?.last_checkin_date
          ? String(p.last_checkin_date).slice(0, 10)
          : null,
        checkinStreak: Number(p?.checkin_streak ?? 0),
        completedSurveysCount: Number(p?.completed_surveys_count ?? 0),
        hideName: Boolean(p?.hide_name ?? false),
        hidePoints: Boolean(p?.hide_points ?? false),
        ageGroup: (p?.age_group as AgeGroup) ?? "18-24",
        occupation: (p?.occupation as OccupationType) ?? "student_uni",
        location: (p?.location as LocationType) ?? "ulaanbaatar",
        canCreateCampaigns: Boolean(p?.can_create_campaigns ?? false),
        savedBankAccount: sanitizeSavedBankAccount(
          authUser.user_metadata?.saved_bank_account
        ),
      };

      const rawSubsArr = Array.isArray(subsRes.data)
        ? (subsRes.data as Array<Record<string, unknown>>)
        : [];
      const mappedSubs: TaskSubmission[] = rawSubsArr.map((s) => ({
        id: String(s.id),
        taskId: String(s.task_id),
        taskTitle: String(s.task_title ?? "Даалгавар"),
        userId: String(s.user_id),
        userName: liveUser.hideName
          ? maskHiddenName(liveUser.displayName)
          : liveUser.displayName,
        rewardPoints: Number(s.task_reward_points ?? 0),
        proofText: String(s.proof_text ?? ""),
        proofImageDataUrl: sanitizeImageDataUrl(
          typeof s.proof_image_url === "string" ? s.proof_image_url : undefined
        ),
        proofImageHash:
          typeof s.proof_image_hash === "string"
            ? s.proof_image_hash
            : undefined,
        aiVerified: Boolean(s.ai_verified),
        aiVerificationNote:
          typeof s.ai_note === "string" ? s.ai_note : undefined,
        deviceHash:
          typeof s.device_hash === "string" ? s.device_hash : undefined,
        durationSec:
          typeof s.duration_sec === "number" ? s.duration_sec : undefined,
        qualityScore:
          typeof s.quality_score === "number" ? s.quality_score : undefined,
        fraudFlags: Array.isArray(s.fraud_flags)
          ? (s.fraud_flags as string[])
          : undefined,
        status: s.status as TaskSubmission["status"],
        createdAt: String(s.created_at ?? ""),
      }));

      const mappedLedger: LedgerEntry[] = (ledgerRes.data ?? []).map((l) => ({
        id: String(l.id),
        amount: Number(l.amount ?? 0),
        type: l.entry_type as LedgerEntry["type"],
        milestoneKey:
          l.source === "milestone" && typeof l.reference_id === "string"
            ? l.reference_id.split(":")[1]
            : undefined,
        description: String(l.description ?? ""),
        createdAt: String(l.created_at ?? ""),
      }));

      const mappedReds: RedemptionRequest[] = (redsRes.data ?? []).map((r) => ({
        id: String(r.id),
        userId: String(r.user_id),
        userName: liveUser.hideName
          ? maskHiddenName(liveUser.displayName)
          : liveUser.displayName,
        rewardKey: String(r.reward_key ?? ""),
        rewardTitle: String(r.reward_title ?? ""),
        pointsCost: Number(r.points_cost ?? 0),
        destination: String(r.destination ?? ""),
        status: r.status as RedemptionRequest["status"],
        deliveryNote: r.delivery_note ?? undefined,
        createdAt: String(r.created_at ?? ""),
      }));

      const mappedMyOrders: AdvertiserOrder[] = (myOrdersRes.data ?? []).map(
        (o) => {
          const payload = (o.campaign_payload ?? {}) as Record<
            string,
            unknown
          >;
          return {
            id: String(o.id),
            creatorUserId: o.creator_id ? String(o.creator_id) : undefined,
            packageType: o.package_type as AdvertiserOrder["packageType"],
            orgName: String(o.org_name ?? ""),
            contact: String(o.contact ?? ""),
            participantsCount: Number(o.participants_count ?? 0),
            questionsCount: Number(o.questions_count ?? 0),
            estimatedPriceMnt: Number(o.estimated_price_mnt ?? 0),
            pointsCost: Number(o.points_cost ?? 0),
            paymentMethod:
              (o.payment_method as AdvertiserOrder["paymentMethod"]) ??
              "inquiry",
            paymentRef: o.payment_ref ? String(o.payment_ref) : undefined,
            qpayReceipt: mapQPayReceiptFromRow(o.qpay_receipt, o.qpay_payment_id),
            publishedTaskId: o.published_task_id
              ? String(o.published_task_id)
              : undefined,
            campaignTitle:
              typeof payload.title === "string" ? payload.title : undefined,
            campaignDescription:
              typeof payload.description === "string"
                ? payload.description
                : undefined,
            refundedMnt:
              typeof o.refunded_mnt === "number" ? o.refunded_mnt : undefined,
            refundStatus:
              typeof o.refund_status === "string"
                ? (o.refund_status as AdvertiserOrder["refundStatus"])
                : undefined,
            refundMode: normalizeRefundMode(o.refund_mode),
            refundNote:
              typeof o.refund_note === "string" ? o.refund_note : undefined,
            originalPayerBank:
              typeof o.original_payer_bank === "string"
                ? o.original_payer_bank
                : undefined,
            ebarimtStatus: mapEbarimtStatusFromRow(
              o.ebarimt_status,
              o.qpay_ebarimt_id
            ),
            qpayEbarimtId:
              typeof o.qpay_ebarimt_id === "string" &&
              o.qpay_ebarimt_id !== "ISSUING"
                ? o.qpay_ebarimt_id
                : undefined,
            ebarimtDdtd:
              typeof o.ebarimt_ddtd === "string" ? o.ebarimt_ddtd : undefined,
            ebarimtData: mapEbarimtDataFromRow(
              o.qpay_ebarimt_data,
              o.qpay_ebarimt_id,
              o.ebarimt_ddtd
            ),
            ebarimtIssuedAt:
              typeof o.ebarimt_issued_at === "string"
                ? o.ebarimt_issued_at
                : undefined,
            ebarimtCancelledAt:
              typeof o.ebarimt_cancelled_at === "string"
                ? o.ebarimt_cancelled_at
                : undefined,
            ebarimtNote:
              typeof o.ebarimt_note === "string" ? o.ebarimt_note : undefined,
            notes: String(o.notes ?? ""),
            status: o.status as AdvertiserOrder["status"],
            createdAt: String(o.created_at ?? ""),
          };
        }
      );

      const myReqRow = myReqRes.data;
      const mappedMyReq: CreatorAccessRequest | null = myReqRow
        ? {
            id: String(myReqRow.id),
            userId: String(myReqRow.user_id),
            username: liveUser.username,
            displayName: liveUser.displayName,
            orgName: String(myReqRow.org_name ?? ""),
            contact: String(myReqRow.contact ?? ""),
            purpose: String(myReqRow.purpose ?? ""),
            status: myReqRow.status as CreatorAccessRequest["status"],
            reviewNote: myReqRow.review_note
              ? String(myReqRow.review_note)
              : undefined,
            createdAt: String(myReqRow.created_at ?? ""),
          }
        : null;

      const mappedMyTickets: SupportTicket[] = (myTicketsRes.data ?? []).map(
        (tk) => ({
          id: String(tk.id),
          userId: String(tk.user_id),
          userName: liveUser.hideName
            ? maskHiddenName(liveUser.displayName)
            : liveUser.displayName,
          category: tk.category as SupportTicket["category"],
          subject: String(tk.subject ?? ""),
          message: String(tk.message ?? ""),
          status: tk.status as SupportTicket["status"],
          adminReply:
            typeof tk.admin_reply === "string" ? tk.admin_reply : undefined,
          isFakeClaim: Boolean(tk.is_fake_claim),
          waitUntil:
            typeof tk.wait_until === "string" ? tk.wait_until : undefined,
          proofImageDataUrl:
            typeof tk.image_url === "string"
              ? sanitizeSupportImageUrl(tk.image_url)
              : undefined,
          updatedAt: String(tk.updated_at ?? tk.created_at ?? ""),
          createdAt: String(tk.created_at ?? ""),
        })
      );

      setState((prev) => ({
        ...prev,
        user: liveUser,
        tasks: combinedTasks,
        submissions: mappedSubs,
        ledger: mappedLedger,
        redemptions: mappedReds,
        proofs: mappedProofs,
        sponsorBanner: mappedBanner,
        supportTickets: mappedMyTickets,
        advertiserOrders: mappedMyOrders,
        creatorRequests: mappedMyReq
          ? [
              mappedMyReq,
              ...prev.creatorRequests.filter((r) => r.userId !== liveUser.id),
            ]
          : prev.creatorRequests.filter((r) => r.userId !== liveUser.id),
      }));
    } catch {
      // Ignore transient network failures
    }
  }, []);

  const loadLiveAdminData = useCallback(async () => {
    if (!isLiveSupabase || !isAdminAuthenticated) return;
    try {
      const resp = await fetch("/api/admin/data", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!resp.ok) return;
      const data = (await resp.json()) as {
        live?: boolean;
        submissions?: Array<Record<string, unknown>>;
        redemptions?: Array<Record<string, unknown>>;
        promoCodes?: Array<Record<string, unknown>>;
        advertiserOrders?: Array<Record<string, unknown>>;
        allTasks?: Array<Record<string, unknown>>;
        bannedUserIds?: string[];
        creatorRequests?: Array<Record<string, unknown>>;
        supportTickets?: Array<Record<string, unknown>>;
      };
      if (!data.live) return;

      const mappedAllTasks: TaskItem[] | undefined = Array.isArray(
        data.allTasks
      )
        ? data.allTasks.map((row) => ({
            id: String(row.id),
            creatorUserId: row.creator_id ? String(row.creator_id) : undefined,
            title: String(row.title ?? ""),
            description: String(row.description ?? ""),
            category: row.category as TaskItem["category"],
            rewardPoints: Number(row.reward_points ?? 0),
            estimatedMinutes: Number(row.estimated_minutes ?? 2),
            quotaTotal: Number(row.quota_total ?? 100),
            quotaUsed: Number(row.quota_used ?? 0),
            pendingCount:
              typeof row.pending_count === "number"
                ? row.pending_count
                : undefined,
            externalUrl: sanitizeHttpUrl(
              typeof row.external_url === "string"
                ? row.external_url
                : undefined
            ),
            instructions: String(row.instructions ?? ""),
            requireScreenshot: Boolean(row.require_screenshot),
            verificationMode:
              (row.verification_mode as TaskItem["verificationMode"]) ??
              undefined,
            targetHandle:
              typeof row.target_handle === "string"
                ? row.target_handle
                : undefined,
            telegramChannel:
              typeof row.telegram_channel === "string"
                ? row.telegram_channel
                : undefined,
            targetAgeGroup:
              (row.target_age_group as TaskItem["targetAgeGroup"]) ?? "all",
            targetOccupation:
              (row.target_occupation as TaskItem["targetOccupation"]) ?? "all",
            isFeatured: Boolean(row.is_featured),
            isActive: row.is_active !== false,
            closesAt: row.closes_at ? String(row.closes_at) : null,
            platform: (row.platform as TaskItem["platform"]) ?? "all",
            questions: Array.isArray(row.questions)
              ? (row.questions as TaskItem["questions"])
              : undefined,
            createdAt: String(row.created_at ?? ""),
          }))
        : undefined;

      setState((prev) => ({
        ...prev,
        tasks: mappedAllTasks ?? prev.tasks,
        bannedUserIds: Array.isArray(data.bannedUserIds)
          ? data.bannedUserIds
          : prev.bannedUserIds,
        submissions: (data.submissions ?? []).map((s) => {
          const tMeta = s.tasks as { title?: string; reward_points?: number } | null;
          const pMeta = s.profiles as { display_name?: string; hide_name?: boolean } | null;
          return {
            id: String(s.id),
            taskId: String(s.task_id),
            taskTitle: String(tMeta?.title ?? "Даалгавар"),
            userId: String(s.user_id),
            userName: pMeta?.hide_name
              ? maskHiddenName(pMeta?.display_name)
              : String(pMeta?.display_name ?? "Хэрэглэгч"),
            rewardPoints: Number(tMeta?.reward_points ?? 0),
            proofText: String(s.proof_text ?? ""),
            proofImageDataUrl: sanitizeImageDataUrl(
              typeof s.proof_image_url === "string"
                ? s.proof_image_url
                : undefined
            ),
            proofImageHash:
              typeof s.proof_image_hash === "string"
                ? s.proof_image_hash
                : undefined,
            aiVerified: Boolean(s.ai_verified),
            aiVerificationNote:
              typeof s.ai_note === "string" ? s.ai_note : undefined,
            deviceHash:
              typeof s.device_hash === "string" ? s.device_hash : undefined,
            durationSec:
              typeof s.duration_sec === "number" ? s.duration_sec : undefined,
            qualityScore:
              typeof s.quality_score === "number" ? s.quality_score : undefined,
            fraudFlags: Array.isArray(s.fraud_flags)
              ? (s.fraud_flags as string[])
              : undefined,
            answers:
              s.answers && typeof s.answers === "object"
                ? (s.answers as Record<string, string>)
                : undefined,
            status: s.status as TaskSubmission["status"],
            createdAt: String(s.created_at ?? ""),
          };
        }),
        redemptions: (data.redemptions ?? []).map((r) => {
          const pMeta = r.profiles as { display_name?: string; hide_name?: boolean } | null;
          return {
            id: String(r.id),
            userId: String(r.user_id),
            userName: pMeta?.hide_name
              ? maskHiddenName(pMeta?.display_name)
              : String(pMeta?.display_name ?? "Хэрэглэгч"),
            rewardKey: String(r.reward_key ?? ""),
            rewardTitle: String(r.reward_title ?? ""),
            pointsCost: Number(r.points_cost ?? 0),
            destination: String(r.destination ?? ""),
            status: r.status as RedemptionRequest["status"],
            deliveryNote:
              typeof r.delivery_note === "string" ? r.delivery_note : undefined,
            createdAt: String(r.created_at ?? ""),
          };
        }),
        promoCodes: (data.promoCodes ?? []).map((p) => ({
          id: String(p.id),
          code: String(p.code ?? ""),
          points: Number(p.points ?? 0),
          maxUses: Number(p.max_uses ?? 0),
          usedCount: Number(p.used_count ?? 0),
          redeemedByUserIds: [],
          isActive: Boolean(p.is_active),
        })),
        advertiserOrders: (data.advertiserOrders ?? []).map((o) => {
          const payload = (o.campaign_payload ?? {}) as Record<
            string,
            unknown
          >;
          return {
            id: String(o.id),
            creatorUserId: o.creator_id ? String(o.creator_id) : undefined,
            packageType: o.package_type as AdvertiserOrder["packageType"],
            orgName: String(o.org_name ?? ""),
            contact: String(o.contact ?? ""),
            participantsCount: Number(o.participants_count ?? 0),
            questionsCount: Number(o.questions_count ?? 0),
            estimatedPriceMnt: Number(o.estimated_price_mnt ?? 0),
            pointsCost:
              typeof o.points_cost === "number" ? o.points_cost : undefined,
            paymentMethod:
              (o.payment_method as AdvertiserOrder["paymentMethod"]) ??
              undefined,
            paymentRef:
              typeof o.payment_ref === "string" ? o.payment_ref : undefined,
            qpayReceipt: mapQPayReceiptFromRow(o.qpay_receipt, o.qpay_payment_id),
            publishedTaskId:
              typeof o.published_task_id === "string"
                ? o.published_task_id
                : undefined,
            campaignTitle:
              typeof payload.title === "string" ? payload.title : undefined,
            campaignDescription:
              typeof payload.description === "string"
                ? payload.description
                : undefined,
            refundedMnt:
              typeof o.refunded_mnt === "number" ? o.refunded_mnt : undefined,
            refundStatus:
              typeof o.refund_status === "string"
                ? (o.refund_status as AdvertiserOrder["refundStatus"])
                : undefined,
            refundMode: normalizeRefundMode(o.refund_mode),
            refundNote:
              typeof o.refund_note === "string" ? o.refund_note : undefined,
            originalPayerBank:
              typeof o.original_payer_bank === "string"
                ? o.original_payer_bank
                : undefined,
            ebarimtStatus: mapEbarimtStatusFromRow(
              o.ebarimt_status,
              o.qpay_ebarimt_id
            ),
            qpayEbarimtId:
              typeof o.qpay_ebarimt_id === "string" &&
              o.qpay_ebarimt_id !== "ISSUING"
                ? o.qpay_ebarimt_id
                : undefined,
            ebarimtDdtd:
              typeof o.ebarimt_ddtd === "string" ? o.ebarimt_ddtd : undefined,
            ebarimtData: mapEbarimtDataFromRow(
              o.qpay_ebarimt_data,
              o.qpay_ebarimt_id,
              o.ebarimt_ddtd
            ),
            ebarimtIssuedAt:
              typeof o.ebarimt_issued_at === "string"
                ? o.ebarimt_issued_at
                : undefined,
            ebarimtCancelledAt:
              typeof o.ebarimt_cancelled_at === "string"
                ? o.ebarimt_cancelled_at
                : undefined,
            ebarimtNote:
              typeof o.ebarimt_note === "string" ? o.ebarimt_note : undefined,
            notes: String(o.notes ?? ""),
            status: o.status as AdvertiserOrder["status"],
            createdAt: String(o.created_at ?? ""),
          };
        }),
        creatorRequests: Array.isArray(data.creatorRequests)
          ? data.creatorRequests.map((cr) => {
              const pMeta = cr.profiles as {
                username?: string;
                display_name?: string;
              } | null;
              return {
                id: String(cr.id),
                userId: String(cr.user_id),
                username: String(pMeta?.username ?? "user"),
                displayName: String(pMeta?.display_name ?? "Хэрэглэгч"),
                orgName: String(cr.org_name ?? ""),
                contact: String(cr.contact ?? ""),
                purpose: String(cr.purpose ?? ""),
                status: cr.status as CreatorAccessRequest["status"],
                reviewNote:
                  typeof cr.review_note === "string"
                    ? cr.review_note
                    : undefined,
                createdAt: String(cr.created_at ?? ""),
              };
            })
          : prev.creatorRequests,
        supportTickets: Array.isArray(data.supportTickets)
          ? data.supportTickets.map((tk) => {
              const pMeta = tk.profiles as {
                display_name?: string;
                hide_name?: boolean;
              } | null;
              return {
                id: String(tk.id),
                userId: String(tk.user_id),
                userName: pMeta?.hide_name
                  ? maskHiddenName(pMeta?.display_name)
                  : String(pMeta?.display_name ?? "Хэрэглэгч"),
                category: tk.category as SupportTicket["category"],
                subject: String(tk.subject ?? ""),
                message: String(tk.message ?? ""),
                status: tk.status as SupportTicket["status"],
                adminReply:
                  typeof tk.admin_reply === "string"
                    ? tk.admin_reply
                    : undefined,
                isFakeClaim: Boolean(tk.is_fake_claim),
                waitUntil:
                  typeof tk.wait_until === "string" ? tk.wait_until : undefined,
                proofImageDataUrl:
                  typeof tk.image_url === "string"
                    ? sanitizeSupportImageUrl(tk.image_url)
                    : undefined,
                updatedAt: String(tk.updated_at ?? tk.created_at ?? ""),
                createdAt: String(tk.created_at ?? ""),
              };
            })
          : prev.supportTickets,
      }));
    } catch {
      // Ignore transient errors
    }
  }, [isAdminAuthenticated, isLiveSupabase]);

  // Hydrate initial state (Local Preview OR Live Supabase) + capture ?ref=CODE
  useEffect(() => {
    const refRaw = new URLSearchParams(window.location.search)
      .get("ref")
      ?.trim()
      .toUpperCase();
    const refParam = refRaw && SAFE_CODE_RE.test(refRaw) ? refRaw : undefined;
    if (refParam) {
      try {
        window.localStorage.setItem(PENDING_REF_KEY, refParam);
      } catch {
        // Ignore storage warnings
      }
    }

    if (isLiveSupabase) {
      let active = true;
      const initTimer = window.setTimeout(() => {
        if (!active) return;
        setAuthLoading(true);
        loadSupabaseData().finally(() => {
          if (!active) return;
          setAuthLoading(false);
          setIsHydrated(true);
        });
      }, 0);

      const supabase = createSupabaseBrowserClient();
      if (!supabase) {
        return () => {
          active = false;
          window.clearTimeout(initTimer);
        };
      }
      const {
        data: { subscription },
      } = supabase.auth.onAuthStateChange((event) => {
        if (event === "INITIAL_SESSION") return;
        void loadSupabaseData();
      });
      return () => {
        active = false;
        window.clearTimeout(initTimer);
        subscription.unsubscribe();
      };
    }

    // Local Preview Mode hydration
    const localTimer = window.setTimeout(() => {
      try {
        const authMode = window.localStorage.getItem(AUTH_MODE_KEY) ?? "logged_out";
        const rawShared = window.localStorage.getItem(STORAGE_KEY);
        const parsedShared = rawShared
          ? safeJsonParse<Partial<AppState>>(rawShared)
          : null;

        const sharedTasks = (parsedShared?.tasks ?? INITIAL_TASKS).map((t) => ({
          ...t,
          externalUrl: sanitizeHttpUrl(t.externalUrl),
        }));
        const sharedBannerRaw =
          parsedShared?.sponsorBanner ?? INITIAL_SPONSOR_BANNER;
        const sharedBanner: SponsorBannerConfig = {
          ...sharedBannerRaw,
          targetUrl: sanitizeSafeHref(sharedBannerRaw.targetUrl) ?? "/advertise",
        };

        if (authMode === "logged_out") {
          setIsAuthenticated(false);
          setState({
            user: GUEST_USER,
            tasks: sharedTasks,
            submissions: [],
            ledger: [],
            redemptions: [],
            proofs: parsedShared?.proofs ?? INITIAL_PROOFS,
            promoCodes: parsedShared?.promoCodes ?? INITIAL_PROMO_CODES,
            advertiserOrders:
              parsedShared?.advertiserOrders ?? INITIAL_ADVERTISER_ORDERS,
            creatorRequests:
              parsedShared?.creatorRequests ?? INITIAL_CREATOR_REQUESTS,
            supportTickets:
              parsedShared?.supportTickets ?? INITIAL_SUPPORT_TICKETS,
            sponsorBanner: sharedBanner,
            bannedUserIds: parsedShared?.bannedUserIds ?? [],
          });
          refreshLocalPeers("guest");
        } else if (authMode.startsWith("account:")) {
          const emailKey = authMode.slice("account:".length);
          const accounts = readLocalAccounts();
          const found = accounts[emailKey];
          if (found) {
            const baseUser = sanitizeStoredUser(found.user);
            const baseLedger = found.ledger ?? [];
            const devGrant = applyDevTestPointsGrant(baseUser, baseLedger);
            const activeUser = devGrant.user;
            const activeLedger = devGrant.ledger;
            if (devGrant.granted) {
              accounts[emailKey] = {
                ...found,
                user: activeUser,
                ledger: activeLedger,
              };
              writeLocalAccounts(accounts);
            }
            setIsAuthenticated(true);
            setState({
              user: activeUser,
              tasks: sharedTasks,
              submissions: (found.submissions ?? []).map((s) => ({
                ...s,
                proofImageDataUrl: sanitizeImageDataUrl(s.proofImageDataUrl),
              })),
              ledger: activeLedger,
              redemptions: found.redemptions ?? [],
              proofs: parsedShared?.proofs ?? INITIAL_PROOFS,
              promoCodes: parsedShared?.promoCodes ?? INITIAL_PROMO_CODES,
              advertiserOrders:
                parsedShared?.advertiserOrders ?? INITIAL_ADVERTISER_ORDERS,
              creatorRequests:
                parsedShared?.creatorRequests ?? INITIAL_CREATOR_REQUESTS,
              supportTickets:
                parsedShared?.supportTickets ?? INITIAL_SUPPORT_TICKETS,
              sponsorBanner: sharedBanner,
              bannedUserIds: parsedShared?.bannedUserIds ?? [],
            });
            refreshLocalPeers(activeUser.id);
          } else {
            setIsAuthenticated(false);
            setState((prev) => ({
              ...prev,
              user: GUEST_USER,
              tasks: sharedTasks,
              creatorRequests:
                parsedShared?.creatorRequests ?? INITIAL_CREATOR_REQUESTS,
              supportTickets:
                parsedShared?.supportTickets ?? INITIAL_SUPPORT_TICKETS,
              sponsorBanner: sharedBanner,
              bannedUserIds: parsedShared?.bannedUserIds ?? [],
            }));
            refreshLocalPeers("guest");
          }
        } else {
          const baseUser = sanitizeStoredUser(parsedShared?.user);
          const baseLedger = parsedShared?.ledger ?? INITIAL_LEDGER;
          const devGrant = applyDevTestPointsGrant(baseUser, baseLedger);
          const hydratedUser = devGrant.user;
          const hydratedLedger = devGrant.ledger;
          const hydratedState: AppState = {
            user: hydratedUser,
            tasks: sharedTasks,
            submissions: (parsedShared?.submissions ?? INITIAL_SUBMISSIONS).map(
              (s) => ({
                ...s,
                proofImageDataUrl: sanitizeImageDataUrl(s.proofImageDataUrl),
              })
            ),
            ledger: hydratedLedger,
            redemptions: parsedShared?.redemptions ?? INITIAL_REDEMPTIONS,
            proofs: parsedShared?.proofs ?? INITIAL_PROOFS,
            promoCodes: parsedShared?.promoCodes ?? INITIAL_PROMO_CODES,
            advertiserOrders:
              parsedShared?.advertiserOrders ?? INITIAL_ADVERTISER_ORDERS,
            creatorRequests:
              parsedShared?.creatorRequests ?? INITIAL_CREATOR_REQUESTS,
            supportTickets:
              parsedShared?.supportTickets ?? INITIAL_SUPPORT_TICKETS,
            sponsorBanner: sharedBanner,
            bannedUserIds: parsedShared?.bannedUserIds ?? [],
          };
          if (devGrant.granted) {
            window.localStorage.setItem(
              STORAGE_KEY,
              JSON.stringify(hydratedState)
            );
          }
          setIsAuthenticated(true);
          setState(hydratedState);
          refreshLocalPeers(hydratedUser.id);
        }
      } catch {
        // Fallback to default demo state
      }
      setIsHydrated(true);
    }, 0);
    return () => window.clearTimeout(localTimer);
  }, [isLiveSupabase, loadSupabaseData, refreshLocalPeers]);

  // Check server-signed HttpOnly admin session cookie ONLY on /admin (zero leak on public pages)
  const refreshAdminSession = useCallback(async (): Promise<boolean> => {
    try {
      const res = await fetch("/api/admin/session", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });
      const data = (await (res.ok
        ? res.json()
        : Promise.resolve({ isAdmin: false }))) as { isAdmin?: boolean };
      const ok = Boolean(data.isAdmin);
      setIsAdminAuthenticated(ok);
      setAdminAuthChecked(true);
      if (ok && isLiveSupabase) {
        void loadLiveAdminData();
      }
      return ok;
    } catch {
      setIsAdminAuthenticated(false);
      setAdminAuthChecked(true);
      return false;
    }
  }, [isLiveSupabase, loadLiveAdminData]);

  useEffect(() => {
    const isAdminRoute = Boolean(pathname?.startsWith("/admin"));
    let active = true;
    if (isAdminRoute) {
      fetch("/api/admin/session", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      })
        .then((res) => (res.ok ? res.json() : { isAdmin: false }))
        .then((data: { isAdmin?: boolean }) => {
          if (!active) return;
          const ok = Boolean(data.isAdmin);
          setIsAdminAuthenticated(ok);
          if (ok && isLiveSupabase) {
            void loadLiveAdminData();
          }
        })
        .catch(() => {
          if (active) setIsAdminAuthenticated(false);
        })
        .finally(() => {
          if (active) setAdminAuthChecked(true);
        });
    } else {
      const t = window.setTimeout(() => {
        if (active) setAdminAuthChecked(true);
      }, 0);
      return () => {
        active = false;
        window.clearTimeout(t);
      };
    }
    return () => {
      active = false;
    };
  }, [pathname, isLiveSupabase, loadLiveAdminData]);

  useEffect(() => {
    const onAdminSessionChanged = () => {
      void refreshAdminSession();
    };
    window.addEventListener("cx-admin-session-changed", onAdminSessionChanged);
    return () => {
      window.removeEventListener(
        "cx-admin-session-changed",
        onAdminSessionChanged
      );
    };
  }, [refreshAdminSession]);

  // Load full live admin tables when authenticated as owner
  useEffect(() => {
    if (!isLiveSupabase || !isAdminAuthenticated) return;
    const t = window.setTimeout(() => {
      void loadLiveAdminData();
    }, 0);
    return () => window.clearTimeout(t);
  }, [isAdminAuthenticated, isLiveSupabase, loadLiveAdminData]);

  const updateState = useCallback((updater: (prev: AppState) => AppState) => {
    setState((prev) => {
      const next = updater(prev);
      try {
        const authMode = window.localStorage.getItem(AUTH_MODE_KEY) ?? "logged_out";
        if (authMode.startsWith("account:")) {
          const emailKey = authMode.slice("account:".length);
          const accounts = readLocalAccounts();
          if (accounts[emailKey]) {
            accounts[emailKey] = {
              ...accounts[emailKey],
              user: { ...next.user, role: "user" },
              submissions: next.submissions,
              ledger: next.ledger,
              redemptions: next.redemptions,
            };
            writeLocalAccounts(accounts);
          }
          const rawShared = window.localStorage.getItem(STORAGE_KEY);
          const parsedShared = rawShared
            ? safeJsonParse<Partial<AppState>>(rawShared)
            : null;
          const nextShared: AppState = {
            ...(parsedShared ? { ...DEFAULT_STATE, ...parsedShared } : DEFAULT_STATE),
            tasks: next.tasks,
            proofs: next.proofs,
            promoCodes: next.promoCodes,
            advertiserOrders: next.advertiserOrders,
            creatorRequests: next.creatorRequests,
            supportTickets: next.supportTickets,
            sponsorBanner: next.sponsorBanner,
            bannedUserIds: next.bannedUserIds,
          };
          window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextShared));
        } else if (authMode !== "logged_out") {
          const safeToPersist: AppState = {
            ...next,
            user: { ...next.user, role: "user" },
          };
          window.localStorage.setItem(
            STORAGE_KEY,
            JSON.stringify(safeToPersist)
          );
        }
      } catch {
        // Ignore storage quota warnings
      }
      return next;
    });
  }, []);

  const requireAuthResult = useCallback((): ActionResult | null => {
    if (!isAuthenticated) {
      return {
        ok: false,
        message: "Үргэлжлүүлэхийн тулд эхлээд нэвтэрч эсвэл бүртгүүлнэ үү.",
      };
    }
    if (state.bannedUserIds.includes(state.user.id)) {
      return {
        ok: false,
        message: "Таны бүртгэл зөрчлийн улмаас түр хязгаарлагдсан байна.",
      };
    }
    return null;
  }, [isAuthenticated, state.bannedUserIds, state.user.id]);

  const dailyCheckin = useCallback(async (): Promise<ActionResult> => {
    const blocked = requireAuthResult();
    if (blocked) return blocked;

    if (isLiveSupabase) {
      const supabase = createSupabaseBrowserClient();
      if (!supabase) return { ok: false, message: "Холболтын алдаа." };
      const { data: earned, error } = await supabase.rpc(
        "claim_daily_checkin",
        { p_user_id: state.user.id }
      );
      if (error) {
        return {
          ok: false,
          message: error.message.includes("ONBOARDING_REQUIRED")
            ? "Эхлээд бүртгэлийн мэдээллээ бүрэн бөглөнө үү."
            : error.message.includes("ALREADY_CHECKED_IN")
              ? "Та өнөөдрийн ирцийн оноогоо аль хэдийн авсан байна."
              : "Ирц өгөхөд алдаа гарлаа.",
        };
      }
      await loadSupabaseData();
      return {
        ok: true,
        message: `Ирцийн +${earned} оноо нэмэгдлээ!`,
      };
    }

    const today = todayIsoDate();
    if (state.user.lastCheckinDate === today) {
      return {
        ok: false,
        message: "Та өнөөдрийн ирцийн оноогоо аль хэдийн авсан байна.",
      };
    }

    const yesterday = yesterdayIsoDate();
    const prevStreak = state.user.checkinStreak ?? 0;
    const isConsecutive = state.user.lastCheckinDate === yesterday;
    const nextStreak = isConsecutive ? (prevStreak % 7) + 1 : 1;
    const earned = nextStreak === 7 ? 150 : DAILY_CHECKIN_POINTS;

    updateState((prev) => ({
      ...prev,
      user: {
        ...prev.user,
        pointsBalance: prev.user.pointsBalance + earned,
        hiddenRankScore: Math.max(0, (prev.user.hiddenRankScore ?? 0) + 15),
        lastCheckinDate: today,
        checkinStreak: nextStreak,
      },
      ledger: [
        {
          id: uid("led"),
          amount: earned,
          type: "checkin",
          description:
            nextStreak === 7
              ? "7 хоногийн тасралтгүй ирц (+150 оноо)"
              : `Ирц — ${nextStreak}/7 өдөр (+${earned} оноо)`,
          createdAt: new Date().toISOString(),
        },
        ...prev.ledger,
      ],
    }));

    return {
      ok: true,
      message:
        nextStreak === 7
          ? "Баяр хүргэе! 7 хоногийн ирцийн +150 оноо орлоо!"
          : `Ирцийн +${earned} оноо нэмэгдлээ (${nextStreak}/7 өдөр)!`,
    };
  }, [
    isLiveSupabase,
    loadSupabaseData,
    requireAuthResult,
    state.user.checkinStreak,
    state.user.id,
    state.user.lastCheckinDate,
    updateState,
  ]);

  const submitTaskProof = useCallback(
    async (
      taskId: string,
      proofText: string,
      proofImageDataUrl?: string,
      meta?: {
        proofImageHash?: string;
        aiVerified?: boolean;
        aiVerificationNote?: string;
      }
    ): Promise<ActionResult> => {
      const blocked = requireAuthResult();
      if (blocked) return blocked;

      const task = state.tasks.find((t) => t.id === taskId);
      if (!task) return { ok: false, message: "Даалгавар олдсонгүй." };
      if (task.creatorUserId && task.creatorUserId === state.user.id) {
        return {
          ok: false,
          message:
            "Өөрийн захиалсан даалгавар эсвэл судалгааг өөрөө бөглөх боломжгүй.",
        };
      }
      if (task.quotaUsed >= task.quotaTotal) {
        return { ok: false, message: "Энэ даалгаврын хязгаар дүүрсэн байна." };
      }
      const already = state.submissions.find(
        (s) => s.taskId === taskId && s.userId === state.user.id
      );
      if (already) {
        return {
          ok: false,
          message: "Та энэ даалгаврыг аль хэдийн илгээсэн байна.",
        };
      }
      const allKnownSubs = collectAllLocalSubmissions(state.submissions);
      if (
        meta?.proofImageHash &&
        allKnownSubs.some((s) => s.proofImageHash === meta.proofImageHash)
      ) {
        return {
          ok: false,
          message:
            "Энэ дэлгэцийн зургийг өмнө нь илгээсэн байна! Өөрийн шинэ зураг авч оруулна уу.",
        };
      }
      const cleanProof = proofText.trim().slice(0, 500);
      if (cleanProof.length < 3) {
        return { ok: false, message: "Баталгаажуулах мэдээллээ оруулна уу." };
      }

      const safeImageDataUrl = sanitizeImageDataUrl(proofImageDataUrl);

      if (isLiveSupabase) {
        try {
          const resp = await fetch("/api/verify-proof", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              taskId: task.id,
              proofText: cleanProof,
              imageDataUrl: safeImageDataUrl ?? undefined,
              submit: true,
            }),
          });
          const data = (await resp.json().catch(() => ({}))) as {
            ok?: boolean;
            valid?: boolean;
            submitted?: boolean;
            aiVerified?: boolean;
            reason?: string;
            error?: string;
          };
          if (!resp.ok || !data.valid) {
            return {
              ok: false,
              message:
                data.reason ||
                data.error ||
                "Даалгавар илгээхэд алдаа гарлаа эсвэл дэлгэцийн зураг шаардлага хангасангүй.",
            };
          }
          await loadSupabaseData();
          return {
            ok: true,
            message:
              data.reason ||
              (data.aiVerified
                ? "AI шалгалтаар зураг баталгаажлаа! Админ эцэслэн баталснаар таны оноо орно."
                : "Баталгаажуулалт илгээгдлээ. Админ шалгасны дараа таны оноо автоматаар орно."),
          };
        } catch {
          return {
            ok: false,
            message: "Сервертэй холбогдож чадсангүй. Дахин оролдоно уу.",
          };
        }
      }

      const submission: TaskSubmission = {
        id: uid("sub"),
        taskId: task.id,
        taskTitle: task.title,
        userId: state.user.id,
        userName: state.user.hideName
          ? maskHiddenName(state.user.displayName)
          : state.user.displayName,
        rewardPoints: task.rewardPoints,
        proofText: cleanProof,
        proofImageDataUrl: safeImageDataUrl,
        proofImageHash: meta?.proofImageHash,
        aiVerified: meta?.aiVerified,
        aiVerificationNote: meta?.aiVerificationNote,
        status: "pending",
        createdAt: new Date().toISOString(),
      };

      updateState((prev) => ({
        ...prev,
        submissions: [submission, ...prev.submissions],
      }));

      return {
        ok: true,
        message: meta?.aiVerified
          ? "AI шалгалтаар зураг баталгаажлаа! Админ эцэслэн баталснаар таны оноо орно."
          : "Баталгаажуулалт илгээгдлээ. Админ шалгасны дараа таны оноо автоматаар орно.",
      };
    },
    [
      isLiveSupabase,
      loadSupabaseData,
      requireAuthResult,
      state.submissions,
      state.tasks,
      state.user.displayName,
      state.user.hideName,
      state.user.id,
      updateState,
    ]
  );

  const completeAutoVerifiedTask = useCallback(
    async (
      taskId: string,
      proofText: string,
      note: string,
      meta?: { serverCredited?: boolean; pointsEarned?: number }
    ): Promise<ActionResult> => {
      const blocked = requireAuthResult();
      if (blocked) return blocked;

      if (isLiveSupabase) {
        if (meta?.serverCredited) {
          await loadSupabaseData();
          const earned = meta.pointsEarned ?? 0;
          return {
            ok: true,
            message: `Баяр хүргэе! Автоматаар баталгаажиж +${earned} оноо орлоо.`,
          };
        }
        return {
          ok: false,
          message:
            note ||
            "Сервер дээр даалгаврын баталгаажуулалт хийгдсэнгүй. Дахин оролдоно уу.",
        };
      }

      const task = state.tasks.find((t) => t.id === taskId);
      if (!task) return { ok: false, message: "Даалгавар олдсонгүй." };
      if (task.creatorUserId && task.creatorUserId === state.user.id) {
        return {
          ok: false,
          message:
            "Өөрийн захиалсан даалгавар эсвэл судалгааг өөрөө бөглөх боломжгүй.",
        };
      }
      if (task.quotaUsed >= task.quotaTotal) {
        return { ok: false, message: "Энэ даалгаврын хязгаар дүүрсэн байна." };
      }
      const already = state.submissions.find(
        (s) => s.taskId === taskId && s.userId === state.user.id
      );
      if (already) {
        return {
          ok: false,
          message: "Та энэ даалгаврыг аль хэдийн биелүүлсэн байна.",
        };
      }

      const rank = getRankInfo(state.user.hiddenRankScore);
      const rankBonus =
        rank.bonusRate > 0 ? Math.round(task.rewardPoints * rank.bonusRate) : 0;
      const totalEarned = task.rewardPoints + rankBonus;

      const approvedSub: TaskSubmission = {
        id: uid("sub"),
        taskId: task.id,
        taskTitle: task.title,
        userId: state.user.id,
        userName: state.user.hideName
          ? maskHiddenName(state.user.displayName)
          : state.user.displayName,
        rewardPoints: totalEarned,
        proofText: proofText.trim(),
        aiVerified: true,
        aiVerificationNote: note,
        status: "approved",
        createdAt: new Date().toISOString(),
      };

      const taskEntries: LedgerEntry[] = [
        {
          id: uid("led"),
          amount: task.rewardPoints,
          type: "task",
          description: `Автомат баталгаажсан даалгавар: ${task.title}`,
          createdAt: new Date().toISOString(),
        },
      ];
      if (rankBonus > 0) {
        taskEntries.unshift({
          id: uid("led"),
          amount: rankBonus,
          type: "rank_bonus",
          description: `${rank.name} Rank +${rank.bonusPercent}% нэмэгдэл (${task.title})`,
          createdAt: new Date().toISOString(),
        });
      }

      updateState((prev) => ({
        ...prev,
        user: {
          ...prev.user,
          pointsBalance: prev.user.pointsBalance + totalEarned,
          hiddenRankScore: Math.max(0, (prev.user.hiddenRankScore ?? 0) + 40),
        },
        tasks: prev.tasks.map((t) =>
          t.id === task.id
            ? { ...t, quotaUsed: Math.min(t.quotaTotal, t.quotaUsed + 1) }
            : t
        ),
        submissions: [approvedSub, ...prev.submissions],
        ledger: [...taskEntries, ...prev.ledger],
      }));
      creditLocalReferrerBonus(state.user.referredByCode, totalEarned, task.title);

      return {
        ok: true,
        message:
          rankBonus > 0
            ? `Баяр хүргэе! Автоматаар баталгаажиж +${task.rewardPoints} оноо болон ${rank.name} цолны +${rank.bonusPercent}% (+${rankBonus} оноо) орлоо.`
            : `Баяр хүргэе! Автоматаар баталгаажиж +${task.rewardPoints} оноо орлоо.`,
      };
    },
    [
      isLiveSupabase,
      loadSupabaseData,
      requireAuthResult,
      state.submissions,
      state.tasks,
      state.user.displayName,
      state.user.hiddenRankScore,
      state.user.hideName,
      state.user.id,
      state.user.referredByCode,
      updateState,
    ]
  );

  const completeSurvey = useCallback(
    async (
      taskId: string,
      audit: {
        passed: boolean;
        durationSec: number;
        qualityScore: number;
        fraudFlags: string[];
        trustPenalty: number;
        reason?: string;
        deviceHash?: string;
        answers?: Record<string, string>;
        serverCredited?: boolean;
        pointsEarned?: number;
      }
    ): Promise<ActionResult & { pointsEarned: number }> => {
      const blocked = requireAuthResult();
      if (blocked) return { ...blocked, pointsEarned: 0 };

      if (isLiveSupabase) {
        if (audit.serverCredited) {
          await loadSupabaseData();
          const earned = audit.pointsEarned ?? 0;
          return {
            ok: true,
            message: `Баярлалаа! +${earned} оноо таны хэтэвчинд нэмэгдлээ.`,
            pointsEarned: earned,
          };
        }
        return {
          ok: false,
          message:
            audit.reason ||
            "Сервер дээр судалгааны баталгаажуулалт хийгдсэнгүй.",
          pointsEarned: 0,
        };
      }

      const task = state.tasks.find((t) => t.id === taskId);
      if (!task) {
        return { ok: false, message: "Судалгаа олдсонгүй.", pointsEarned: 0 };
      }
      if (task.creatorUserId && task.creatorUserId === state.user.id) {
        return {
          ok: false,
          message:
            "Өөрийн захиалсан судалгаа эсвэл даалгаврыг өөрөө бөглөх боломжгүй.",
          pointsEarned: 0,
        };
      }
      if (!matchesTargetAge(state.user.ageGroup, task.targetAgeGroup)) {
        return {
          ok: false,
          message: "Энэ судалгаа таны насны ангилалд зориулагдаагүй байна.",
          pointsEarned: 0,
        };
      }
      if (!matchesTargetOccupation(state.user.occupation, task.targetOccupation)) {
        return {
          ok: false,
          message: "Энэ судалгаа зөвхөн зорилтот бүлгийн гишүүдэд нээлттэй.",
          pointsEarned: 0,
        };
      }
      if (state.user.trustScore < 60) {
        return {
          ok: false,
          message:
            "Чанарын хяналтын систем түр хязгаарлалт хийсэн тул судалгаа бөглөх эрх түр хаалттай байна.",
          pointsEarned: 0,
        };
      }
      const already = state.submissions.find(
        (s) => s.taskId === taskId && s.userId === state.user.id
      );
      if (already) {
        return {
          ok: false,
          message: "Та энэ судалгааг аль хэдийн бөглөсөн байна.",
          pointsEarned: 0,
        };
      }
      const allKnownSubs = collectAllLocalSubmissions(state.submissions);
      if (
        audit.deviceHash &&
        allKnownSubs.some(
          (s) => s.taskId === taskId && s.deviceHash === audit.deviceHash
        )
      ) {
        return {
          ok: false,
          message: "Энэ төхөөрөмжөөс уг судалгааг өмнө нь бөглөсөн байна.",
          pointsEarned: 0,
        };
      }

      if (!audit.passed) {
        const penalty = Math.max(0, audit.trustPenalty);
        const failedSub: TaskSubmission = {
          id: uid("sub"),
          taskId: task.id,
          taskTitle: task.title,
          userId: state.user.id,
          userName: state.user.hideName
            ? maskHiddenName(state.user.displayName)
            : state.user.displayName,
          rewardPoints: 0,
          proofText:
            audit.reason ||
            `Чанарын шалгалтад тэнцсэнгүй (${audit.durationSec} сек)`,
          deviceHash: audit.deviceHash,
          durationSec: audit.durationSec,
          qualityScore: audit.qualityScore,
          fraudFlags: audit.fraudFlags,
          status: "rejected",
          createdAt: new Date().toISOString(),
        };
        updateState((prev) => ({
          ...prev,
          user: {
            ...prev.user,
            trustScore: Math.max(0, prev.user.trustScore - penalty),
          },
          submissions: [failedSub, ...prev.submissions],
        }));
        return {
          ok: false,
          message: audit.reason || "Чанарын шалгалтад тэнцсэнгүй.",
          pointsEarned: 0,
        };
      }

      const rank = getRankInfo(state.user.hiddenRankScore);
      const rankBonus =
        rank.bonusRate > 0 ? Math.round(task.rewardPoints * rank.bonusRate) : 0;
      const totalEarned = task.rewardPoints + rankBonus;
      const rankXpGain = audit.qualityScore >= 90 ? 85 : 65;

      const approvedSub: TaskSubmission = {
        id: uid("sub"),
        taskId: task.id,
        taskTitle: task.title,
        userId: state.user.id,
        userName: state.user.hideName
          ? maskHiddenName(state.user.displayName)
          : state.user.displayName,
        rewardPoints: totalEarned,
        proofText: `Амжилттай бөглөсөн (${audit.durationSec} сек, чанар ${audit.qualityScore}/100)`,
        deviceHash: audit.deviceHash,
        durationSec: audit.durationSec,
        qualityScore: audit.qualityScore,
        fraudFlags: audit.fraudFlags,
        answers: audit.answers,
        status: "approved",
        createdAt: new Date().toISOString(),
      };

      const newEntries: LedgerEntry[] = [
        {
          id: uid("led"),
          amount: task.rewardPoints,
          type: "survey",
          description: `${task.title}`,
          createdAt: new Date().toISOString(),
        },
      ];
      if (rankBonus > 0) {
        newEntries.unshift({
          id: uid("led"),
          amount: rankBonus,
          type: "rank_bonus",
          description: `${rank.name} Rank +${rank.bonusPercent}% нэмэгдэл (${task.title})`,
          createdAt: new Date().toISOString(),
        });
      }

      updateState((prev) => ({
        ...prev,
        user: {
          ...prev.user,
          pointsBalance: prev.user.pointsBalance + totalEarned,
          hiddenRankScore: Math.max(
            0,
            (prev.user.hiddenRankScore ?? 0) + rankXpGain
          ),
          completedSurveysCount: prev.user.completedSurveysCount + 1,
        },
        tasks: prev.tasks.map((t) =>
          t.id === task.id
            ? { ...t, quotaUsed: Math.min(t.quotaTotal, t.quotaUsed + 1) }
            : t
        ),
        submissions: [approvedSub, ...prev.submissions],
        ledger: [...newEntries, ...prev.ledger],
      }));
      creditLocalReferrerBonus(state.user.referredByCode, totalEarned, task.title);

      return {
        ok: true,
        message:
          rankBonus > 0
            ? `Амжилттай! +${task.rewardPoints} оноо болон ${rank.name} цолны +${rank.bonusPercent}% (+${rankBonus} оноо) нэмэгдлээ.`
            : `Баярлалаа! +${task.rewardPoints} оноо таны хэтэвчинд нэмэгдлээ.`,
        pointsEarned: totalEarned,
      };
    },
    [
      isLiveSupabase,
      loadSupabaseData,
      requireAuthResult,
      state.submissions,
      state.tasks,
      state.user.ageGroup,
      state.user.displayName,
      state.user.hiddenRankScore,
      state.user.hideName,
      state.user.id,
      state.user.occupation,
      state.user.referredByCode,
      state.user.trustScore,
      updateState,
    ]
  );

  const requestRedemption = useCallback(
    async (rewardKey: string, destination: string): Promise<ActionResult> => {
      const blocked = requireAuthResult();
      if (blocked) return blocked;

      if (!canRequestPayout) {
        return {
          ok: false,
          message:
            "Анхны шагнал татахын өмнө дор хаяж 1 судалгаа эсвэл баталгаажсан даалгавар биелүүлсэн байх шаардлагатай.",
        };
      }

      const reward = REWARDS.find((r) => r.key === rewardKey);
      if (!reward) return { ok: false, message: "Шагнал олдсонгүй." };

      const cleanDest = destination.trim().slice(0, 200);
      if (cleanDest.length < 3) {
        return {
          ok: false,
          message: "Хүлээн авах ID / Дансны мэдээллээ зөв оруулна уу.",
        };
      }

      if (
        reward.category === "mlbb" &&
        !/^\d{5,12}\s*\(\d{3,6}\)/.test(cleanDest)
      ) {
        return {
          ok: false,
          message: "MLBB Тоглогчийн ID (5–12 орон) болон Бүсийн ID (3–6 орон)-г зөв оруулна уу.",
        };
      }

      if (reward.category === "pubg" && !/^\d{8,12}$/.test(cleanDest)) {
        return {
          ok: false,
          message:
            "PUBG Mobile Character ID (8–12 оронтой тоо) зөв оруулна уу.",
        };
      }

      if (reward.category === "freefire" && !/^\d{5,15}$/.test(cleanDest)) {
        return {
          ok: false,
          message:
            "Free Fire Player ID (5–15 оронтой тоо) зөв оруулна уу.",
        };
      }

      if (
        reward.category === "genshin" &&
        !/^\d{8,12}(?:\s*(?:\((?:asia|eu|europe|na|america|tw_hk_mo|tw|hk|mo)\)|(?:asia|eu|europe|na|america|tw_hk_mo|tw|hk|mo)))?$/i.test(
          cleanDest
        )
      ) {
        return {
          ok: false,
          message:
            "Genshin Impact UID (8–12 оронтой тоо, жнь: 800123456 (Asia)) зөв оруулна уу.",
        };
      }

      if (
        reward.category === "roblox" &&
        !/^@?[a-zA-Z0-9_]{3,20}$/.test(cleanDest)
      ) {
        return {
          ok: false,
          message:
            "Roblox @Username (3–20 латин үсэг, тоо эсвэл _) зөв оруулна уу.",
        };
      }

      if (
        reward.category === "valorant" &&
        !/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(cleanDest)
      ) {
        return {
          ok: false,
          message: "Код хүлээн авах хүчинтэй и-мэйл хаяг оруулна уу.",
        };
      }

      if (
        reward.category === "cash" &&
        !/MN\d{14,18}/i.test(cleanDest.replace(/[\s-]/g, ""))
      ) {
        return {
          ok: false,
          message: "Монгол IBAN дансны дугаар (MN...) зөв оруулна уу.",
        };
      }

      if (state.user.pointsBalance < reward.pointsCost) {
        return {
          ok: false,
          message: "Таны онооны үлдэгдэл хүрэлцэхгүй байна.",
        };
      }

      if (!isLiveSupabase) {
        const lockKey =
          reward.category === "mlbb"
            ? normalizeMlbbLockKey(cleanDest)
            : cleanDest.toLowerCase();
        const allReds = collectAllLocalRedemptions(state.redemptions);
        const lockedOther = allReds.some((r) => {
          if (r.status === "cancelled" || r.status === "refunded") {
            return false;
          }
          const rReward = REWARDS.find((rw) => rw.key === r.rewardKey);
          if (rReward?.category !== reward.category) return false;
          const rKey =
            reward.category === "mlbb"
              ? normalizeMlbbLockKey(r.destination)
              : r.destination.trim().toLowerCase();
          return rKey === lockKey && r.userId !== state.user.id;
        });
        if (lockedOther) {
          return {
            ok: false,
            message:
              "Энэ ID / Данс өөр хэрэглэгчийн бүртгэлд холбогдсон байна.",
          };
        }
      }

      const isAutoGame = !isManualPayoutReward(reward.key);
      let createdRedemptionId: string | undefined;

      if (isLiveSupabase) {
        const supabase = createSupabaseBrowserClient();
        if (!supabase) return { ok: false, message: "Холболтын алдаа." };
        const { data: redId, error } = await supabase.rpc("request_redemption", {
          p_user_id: state.user.id,
          p_reward_key: reward.key,
          p_reward_title: reward.title,
          p_points_cost: reward.pointsCost,
          p_account_type: reward.category,
          p_destination: cleanDest,
        });
        if (error) {
          const msg = error.message || "";
          return {
            ok: false,
            message: msg.includes("ONBOARDING_REQUIRED")
              ? "Эхлээд бүртгэлийн мэдээллээ бүрэн бөглөнө үү."
              : msg.includes("ACTIVITY_REQUIRED")
                ? "Анхны шагнал татахын өмнө дор хаяж 1 судалгаа эсвэл баталгаажсан даалгавар биелүүлсэн байх шаардлагатай."
                : msg.includes("DESTINATION_LOCKED")
                  ? "Энэ ID / Данс өөр хэрэглэгчийн бүртгэлд холбогдсон байна."
                  : msg.includes("INVALID_MLBB_ID")
                    ? "MLBB Player ID (5–12 орон) болон Zone ID (3–6 орон) буруу байна."
                    : msg.includes("INVALID_PUBG_ID")
                      ? "PUBG Mobile Character ID (8–12 оронтой тоо) буруу байна."
                      : msg.includes("INVALID_FREEFIRE_ID")
                        ? "Free Fire Player ID (5–15 оронтой тоо) буруу байна."
                        : msg.includes("INVALID_GENSHIN_ID")
                          ? "Genshin Impact UID (8–12 оронтой тоо) буруу байна."
                          : msg.includes("INVALID_ROBLOX_USERNAME")
                            ? "Roblox @Username формат буруу байна."
                            : msg.includes("INVALID_VALORANT_EMAIL")
                              ? "И-мэйл хаягийн формат буруу байна."
                              : msg.includes("INVALID_CASH_IBAN")
                                ? "Монгол IBAN дансны формат буруу байна."
                                : msg.includes("INVALID_DESTINATION")
                                  ? "Хүлээн авах ID / хаягийн формат буруу байна."
                                  : "Шагнал татах хүсэлт амжилтгүй боллоо.",
          };
        }
        createdRedemptionId = typeof redId === "string" ? redId : undefined;
        await loadSupabaseData();
      } else {
        const req: RedemptionRequest = {
          id: uid("red"),
          userId: state.user.id,
          userName: state.user.hideName
            ? maskHiddenName(state.user.displayName)
            : state.user.displayName,
          rewardKey: reward.key,
          rewardTitle: reward.title,
          pointsCost: reward.pointsCost,
          destination: cleanDest,
          status: "pending",
          deliveryNote: undefined,
          createdAt: new Date().toISOString(),
        };
        createdRedemptionId = req.id;

        updateState((prev) => ({
          ...prev,
          user: {
            ...prev.user,
            pointsBalance: prev.user.pointsBalance - reward.pointsCost,
          },
          redemptions: [req, ...prev.redemptions],
          ledger: [
            {
              id: uid("led"),
              amount: -reward.pointsCost,
              type: "redeem",
              description: `Шагнал татах хүсэлт: ${reward.title}`,
              createdAt: new Date().toISOString(),
            },
            ...prev.ledger,
          ],
        }));
      }

      fetch("/api/notify-admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventType: "redemption",
          entityId: createdRedemptionId,
          summary: `${state.user.hideName ? maskHiddenName(state.user.displayName) : state.user.displayName} — ${reward.title} (${reward.pointsCost} оноо) → ${cleanDest}${isAutoGame ? " [Автомат]" : ""}`,
        }),
      }).catch(() => {});

      return {
        ok: true,
        message: isAutoGame
          ? "Хүсэлт амжилттай бүртгэгдлээ! Шалгаад олгогдмогц хэтэвчинд мэдэгдэнэ."
          : "Хүсэлт илгээгдлээ! Орой 20:00–22:00 цагийн хооронд шалгагдаж олгогдоно.",
      };
    },
    [
      canRequestPayout,
      isLiveSupabase,
      loadSupabaseData,
      requireAuthResult,
      state.redemptions,
      state.user.displayName,
      state.user.hideName,
      state.user.id,
      state.user.pointsBalance,
      updateState,
    ]
  );

  const cancelRedemption = useCallback(
    async (redemptionId: string): Promise<ActionResult> => {
      const blocked = requireAuthResult();
      if (blocked) return blocked;

      if (isLiveSupabase) {
        const supabase = createSupabaseBrowserClient();
        if (!supabase) return { ok: false, message: "Холболтын алдаа." };
        const { data, error } = await supabase.rpc("cancel_my_redemption", {
          p_redemption_id: redemptionId,
        });
        if (error || !data) {
          return {
            ok: false,
            message: "Зөвхөн хүлээгдэж буй таталтын хүсэлтийг цуцлах боломжтой.",
          };
        }
        await loadSupabaseData();
        return {
          ok: true,
          message: "Таталтын хүсэлт цуцлагдаж, оноо таны хэтэвчинд буцаж орлоо.",
        };
      }

      const existing = state.redemptions.find(
        (r) => r.id === redemptionId && r.userId === state.user.id
      );
      if (!existing || existing.status !== "pending") {
        return {
          ok: false,
          message: "Зөвхөн хүлээгдэж буй таталтын хүсэлтийг цуцлах боломжтой.",
        };
      }

      updateState((prev) => {
        const target = prev.redemptions.find(
          (r) => r.id === redemptionId && r.userId === prev.user.id
        );
        if (!target || target.status !== "pending") return prev;

        return {
          ...prev,
          user: {
            ...prev.user,
            pointsBalance: prev.user.pointsBalance + target.pointsCost,
          },
          redemptions: prev.redemptions.map((r) =>
            r.id === redemptionId ? { ...r, status: "cancelled" } : r
          ),
          ledger: [
            {
              id: uid("led"),
              amount: target.pointsCost,
              type: "refund",
              description: `Таталт цуцалсан буцаалт: ${target.rewardTitle}`,
              createdAt: new Date().toISOString(),
            },
            ...prev.ledger,
          ],
        };
      });

      return {
        ok: true,
        message: `Таталтын хүсэлт цуцлагдаж, +${formatPoints(existing.pointsCost)} оноо буцаж орлоо.`,
      };
    },
    [
      isLiveSupabase,
      loadSupabaseData,
      requireAuthResult,
      state.redemptions,
      state.user.id,
      updateState,
    ]
  );

  const approveSubmission = useCallback(
    async (submissionId: string): Promise<ActionResult> => {
      if (!isAdminAuthenticated) {
        return { ok: false, message: "Зөвхөн Админ эрхтэй." };
      }
      if (isLiveSupabase) {
        try {
          const resp = await fetch("/api/admin/data", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "approve_submission",
              payload: { id: submissionId },
            }),
          });
          const data = (await resp.json().catch(() => ({}))) as {
            ok?: boolean;
            error?: string;
          };
          await loadSupabaseData();
          await loadLiveAdminData();
          if (!resp.ok || !data.ok) {
            return {
              ok: false,
              message: data.error ?? "Хүсэлтийг баталж чадсангүй.",
            };
          }
          return { ok: true, message: "Даалгавар амжилттай батлагдлаа." };
        } catch {
          return { ok: false, message: "Сервертэй холбогдож чадсангүй." };
        }
      }

      const targetSnapshot = state.submissions.find((s) => s.id === submissionId);
      if (!targetSnapshot || targetSnapshot.status !== "pending") {
        return { ok: false, message: "Хүсэлт аль хэдийн шийдвэрлэгдсэн байна." };
      }

      const isCurrentUser = targetSnapshot.userId === state.user.id;
      const rank = isCurrentUser
        ? getRankInfo(state.user.hiddenRankScore)
        : null;
      const rankBonus =
        rank && rank.bonusRate > 0
          ? Math.round(targetSnapshot.rewardPoints * rank.bonusRate)
          : 0;
      const totalCredit = targetSnapshot.rewardPoints + rankBonus;

      updateState((prev) => {
        const target = prev.submissions.find((s) => s.id === submissionId);
        if (!target || target.status !== "pending") return prev;

        const approvalEntries: LedgerEntry[] = isCurrentUser
          ? [
              ...(rankBonus > 0 && rank
                ? [
                    {
                      id: uid("led"),
                      amount: rankBonus,
                      type: "rank_bonus" as const,
                      description: `${rank.name} Rank +${rank.bonusPercent}% нэмэгдэл (${target.taskTitle})`,
                      createdAt: new Date().toISOString(),
                    },
                  ]
                : []),
              {
                id: uid("led"),
                amount: target.rewardPoints,
                type: "task" as const,
                description: `Баталгаажсан даалгавар: ${target.taskTitle}`,
                createdAt: new Date().toISOString(),
              },
            ]
          : [];

        return {
          ...prev,
          user: isCurrentUser
            ? {
                ...prev.user,
                pointsBalance: prev.user.pointsBalance + totalCredit,
                hiddenRankScore: Math.max(
                  0,
                  (prev.user.hiddenRankScore ?? 0) + 40
                ),
              }
            : prev.user,
          tasks: prev.tasks.map((t) =>
            t.id === target.taskId
              ? { ...t, quotaUsed: Math.min(t.quotaTotal, t.quotaUsed + 1) }
              : t
          ),
          submissions: prev.submissions.map((s) =>
            s.id === submissionId ? { ...s, status: "approved" } : s
          ),
          ledger: isCurrentUser
            ? [...approvalEntries, ...prev.ledger]
            : prev.ledger,
        };
      });

      if (isCurrentUser) {
        creditLocalReferrerBonus(
          state.user.referredByCode,
          totalCredit,
          targetSnapshot.taskTitle
        );
      }
      return { ok: true, message: "Даалгавар амжилттай батлагдлаа." };
    },
    [
      isAdminAuthenticated,
      isLiveSupabase,
      loadLiveAdminData,
      loadSupabaseData,
      state.submissions,
      state.user.hiddenRankScore,
      state.user.id,
      state.user.referredByCode,
      updateState,
    ]
  );

  const rejectSubmission = useCallback(
    async (submissionId: string): Promise<ActionResult> => {
      if (!isAdminAuthenticated) {
        return { ok: false, message: "Зөвхөн Админ эрхтэй." };
      }
      if (isLiveSupabase) {
        try {
          const resp = await fetch("/api/admin/data", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "reject_submission",
              payload: { id: submissionId },
            }),
          });
          const data = (await resp.json().catch(() => ({}))) as {
            ok?: boolean;
            error?: string;
          };
          await loadLiveAdminData();
          if (!resp.ok || !data.ok) {
            return {
              ok: false,
              message: data.error ?? "Хүсэлтээс татгалзаж чадсангүй.",
            };
          }
          return { ok: true, message: "Хүсэлтээс татгалзлаа." };
        } catch {
          return { ok: false, message: "Сервертэй холбогдож чадсангүй." };
        }
      }

      updateState((prev) => ({
        ...prev,
        submissions: prev.submissions.map((s) =>
          s.id === submissionId && s.status === "pending"
            ? { ...s, status: "rejected" }
            : s
        ),
      }));
      return { ok: true, message: "Хүсэлтээс татгалзлаа." };
    },
    [isAdminAuthenticated, isLiveSupabase, loadLiveAdminData, updateState]
  );

  const markRedemptionPaid = useCallback(
    async (redemptionId: string, deliveryNote?: string): Promise<ActionResult> => {
      if (!isAdminAuthenticated) {
        return { ok: false, message: "Зөвхөн Админ эрхтэй." };
      }
      if (isLiveSupabase) {
        try {
          const resp = await fetch("/api/admin/data", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "mark_redemption_paid",
              payload: { id: redemptionId, deliveryNote },
            }),
          });
          const data = (await resp.json().catch(() => ({}))) as {
            ok?: boolean;
            error?: string;
          };
          await loadSupabaseData();
          await loadLiveAdminData();
          if (!resp.ok || !data.ok) {
            return {
              ok: false,
              message: data.error ?? "Төлөв шинэчилж чадсангүй.",
            };
          }
          return { ok: true, message: "Олгосон төлөвт шилжүүллээ." };
        } catch {
          return { ok: false, message: "Сервертэй холбогдож чадсангүй." };
        }
      }

      updateState((prev) => {
        const target = prev.redemptions.find((r) => r.id === redemptionId);
        if (!target || target.status !== "pending") return prev;

        const masked = `${target.userName.slice(0, 1)}***`;
        const newProof: PayoutProof = {
          id: uid("proof"),
          maskedUser: masked,
          rewardTitle: target.rewardTitle,
          pointsCost: target.pointsCost,
          dateLabel: "Саяхан",
        };

        return {
          ...prev,
          redemptions: prev.redemptions.map((r) =>
            r.id === redemptionId
              ? {
                  ...r,
                  status: "paid",
                  deliveryNote: deliveryNote?.trim() || "Амжилттай олгогдлоо",
                }
              : r
          ),
          proofs: [newProof, ...prev.proofs.slice(0, 9)],
        };
      });
      return { ok: true, message: "Олгосон төлөвт шилжүүллээ." };
    },
    [
      isAdminAuthenticated,
      isLiveSupabase,
      loadLiveAdminData,
      loadSupabaseData,
      updateState,
    ]
  );

  const refundRedemption = useCallback(
    async (redemptionId: string, deliveryNote?: string): Promise<ActionResult> => {
      if (!isAdminAuthenticated) {
        return { ok: false, message: "Зөвхөн Админ эрхтэй." };
      }
      const resolvedNote =
        deliveryNote?.trim() || "Мэдээлэл буруу тул оноо буцаагдлаа";
      if (isLiveSupabase) {
        try {
          const resp = await fetch("/api/admin/data", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "refund_redemption",
              payload: { id: redemptionId, deliveryNote: resolvedNote },
            }),
          });
          const data = (await resp.json().catch(() => ({}))) as {
            ok?: boolean;
            error?: string;
          };
          await loadSupabaseData();
          await loadLiveAdminData();
          if (!resp.ok || !data.ok) {
            return {
              ok: false,
              message: data.error ?? "Буцаалт хийж чадсангүй.",
            };
          }
          return { ok: true, message: "Хүсэлт цуцлагдаж оноо буцаагдлаа." };
        } catch {
          return { ok: false, message: "Сервертэй холбогдож чадсангүй." };
        }
      }

      updateState((prev) => {
        const target = prev.redemptions.find((r) => r.id === redemptionId);
        if (!target || target.status !== "pending") return prev;

        const isCurrentUser = target.userId === prev.user.id;
        return {
          ...prev,
          user: isCurrentUser
            ? {
                ...prev.user,
                pointsBalance: prev.user.pointsBalance + target.pointsCost,
              }
            : prev.user,
          redemptions: prev.redemptions.map((r) =>
            r.id === redemptionId
              ? {
                  ...r,
                  status: "refunded",
                  deliveryNote: resolvedNote,
                }
              : r
          ),
          ledger: isCurrentUser
            ? [
                {
                  id: uid("led"),
                  amount: target.pointsCost,
                  type: "refund",
                  description: `Буцаалт: ${target.rewardTitle}`,
                  createdAt: new Date().toISOString(),
                },
                ...prev.ledger,
              ]
            : prev.ledger,
        };
      });
      return { ok: true, message: "Хүсэлт цуцлагдаж оноо буцаагдлаа." };
    },
    [
      isAdminAuthenticated,
      isLiveSupabase,
      loadLiveAdminData,
      loadSupabaseData,
      updateState,
    ]
  );

  const createTask = useCallback(
    async (
      input: Omit<TaskItem, "id" | "quotaUsed" | "createdAt">
    ): Promise<ActionResult> => {
      if (!isAdminAuthenticated) {
        return { ok: false, message: "Зөвхөн Админ эрхтэй хэрэглэгч үүсгэнэ." };
      }
      if (!input.title.trim() || input.rewardPoints <= 0) {
        return {
          ok: false,
          message: "Гарчиг болон шагналын оноог зөв оруулна уу.",
        };
      }
      if (input.externalUrl) {
        if (!sanitizeHttpUrl(input.externalUrl)) {
          return {
            ok: false,
            message:
              "Гадаад холбоос зөвхөн https:// эхлэлтэй байх ёстой.",
          };
        }
        const urlSafety = inspectTaskUrlSafety(input.externalUrl);
        if (!urlSafety.ok) {
          return {
            ok: false,
            message:
              urlSafety.reasons[0] ??
              "Фишинг эсвэл сэжигтэй гадаад холбоос хориотой.",
          };
        }
      }

      const privacyCheck = validateCampaignPrivacy({
        title: input.title,
        description: input.description,
        instructions: input.instructions,
        questions: input.questions,
      });
      if (!privacyCheck.ok) {
        return {
          ok: false,
          message:
            privacyCheck.reason ??
            "Асуултад холбоос эсвэл хувийн мэдээлэл оруулахыг хориглосон байна.",
        };
      }

      if (isLiveSupabase) {
        const resp = await fetch("/api/admin/data", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "create_task", payload: input }),
        });
        const data = (await resp.json()) as { ok?: boolean; error?: string };
        if (!resp.ok || !data.ok) {
          return {
            ok: false,
            message: data.error ?? "Даалгавар үүсгэхэд алдаа гарлаа.",
          };
        }
        await loadSupabaseData();
        return { ok: true, message: "Шинэ даалгавар амжилттай нэмэгдлээ!" };
      }

      const newTask: TaskItem = {
        ...input,
        title: input.title.trim().slice(0, 140),
        description: input.description.trim().slice(0, 400),
        instructions: input.instructions.trim().slice(0, 1000),
        externalUrl: sanitizeHttpUrl(input.externalUrl),
        id: uid("task"),
        quotaUsed: 0,
        createdAt: new Date().toISOString(),
      };
      updateState((prev) => ({
        ...prev,
        tasks: [newTask, ...prev.tasks],
      }));
      return { ok: true, message: "Шинэ даалгавар амжилттай нэмэгдлээ!" };
    },
    [isAdminAuthenticated, isLiveSupabase, loadSupabaseData, updateState]
  );

  const toggleTaskActive = useCallback(
    async (taskId: string) => {
      if (!isAdminAuthenticated) return;
      const target = state.tasks.find((t) => t.id === taskId);
      if (!target) return;
      const nextActive = target.isActive === false;

      if (isLiveSupabase) {
        await fetch("/api/admin/data", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "toggle_task",
            payload: { id: taskId, isActive: nextActive },
          }),
        });
        await loadSupabaseData();
        await loadLiveAdminData();
        return;
      }

      updateState((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) =>
          t.id === taskId ? { ...t, isActive: nextActive } : t
        ),
      }));
    },
    [
      isAdminAuthenticated,
      isLiveSupabase,
      loadLiveAdminData,
      loadSupabaseData,
      state.tasks,
      updateState,
    ]
  );

  const deleteTask = useCallback(
    async (taskId: string) => {
      if (!isAdminAuthenticated) return;
      if (isLiveSupabase) {
        await fetch("/api/admin/data", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "delete_task",
            payload: { id: taskId },
          }),
        });
        await loadSupabaseData();
        await loadLiveAdminData();
        return;
      }

      updateState((prev) => ({
        ...prev,
        tasks: prev.tasks.filter((t) => t.id !== taskId),
      }));
    },
    [
      isAdminAuthenticated,
      isLiveSupabase,
      loadLiveAdminData,
      loadSupabaseData,
      updateState,
    ]
  );

  const toggleBanUser = useCallback(
    async (userId: string) => {
      if (!isAdminAuthenticated || !userId) return;
      const currentlyBanned = state.bannedUserIds.includes(userId);
      const nextBanned = !currentlyBanned;

      if (isLiveSupabase) {
        await fetch("/api/admin/data", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "set_user_ban",
            payload: { userId, isBanned: nextBanned },
          }),
        });
        await loadLiveAdminData();
        return;
      }

      updateState((prev) => ({
        ...prev,
        bannedUserIds: nextBanned
          ? [...new Set([...prev.bannedUserIds, userId])]
          : prev.bannedUserIds.filter((id) => id !== userId),
      }));
    },
    [
      isAdminAuthenticated,
      isLiveSupabase,
      loadLiveAdminData,
      state.bannedUserIds,
      updateState,
    ]
  );

  const applyReferralCode = useCallback(
    async (codeInput: string): Promise<ActionResult> => {
      const blocked = requireAuthResult();
      if (blocked) return blocked;

      const clean = codeInput.trim().toUpperCase();
      if (!SAFE_CODE_RE.test(clean) || clean.length < 4) {
        return { ok: false, message: "Урилгын код буруу байна." };
      }
      if (state.user.referredByCode) {
        return {
          ok: false,
          message: `Урьсан найзын код (${state.user.referredByCode}) аль хэдийн бүртгэгдсэн байна.`,
        };
      }
      if (clean === state.user.referralCode) {
        return { ok: false, message: "Өөрийнхөө кодыг оруулах боломжгүй." };
      }

      if (isLiveSupabase) {
        return {
          ok: false,
          message:
            "Урилгын кодыг шинээр бүртгүүлэх үед (эсвэл урилгын холбоосоор орж) бүртгүүлнэ.",
        };
      }

      updateState((prev) => ({
        ...prev,
        user: { ...prev.user, referredByCode: clean },
      }));

      return {
        ok: true,
        message: `Амжилттай! Таны урьсан найз (${clean}) таны олсон оноо бүрийн 3%–6%-ийг шатлалтай урамшуулал болгон авна.`,
      };
    },
    [
      isLiveSupabase,
      requireAuthResult,
      state.user.referralCode,
      state.user.referredByCode,
      updateState,
    ]
  );

  const visibleDisplayName = state.user.hideName
    ? maskHiddenName(state.user.displayName)
    : state.user.displayName;

  const redeemPromoCode = useCallback(
    async (codeInput: string): Promise<ActionResult> => {
      const blocked = requireAuthResult();
      if (blocked) return blocked;

      const clean = codeInput.trim().toUpperCase();
      if (!SAFE_CODE_RE.test(clean)) {
        return { ok: false, message: "Промо кодоо зөв оруулна уу." };
      }

      if (isLiveSupabase) {
        const supabase = createSupabaseBrowserClient();
        if (!supabase) return { ok: false, message: "Холболтын алдаа." };
        const { data: pts, error } = await supabase.rpc("redeem_promo_code", {
          p_user_id: state.user.id,
          p_code: clean,
        });
        if (error) {
          return {
            ok: false,
            message: error.message.includes("ONBOARDING_REQUIRED")
              ? "Эхлээд бүртгэлийн мэдээллээ бүрэн бөглөнө үү."
              : "Промо код буруу, дууссан эсвэл аль хэдийн ашигласан байна.",
          };
        }
        await loadSupabaseData();
        return {
          ok: true,
          message: `Амжилттай! ${clean} кодоор +${pts} оноо нэмэгдлээ.`,
        };
      }

      const promo = state.promoCodes.find((p) => p.code === clean);
      if (!promo || !promo.isActive) {
        return {
          ok: false,
          message: "Промо код буруу эсвэл хугацаа нь дууссан байна.",
        };
      }
      if (promo.usedCount >= promo.maxUses) {
        return {
          ok: false,
          message: "Энэ промо кодын ашиглах тоо дүүрсэн байна.",
        };
      }
      if (promo.redeemedByUserIds.includes(state.user.id)) {
        return {
          ok: false,
          message: "Та энэ промо кодыг аль хэдийн ашигласан байна.",
        };
      }

      updateState((prev) => ({
        ...prev,
        user: {
          ...prev.user,
          pointsBalance: prev.user.pointsBalance + promo.points,
        },
        promoCodes: prev.promoCodes.map((p) =>
          p.id === promo.id
            ? {
                ...p,
                usedCount: p.usedCount + 1,
                redeemedByUserIds: [...p.redeemedByUserIds, prev.user.id],
              }
            : p
        ),
        ledger: [
          {
            id: uid("led"),
            amount: promo.points,
            type: "promo",
            description: `Промо код (${promo.code})`,
            createdAt: new Date().toISOString(),
          },
          ...prev.ledger,
        ],
      }));

      return {
        ok: true,
        message: `Амжилттай! ${promo.code} кодоор +${promo.points} оноо нэмэгдлээ.`,
      };
    },
    [
      isLiveSupabase,
      loadSupabaseData,
      requireAuthResult,
      state.promoCodes,
      state.user.id,
      updateState,
    ]
  );

  const createPromoCode = useCallback(
    async (
      codeInput: string,
      points: number,
      maxUses: number
    ): Promise<ActionResult> => {
      if (!isAdminAuthenticated) {
        return { ok: false, message: "Зөвхөн Админ эрхтэй." };
      }
      const code = codeInput.trim().toUpperCase();
      if (!SAFE_CODE_RE.test(code) || points <= 0 || maxUses <= 0) {
        return { ok: false, message: "Код, оноо болон тоог зөв оруулна уу." };
      }

      if (isLiveSupabase) {
        const resp = await fetch("/api/admin/data", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "create_promo",
            payload: { code, points, maxUses },
          }),
        });
        const data = (await resp.json()) as { ok?: boolean; error?: string };
        if (!resp.ok || !data.ok) {
          return { ok: false, message: data.error ?? "Код үүсгэж чадсангүй." };
        }
        await loadLiveAdminData();
        return { ok: true, message: `${code} промо код амжилттай үүслээ.` };
      }

      if (state.promoCodes.some((p) => p.code === code)) {
        return { ok: false, message: "Ийм промо код аль хэдийн үүссэн байна." };
      }
      updateState((prev) => ({
        ...prev,
        promoCodes: [
          {
            id: uid("promo"),
            code,
            points,
            maxUses,
            usedCount: 0,
            redeemedByUserIds: [],
            isActive: true,
          },
          ...prev.promoCodes,
        ],
      }));
      return { ok: true, message: `${code} промо код амжилттай үүслээ.` };
    },
    [
      isAdminAuthenticated,
      isLiveSupabase,
      loadLiveAdminData,
      state.promoCodes,
      updateState,
    ]
  );

  const togglePromoCode = useCallback(
    async (id: string) => {
      if (!isAdminAuthenticated) return;
      if (isLiveSupabase) {
        const target = state.promoCodes.find((p) => p.id === id);
        await fetch("/api/admin/data", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "toggle_promo",
            payload: { id, isActive: !(target?.isActive ?? true) },
          }),
        });
        await loadLiveAdminData();
        return;
      }

      updateState((prev) => ({
        ...prev,
        promoCodes: prev.promoCodes.map((p) =>
          p.id === id ? { ...p, isActive: !p.isActive } : p
        ),
      }));
    },
    [
      isAdminAuthenticated,
      isLiveSupabase,
      loadLiveAdminData,
      state.promoCodes,
      updateState,
    ]
  );

  const submitAdvertiserOrder = useCallback(
    async (
      input: Omit<AdvertiserOrder, "id" | "status" | "createdAt">
    ): Promise<ActionResult> => {
      if (!input.orgName.trim() || !input.contact.trim()) {
        return {
          ok: false,
          message: "Байгууллага/нэр болон холбоо барих хаягаа оруулна уу.",
        };
      }
      const cleanOrg = input.orgName.trim().slice(0, 120);
      const cleanContact = input.contact.trim().slice(0, 120);
      const cleanNotes = input.notes.trim().slice(0, 1000);

      let createdInquiryId: string | undefined;
      if (isLiveSupabase) {
        const authBlocked = requireAuthResult();
        if (authBlocked) return authBlocked;

        const supabase = createSupabaseBrowserClient();
        if (!supabase) {
          return {
            ok: false,
            message: "Сервертэй холбогдож чадсангүй. Дахин оролдоно уу.",
          };
        }
        const { data: orderId, error } = await supabase.rpc("submit_advertiser_inquiry", {
          p_package_type: input.packageType,
          p_org_name: cleanOrg,
          p_contact: cleanContact,
          p_participants_count: input.participantsCount,
          p_questions_count: input.questionsCount,
          p_notes: cleanNotes,
        });
        if (error) {
          const msg = error.message || "";
          return {
            ok: false,
            message: msg.includes("UNAUTHORIZED")
              ? "Захиалгын хүсэлт илгээхийн тулд эхлээд нэвтэрнэ үү."
              : msg.includes("ONBOARDING_REQUIRED")
                ? "Эхлээд бүртгэлийн мэдээллээ бүрэн бөглөнө үү."
                : msg.includes("USER_RESTRICTED")
                  ? "Таны бүртгэл түр хязгаарлагдсан байна."
                  : "Захиалга илгээхэд алдаа гарлаа. Мэдээллээ шалгаад дахин оролдоно уу.",
          };
        }
        createdInquiryId = typeof orderId === "string" ? orderId : undefined;
        await loadSupabaseData();
      } else {
        const order: AdvertiserOrder = {
          ...input,
          orgName: cleanOrg,
          contact: cleanContact,
          notes: cleanNotes,
          id: uid("adv"),
          status: "new",
          createdAt: new Date().toISOString(),
        };
        createdInquiryId = order.id;
        updateState((prev) => ({
          ...prev,
          advertiserOrders: [order, ...prev.advertiserOrders],
        }));
      }

      fetch("/api/notify-admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventType: "advertiser_order",
          entityId: createdInquiryId,
          summary: `${cleanOrg} (${input.packageType}) — ${input.estimatedPriceMnt.toLocaleString("en-US")} ₮ · Холбоо: ${cleanContact}`,
        }),
      }).catch(() => {});

      return {
        ok: true,
        message:
          "Захиалга амжилттай илгээгдлээ! Бид тантай удахгүй холбогдоно.",
      };
    },
    [isLiveSupabase, loadSupabaseData, requireAuthResult, updateState]
  );

  const markAdvertiserOrderContacted = useCallback(
    async (id: string) => {
      if (!isAdminAuthenticated) return;
      if (isLiveSupabase) {
        await fetch("/api/admin/data", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "contact_order", payload: { id } }),
        });
        await loadLiveAdminData();
        return;
      }

      updateState((prev) => ({
        ...prev,
        advertiserOrders: prev.advertiserOrders.map((o) =>
          o.id === id ? { ...o, status: "contacted" } : o
        ),
      }));
    },
    [isAdminAuthenticated, isLiveSupabase, loadLiveAdminData, updateState]
  );

  const myCreatorRequest = useMemo(() => {
    if (!isAuthenticated) return null;
    return (
      state.creatorRequests.find((r) => r.userId === state.user.id) ?? null
    );
  }, [isAuthenticated, state.creatorRequests, state.user.id]);

  const notifications = useMemo<InAppNotification[]>(() => {
    if (!isAuthenticated) return [];
    const readSet = new Set(readNotificationIds);
    const list: InAppNotification[] = [];

    for (const r of state.redemptions) {
      if (r.userId !== state.user.id) continue;
      if (r.status === "paid") {
        const id = `red_paid_${r.id}`;
        list.push({
          id,
          title: `Шагнал олгогдлоо: ${r.rewardTitle}`,
          body: r.deliveryNote
            ? `Хариу / PIN: ${r.deliveryNote}`
            : `Илгээсэн хаяг: ${r.destination}`,
          href: "/wallet",
          tone: "success",
          read: readSet.has(id),
          createdAt: r.createdAt,
        });
      } else if (r.status === "refunded") {
        const id = `red_ref_${r.id}`;
        list.push({
          id,
          title: `Таталт буцаагдлаа (+${formatPoints(r.pointsCost)} оноо)`,
          body: `${r.rewardTitle} — ${r.deliveryNote ?? "Мэдээллээ шалгана уу."}`,
          href: "/wallet",
          tone: "warning",
          read: readSet.has(id),
          createdAt: r.createdAt,
        });
      }
    }

    for (const s of state.submissions) {
      if (s.userId !== state.user.id) continue;
      if (s.status === "approved") {
        const id = `sub_ok_${s.id}`;
        list.push({
          id,
          title: `Баталгаажлаа (+${formatPoints(s.rewardPoints)} оноо)`,
          body: s.taskTitle,
          href: "/wallet",
          tone: "success",
          read: readSet.has(id),
          createdAt: s.createdAt,
        });
      } else if (s.status === "rejected") {
        const id = `sub_rej_${s.id}`;
        list.push({
          id,
          title: "Шалгалтад тэнцсэнгүй",
          body: s.taskTitle,
          href: "/offerwalls",
          tone: "warning",
          read: readSet.has(id),
          createdAt: s.createdAt,
        });
      }
    }

    for (const l of state.ledger) {
      if (l.type === "referral_bonus" && l.amount > 0) {
        const id = `led_ref_${l.id}`;
        list.push({
          id,
          title: `Урилгын урамшуулал (+${formatPoints(l.amount)} оноо)`,
          body: l.description,
          href: "/wallet",
          tone: "info",
          read: readSet.has(id),
          createdAt: l.createdAt,
        });
      }
    }

    for (const t of state.supportTickets) {
      if (
        t.userId === state.user.id &&
        (t.status === "resolved" ||
          t.status === "rejected" ||
          t.status === "waiting_offerwall") &&
        t.adminReply
      ) {
        const id = `ticket_reply_${t.id}_${t.status}`;
        list.push({
          id,
          title:
            t.status === "rejected"
              ? "Тусламжийн хүсэлт татгалзагдлаа"
              : t.status === "waiting_offerwall"
                ? "Offerwall 48 цагийн хүлээлтэд орлоо"
                : "Тусламжийн хүсэлтэд хариу ирлээ",
          body: `${t.subject} — ${t.adminReply}`,
          href: "/wallet#support",
          tone: t.status === "rejected" ? "warning" : "info",
          read: readSet.has(id),
          createdAt: t.updatedAt || t.createdAt,
        });
      }
    }

    if (
      myCreatorRequest &&
      myCreatorRequest.userId === state.user.id &&
      myCreatorRequest.status !== "pending"
    ) {
      const id = `creq_${myCreatorRequest.id}_${myCreatorRequest.status}`;
      list.push({
        id,
        title:
          myCreatorRequest.status === "approved"
            ? "Захиалга оруулах эрх нээгдлээ!"
            : "Эрхийн хүсэлтийн хариу",
        body:
          myCreatorRequest.reviewNote ||
          (myCreatorRequest.status === "approved"
            ? "Та одоо судалгаа, даалгавар нийтлэх боломжтой."
            : "Хүсэлт татгалзагдлаа."),
        href: "/advertise",
        tone: myCreatorRequest.status === "approved" ? "success" : "warning",
        read: readSet.has(id),
        createdAt: myCreatorRequest.createdAt,
      });
    }

    return list
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 12);
  }, [
    isAuthenticated,
    myCreatorRequest,
    readNotificationIds,
    state.ledger,
    state.redemptions,
    state.submissions,
    state.supportTickets,
    state.user.id,
  ]);

  const completedTasksCount = useMemo(() => {
    const isMinorUser = state.user.ageGroup === "13-17";
    if (isLiveSupabase && remoteProgressSummary) {
      const subCount = isMinorUser
        ? remoteProgressSummary.approvedTotalCount
        : remoteProgressSummary.approvedSocialCount;
      return subCount + remoteProgressSummary.offerwallCompletionsCount;
    }
    const approvedCount = state.submissions.filter(
      (s) =>
        s.userId === state.user.id &&
        s.status === "approved" &&
        (isMinorUser ||
          state.tasks.find((t) => t.id === s.taskId)?.category === "social")
    ).length;
    const offerwallCount = state.ledger.filter(
      (l) => l.type === "offerwall" && l.amount > 0
    ).length;
    return approvedCount + offerwallCount;
  }, [
    isLiveSupabase,
    remoteProgressSummary,
    state.ledger,
    state.submissions,
    state.tasks,
    state.user.ageGroup,
    state.user.id,
  ]);

  const claimedMilestoneKeys = useMemo(() => {
    if (isLiveSupabase && remoteProgressSummary) {
      return remoteProgressSummary.claimedMilestoneKeys;
    }
    return state.ledger
      .filter((l) => l.type === "milestone" && Boolean(l.milestoneKey))
      .map((l) => l.milestoneKey as string);
  }, [isLiveSupabase, remoteProgressSummary, state.ledger]);

  const claimMilestoneBonus = useCallback(
    async (milestoneKey: string): Promise<ActionResult> => {
      const blocked = requireAuthResult();
      if (blocked) return blocked;

      const def = MILESTONE_QUESTS.find((q) => q.key === milestoneKey);
      if (!def) {
        return { ok: false, message: "Урамшууллын шат олдсонгүй." };
      }

      if (claimedMilestoneKeys.includes(milestoneKey)) {
        return {
          ok: false,
          message: "Та энэ шатны урамшууллыг аль хэдийн авсан байна.",
        };
      }

      const progress =
        def.metric === "surveys"
          ? state.user.completedSurveysCount
          : def.metric === "tasks"
            ? completedTasksCount
            : invitedFriendsCount;

      if (progress < def.target) {
        return {
          ok: false,
          message: "Энэ шатны нөхцөл хараахан биелээгүй байна.",
        };
      }

      if (isLiveSupabase) {
        const supabase = createSupabaseBrowserClient();
        if (!supabase) return { ok: false, message: "Холболтын алдаа." };
        const { data: earned, error } = await supabase.rpc(
          "claim_milestone_bonus",
          { p_milestone_key: milestoneKey }
        );
        if (error) {
          return {
            ok: false,
            message: error.message.includes("ONBOARDING_REQUIRED")
              ? "Эхлээд бүртгэлийн мэдээллээ бүрэн бөглөнө үү."
              : error.message.includes("ALREADY_CLAIMED")
                ? "Та энэ шатны урамшууллыг аль хэдийн авсан байна."
                : "Шатны урамшуулал авахад алдаа гарлаа.",
          };
        }
        await loadSupabaseData();
        return {
          ok: true,
          message: `Баяр хүргэе! "${def.title}" урамшууллын +${formatPoints(Number(earned ?? def.rewardPoints))} оноо орлоо!`,
        };
      }

      let didClaim = false;
      updateState((prev) => {
        if (
          prev.ledger.some(
            (l) => l.type === "milestone" && l.milestoneKey === milestoneKey
          )
        ) {
          return prev;
        }
        didClaim = true;
        return {
          ...prev,
          user: {
            ...prev.user,
            pointsBalance: prev.user.pointsBalance + def.rewardPoints,
          },
          ledger: [
            {
              id: uid("led"),
              amount: def.rewardPoints,
              type: "milestone",
              milestoneKey,
              description: `Шатны урамшуулал: ${def.title}`,
              createdAt: new Date().toISOString(),
            },
            ...prev.ledger,
          ],
        };
      });

      if (!didClaim) {
        return {
          ok: false,
          message: "Та энэ шатны урамшууллыг аль хэдийн авсан байна.",
        };
      }

      return {
        ok: true,
        message: `Баяр хүргэе! "${def.title}" урамшууллын +${formatPoints(def.rewardPoints)} оноо орлоо!`,
      };
    },
    [
      claimedMilestoneKeys,
      completedTasksCount,
      invitedFriendsCount,
      isLiveSupabase,
      loadSupabaseData,
      requireAuthResult,
      state.user.completedSurveysCount,
      updateState,
    ]
  );

  const createSupportTicket = useCallback(
    async (input: {
      category: SupportTicketCategory;
      subject: string;
      message: string;
      relatedTaskId?: string;
      relatedTaskTitle?: string;
      offerwallElapsed?: OfferwallElapsedWindow;
      offerwallTxId?: string;
      proofImageDataUrl?: string;
    }): Promise<ActionResult> => {
      const blocked = requireAuthResult();
      if (blocked) return blocked;

      const cleanSubject = input.subject.trim().slice(0, 120);
      const cleanMessage = input.message.trim().slice(0, 1000);
      const cleanRelatedId = input.relatedTaskId?.trim().slice(0, 80) || undefined;
      const cleanRelatedTitle =
        input.relatedTaskTitle?.trim().slice(0, 140) || undefined;
      const cleanTxId = input.offerwallTxId?.trim().slice(0, 80) || undefined;
      const cleanProofImage = input.proofImageDataUrl
        ? (sanitizeImageDataUrl(input.proofImageDataUrl) ?? undefined)
        : undefined;

      const fakeStrikes = state.supportTickets.filter(
        (t) => t.userId === state.user.id && t.isFakeClaim
      ).length;
      if (fakeStrikes >= 3 && input.category === "missing_points") {
        return {
          ok: false,
          message:
            "Хуурамч хүсэлтийн анхааруулга 3 хүрсэн тул онооны гомдол илгээх эрх хязгаарлагдлаа.",
        };
      }

      if (input.category === "missing_points" && !cleanRelatedTitle) {
        return {
          ok: false,
          message:
            "Оноо ороогүй холбогдох даалгавар эсвэл Offerwall-аа сонгоно уу.",
        };
      }

      if (
        input.category === "missing_points" &&
        cleanRelatedId?.startsWith("offerwall:") &&
        input.offerwallElapsed !== "over_48h"
      ) {
        return {
          ok: false,
          message:
            "Гадны Offerwall-ийн бүртгэл ба лог 1–2 хоног (24–48 цаг) хүртэл саатаж ирдэг тул 48 цаг өнгөрсний дараа хүсэлт илгээнэ үү.",
        };
      }

      if (cleanSubject.length < 4 || cleanMessage.length < 8) {
        return {
          ok: false,
          message: "Гарчиг (4+) болон тайлбараа (8+ тэмдэгт) бүрэн бичнэ үү.",
        };
      }

      const openCount = state.supportTickets.filter(
        (t) =>
          t.userId === state.user.id &&
          (t.status === "open" || t.status === "waiting_offerwall")
      ).length;
      if (openCount >= 3) {
        return {
          ok: false,
          message:
            "Танд одоогоор 3 нээлттэй хүсэлт байна. Хариу иртэл түр хүлээнэ үү.",
        };
      }

      const dayAgoMs = Date.now() - 24 * 60 * 60 * 1000;
      const last24hCount = state.supportTickets.filter((t) => {
        if (t.userId !== state.user.id) return false;
        const ts = Date.parse(t.createdAt);
        return !Number.isNaN(ts) && ts >= dayAgoMs;
      }).length;
      if (last24hCount >= 3) {
        return {
          ok: false,
          message:
            "Та 24 цагийн дотор хамгийн ихдээ 3 тусламжийн хүсэлт илгээх боломжтой.",
        };
      }

      if (isLiveSupabase) {
        const supabase = createSupabaseBrowserClient();
        if (!supabase) return { ok: false, message: "Холболтын алдаа." };
        const metaPrefix = cleanRelatedTitle
          ? `[Холбогдох: ${cleanRelatedTitle}${cleanRelatedId?.startsWith("offerwall:") ? " · 48ц+" : ""}${cleanTxId ? ` · ID:${cleanTxId}` : ""}] `
          : "";
        const enrichedMessage = `${metaPrefix}${cleanMessage}`.slice(0, 1000);
        const safeTicketImg =
          cleanProofImage ??
          (input.proofImageDataUrl
            ? sanitizeSupportImageUrl(input.proofImageDataUrl)
            : undefined) ??
          null;
        const { data: ticketId, error } = await supabase.rpc("create_support_ticket", {
          p_category: input.category,
          p_subject: cleanSubject,
          p_message: enrichedMessage,
          p_image_url: safeTicketImg,
        });
        if (error) {
          const msg = error.message || "";
          return {
            ok: false,
            message: msg.includes("ONBOARDING_REQUIRED")
              ? "Эхлээд бүртгэлийн мэдээллээ бүрэн бөглөнө үү."
              : msg.includes("FAKE_CLAIM_BLOCKED")
                ? "Өмнө нь худал мэдүүлэг 3 ба түүнээс дээш удаа бүртгэгдсэн тул 'Оноо ороогүй' хүсэлт түр хаалттай байна."
                : msg.includes("DAILY_TICKET_LIMIT")
                  ? "24 цагийн дотор хамгийн ихдээ 3 тусламжийн хүсэлт илгээх боломжтой."
                  : msg.includes("TOO_MANY_OPEN_TICKETS")
                    ? "Танд нээлттэй хүсэлт хэт олон байна. Хариу иртэл түр хүлээнэ үү."
                    : "Тусламжийн хүсэлт илгээж чадсангүй.",
          };
        }
        await loadSupabaseData();
        fetch("/api/notify-admin", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            eventType: "support_ticket",
            entityId: typeof ticketId === "string" ? ticketId : undefined,
            summary: `${state.user.hideName ? maskHiddenName(state.user.displayName) : state.user.displayName}: ${cleanSubject}`,
          }),
        }).catch(() => {});
        return {
          ok: true,
          message:
            "Тусламжийн хүсэлт илгээгдлээ! Админ шалгаад мэдэгдлийн хонхоор хариу өгнө.",
        };
      } else {
        const nowIso = new Date().toISOString();
        const ticket: SupportTicket = {
          id: uid("tk"),
          userId: state.user.id,
          userName: state.user.hideName
            ? maskHiddenName(state.user.displayName)
            : state.user.displayName,
          category: input.category,
          subject: cleanSubject,
          message: cleanMessage,
          status: "open",
          relatedTaskId: cleanRelatedId,
          relatedTaskTitle: cleanRelatedTitle,
          offerwallElapsed: cleanRelatedId?.startsWith("offerwall:")
            ? input.offerwallElapsed
            : undefined,
          offerwallTxId: cleanTxId,
          proofImageDataUrl: cleanProofImage,
          updatedAt: nowIso,
          createdAt: nowIso,
        };
        updateState((prev) => ({
          ...prev,
          supportTickets: [ticket, ...prev.supportTickets],
        }));

        fetch("/api/notify-admin", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            eventType: "support_ticket",
            entityId: ticket.id,
            summary: `${state.user.hideName ? maskHiddenName(state.user.displayName) : state.user.displayName}: ${cleanSubject}`,
          }),
        }).catch(() => {});
      }

      return {
        ok: true,
        message:
          "Тусламжийн хүсэлт илгээгдлээ! Админ шалгаад мэдэгдлийн хонхоор хариу өгнө.",
      };
    },
    [
      isLiveSupabase,
      loadSupabaseData,
      requireAuthResult,
      state.supportTickets,
      state.user.displayName,
      state.user.hideName,
      state.user.id,
      updateState,
    ]
  );

  const replySupportTicket = useCallback(
    async (
      ticketId: string,
      adminReply: string,
      options?: {
        status?: "resolved" | "rejected" | "waiting_offerwall";
        markAsFake?: boolean;
      }
    ): Promise<ActionResult> => {
      if (!isAdminAuthenticated) {
        return { ok: false, message: "Зөвхөн Админ эрхтэй." };
      }
      const cleanReply = adminReply.trim().slice(0, 600);
      if (cleanReply.length < 2) {
        return { ok: false, message: "Хариугаа бичнэ үү." };
      }

      const nextStatus: "resolved" | "rejected" | "waiting_offerwall" =
        options?.status === "rejected"
          ? "rejected"
          : options?.status === "waiting_offerwall"
            ? "waiting_offerwall"
            : "resolved";
      const markAsFake = Boolean(nextStatus === "rejected" && options?.markAsFake);

      if (isLiveSupabase) {
        const resp = await fetch("/api/admin/data", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "reply_support_ticket",
            payload: {
              id: ticketId,
              adminReply: cleanReply,
              status: nextStatus,
              markAsFake,
            },
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
        };
        if (!resp.ok || !data.ok) {
          return {
            ok: false,
            message: data.error ?? "Хариу илгээж чадсангүй.",
          };
        }
        await loadSupabaseData();
        await loadLiveAdminData();
        return {
          ok: true,
          message:
            nextStatus === "waiting_offerwall"
              ? "Хүсэлтийг Offerwall 48 цагийн хүлээлтэд шилжүүллээ."
              : nextStatus === "rejected"
                ? markAsFake
                  ? "Хүсэлтээс татгалзаж анхааруулга бүртгэлээ."
                  : "Хүсэлтээс татгалзлаа."
                : "Тусламжийн хүсэлтэд хариу илгээлээ.",
        };
      }

      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const waitUntilIso =
        nextStatus === "waiting_offerwall"
          ? new Date(nowMs + 48 * 60 * 60 * 1000).toISOString()
          : undefined;
      const targetTicket = state.supportTickets.find((t) => t.id === ticketId);
      updateState((prev) => ({
        ...prev,
        user:
          markAsFake && targetTicket?.userId === prev.user.id
            ? {
                ...prev.user,
                hiddenRankScore: Math.max(
                  0,
                  (prev.user.hiddenRankScore ?? 0) - 40
                ),
              }
            : prev.user,
        supportTickets: prev.supportTickets.map((t) =>
          t.id === ticketId
            ? {
                ...t,
                status: nextStatus,
                waitUntil: waitUntilIso,
                isFakeClaim: markAsFake || t.isFakeClaim,
                adminReply: cleanReply,
                updatedAt: nowIso,
              }
            : t
        ),
      }));
      return {
        ok: true,
        message:
          nextStatus === "waiting_offerwall"
            ? "Хүсэлтийг Offerwall 48 цагийн хяналтын хүлээлтэд шилжүүллээ."
            : nextStatus === "rejected"
              ? markAsFake
                ? "Хүсэлтээс татгалзаж, хуурамч хүсэлтийн анхааруулга (-40 цолны оноо) бүртгэлээ."
                : "Хүсэлтээс татгалзлаа."
              : "Тусламжийн хүсэлтэд хариу илгээлээ.",
      };
    },
    [
      isAdminAuthenticated,
      isLiveSupabase,
      loadLiveAdminData,
      loadSupabaseData,
      state.supportTickets,
      updateState,
    ]
  );

  const unreadNotificationsCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const persistReadNotifs = useCallback(
    (nextIds: string[]) => {
      const trimmed = nextIds.slice(-60);
      setReadNotificationIds(trimmed);
      try {
        window.localStorage.setItem(
          `${READ_NOTIFS_KEY_PREFIX}${state.user.id}`,
          JSON.stringify(trimmed)
        );
      } catch {
        // Ignore storage quota warnings
      }
    },
    [state.user.id]
  );

  const markNotificationRead = useCallback(
    (notificationId: string) => {
      if (!isAuthenticated || readNotificationIds.includes(notificationId)) {
        return;
      }
      persistReadNotifs([...readNotificationIds, notificationId]);
    },
    [isAuthenticated, persistReadNotifs, readNotificationIds]
  );

  const markAllNotificationsRead = useCallback(() => {
    if (!isAuthenticated || notifications.length === 0) return;
    const merged = Array.from(
      new Set([...readNotificationIds, ...notifications.map((n) => n.id)])
    );
    persistReadNotifs(merged);
  }, [isAuthenticated, notifications, persistReadNotifs, readNotificationIds]);

  const hasCreatorAccess = useMemo(() => {
    if (!isAuthenticated) return false;
    if (isLiveSupabase) {
      return Boolean(
        state.user.canCreateCampaigns ||
          myCreatorRequest?.status === "approved"
      );
    }
    return myCreatorRequest?.status === "approved";
  }, [
    isAuthenticated,
    isLiveSupabase,
    myCreatorRequest?.status,
    state.user.canCreateCampaigns,
  ]);

  const requestCreatorAccess = useCallback(
    async (input: {
      orgName: string;
      contact: string;
      purpose: string;
    }): Promise<ActionResult> => {
      const blocked = requireAuthResult();
      if (blocked) return blocked;

      if (hasCreatorAccess) {
        return {
          ok: true,
          message: "Та аль хэдийн асуулт болон захиалга оруулах эрхтэй байна.",
        };
      }
      if (myCreatorRequest?.status === "pending") {
        return {
          ok: false,
          message:
            "Таны хүсэлт аль хэдийн илгээгдсэн, Админ зөвшөөрөхийг хүлээж байна.",
        };
      }

      const cleanOrg = input.orgName.trim().slice(0, 120);
      const cleanContact = input.contact.trim().slice(0, 120);
      const cleanPurpose = input.purpose.trim().slice(0, 600);

      if (cleanOrg.length < 2 || cleanContact.length < 3) {
        return {
          ok: false,
          message: "Байгууллага / судлаачийн нэр болон холбоо барих хаягаа оруулна уу.",
        };
      }
      if (cleanPurpose.length < 8) {
        return {
          ok: false,
          message: "Зорилго болон оруулах асуултын чиглэлээ тодорхой бичнэ үү (8+ тэмдэгт).",
        };
      }

      const privacyCheck = validateCampaignPrivacy({
        title: cleanOrg,
        description: cleanPurpose,
      });
      if (!privacyCheck.ok) {
        return {
          ok: false,
          message:
            privacyCheck.reason ??
            "Хувийн мэдээлэл цуглуулах зорилгыг хориглоно.",
        };
      }

      if (isLiveSupabase) {
        const supabase = createSupabaseBrowserClient();
        if (!supabase) return { ok: false, message: "Холболтын алдаа." };
        const { error } = await supabase.rpc("request_creator_access", {
          p_org_name: cleanOrg,
          p_contact: cleanContact,
          p_purpose: cleanPurpose,
        });
        if (error) {
          return {
            ok: false,
            message: error.message.includes("ONBOARDING_REQUIRED")
              ? "Эхлээд бүртгэлийн мэдээллээ бүрэн бөглөнө үү."
              : "Эрх хүсэхэд алдаа гарлаа. Дахин оролдоно уу.",
          };
        }
        await loadSupabaseData();
      } else {
        const reqItem: CreatorAccessRequest = {
          id: uid("creq"),
          userId: state.user.id,
          username: state.user.username,
          displayName: state.user.displayName,
          orgName: cleanOrg,
          contact: cleanContact,
          purpose: cleanPurpose,
          status: "pending",
          createdAt: new Date().toISOString(),
        };
        updateState((prev) => ({
          ...prev,
          creatorRequests: [
            reqItem,
            ...prev.creatorRequests.filter((r) => r.userId !== prev.user.id),
          ],
        }));
      }

      fetch("/api/notify-admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventType: "creator_access_request",
          summary: `@${state.user.username} (${cleanOrg}) · Холбоо: ${cleanContact} — ${cleanPurpose}`,
        }),
      }).catch(() => {});

      return {
        ok: true,
        message:
          "Хүсэлт амжилттай илгээгдлээ! Админ зөвшөөрмөгц (Accept хиймэгц) асуулт болон захиалга оруулах хэсэг нээгдэнэ.",
      };
    },
    [
      hasCreatorAccess,
      isLiveSupabase,
      loadSupabaseData,
      myCreatorRequest?.status,
      requireAuthResult,
      state.user.displayName,
      state.user.id,
      state.user.username,
      updateState,
    ]
  );

  const reviewCreatorRequest = useCallback(
    async (
      requestId: string,
      decision: "approved" | "rejected",
      reviewNote?: string
    ): Promise<ActionResult> => {
      if (!isAdminAuthenticated) {
        return { ok: false, message: "Зөвхөн Админ эрхтэй." };
      }

      const cleanNote = (reviewNote ?? "").trim().slice(0, 240);

      if (isLiveSupabase) {
        const resp = await fetch("/api/admin/data", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "review_creator_request",
            payload: { id: requestId, decision, reviewNote: cleanNote },
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
        };
        if (!resp.ok || !data.ok) {
          return {
            ok: false,
            message: data.error ?? "Хүсэлт шийдвэрлэхэд алдаа гарлаа.",
          };
        }
        await loadSupabaseData();
        await loadLiveAdminData();
        return {
          ok: true,
          message:
            decision === "approved"
              ? "Асуулт оруулах эрх амжилттай зөвшөөрөгдлөө!"
              : "Хүсэлтээс татгалзлаа / эрх цуцлагдлаа.",
        };
      }

      updateState((prev) => ({
        ...prev,
        creatorRequests: prev.creatorRequests.map((r) =>
          r.id === requestId
            ? {
                ...r,
                status: decision,
                reviewNote: cleanNote || undefined,
              }
            : r
        ),
      }));
      return {
        ok: true,
        message:
          decision === "approved"
            ? "Асуулт оруулах эрх амжилттай зөвшөөрөгдлөө!"
            : "Хүсэлтээс татгалзлаа / эрх цуцлагдлаа.",
      };
    },
    [
      isAdminAuthenticated,
      isLiveSupabase,
      loadLiveAdminData,
      loadSupabaseData,
      updateState,
    ]
  );

  const createAutomatedCampaign = useCallback(
    async (
      input: AutomatedCampaignInput
    ): Promise<
      ActionResult & { orderId?: string; taskId?: string; paymentRef?: string }
    > => {
      const blocked = requireAuthResult();
      if (blocked) return blocked;

      if (input.packageType === "social") {
        return {
          ok: false,
          message:
            "Захиалагчийн талаас сошиал даалгавар оруулах боломжгүй. Гадны Offerwall хэсэгт даалгавар байршина.",
        };
      }

      const cleanOrg = input.orgName.trim().slice(0, 120);
      const cleanContact = input.contact.trim().slice(0, 120);
      const cleanTitle = input.title.trim().slice(0, 140);
      const cleanDesc = input.description.trim().slice(0, 400);
      const cleanNotes = (input.notes ?? "").trim().slice(0, 1000);

      if (cleanOrg.length < 2 || cleanContact.length < 3) {
        return {
          ok: false,
          message: "Байгууллага/нэр болон холбоо барих хаягаа оруулна уу.",
        };
      }

      const privacyCheck = validateCampaignPrivacy({
        title:
          input.packageType === "banner"
            ? input.bannerConfig?.title ?? cleanTitle
            : cleanTitle,
        description: cleanDesc,
        instructions: cleanNotes,
        questions: input.questions,
      });
      if (!privacyCheck.ok) {
        return {
          ok: false,
          message:
            privacyCheck.reason ??
            "Хувийн мэдээлэл асуухыг хориглосон байна.",
        };
      }

      const participants = Math.max(
        5,
        Math.min(500, Math.round(Number(input.participantsCount) || 10))
      );

      let preparedQuestions: SurveyQuestion[] | undefined;
      let rewardPoints = 0;
      let estimatedPriceMnt = 0;
      let cleanExternalUrl: string | undefined;
      let cleanBanner: SponsorBannerConfig | undefined;
      let liveSurveyQuestions: SurveyQuestion[] | undefined;
      const normalizedBannerDays: 1 | 3 | 7 =
        input.bannerDays === 1 || input.bannerDays === 3 || input.bannerDays === 7
          ? input.bannerDays
          : 7;

      if (input.packageType === "survey") {
        if (cleanTitle.length < 4 || cleanDesc.length < 6) {
          return {
            ok: false,
            message: "Судалгааны гарчиг болон тайлбарыг бүрэн оруулна уу.",
          };
        }
        const cleanedUserQs: SurveyQuestion[] = (input.questions ?? [])
          .map((q, idx) => {
            const cleanOpts =
              q.type === "single"
                ? (q.options ?? [])
                    .map((o) => o.trim().slice(0, 100))
                    .filter(Boolean)
                : undefined;
            const rawCorrect = q.correctAnswer?.trim().slice(0, 100);
            const rawCorrectList = Array.isArray(q.correctAnswers)
              ? Array.from(
                  new Set(
                    q.correctAnswers
                      .map((c) => c.trim().slice(0, 100))
                      .filter((c) => Boolean(c) && cleanOpts?.includes(c))
                  )
                )
              : [];
            const validSingle =
              q.type === "single" &&
              rawCorrect &&
              cleanOpts?.includes(rawCorrect)
                ? rawCorrect
                : undefined;
            const finalCorrectList =
              q.type === "single"
                ? rawCorrectList.length > 0
                  ? rawCorrectList
                  : validSingle
                    ? [validSingle]
                    : undefined
                : undefined;
            return {
              id: q.id || `q_${idx + 1}`,
              prompt: q.prompt.trim().slice(0, 240),
              type: q.type,
              options: cleanOpts,
              trapExpectedValue: q.trapExpectedValue,
              correctAnswer: finalCorrectList?.[0],
              correctAnswers: finalCorrectList,
              imageUrl: sanitizeImageDataUrl(q.imageUrl),
            };
          })
          .filter((q) => q.prompt.length >= 4);

        if (cleanedUserQs.length < 2) {
          return {
            ok: false,
            message: "Судалгаа хамгийн багадаа 2 асуулттай байх ёстой.",
          };
        }
        if (
          cleanedUserQs.some(
            (q) => q.type === "single" && (q.options?.length ?? 0) < 2
          )
        ) {
          return {
            ok: false,
            message:
              "Сонголттой асуулт бүр дор хаяж 2 хариултын хувилбартай байна.",
          };
        }

        liveSurveyQuestions = cleanedUserQs.map(
          ({ trapExpectedValue: _ignored, ...rest }) => {
            void _ignored;
            return rest;
          }
        );

        const hasTrap = cleanedUserQs.some((q) => Boolean(q.trapExpectedValue));
        preparedQuestions = [...cleanedUserQs];
        if (!hasTrap) {
          const midIdx = Math.max(1, Math.floor(preparedQuestions.length / 2));
          preparedQuestions.splice(midIdx, 0, createDynamicTrapQuestion());
        }

        const perPersonMnt = 350 + cleanedUserQs.length * 50;
        estimatedPriceMnt = participants * perPersonMnt;
        rewardPoints = Math.round(perPersonMnt * POINTS_PER_MNT * 0.5);
      } else {
        const days = normalizedBannerDays;
        estimatedPriceMnt = days === 1 ? 6000 : days === 3 ? 15000 : 35000;
        const rawBanner = input.bannerConfig;
        const bannerUrlCheck = inspectTaskUrlSafety(
          rawBanner?.targetUrl ?? "/advertise",
          { allowRelative: true }
        );
        if (!bannerUrlCheck.ok) {
          return {
            ok: false,
            message:
              bannerUrlCheck.reasons[0] ??
              "Баннерын холбоос фишинг шалгалтад тэнцсэнгүй.",
          };
        }
        const safeTarget = sanitizeSafeHref(
          rawBanner?.targetUrl ?? "/advertise"
        );
        if (!rawBanner?.title?.trim() || !safeTarget) {
          return {
            ok: false,
            message: "Баннерын текст болон зөв холбоос оруулна уу.",
          };
        }
        cleanBanner = {
          enabled: true,
          badge: (rawBanner.badge || "Спонсор").trim().slice(0, 40),
          title: rawBanner.title.trim().slice(0, 180),
          ctaLabel: (rawBanner.ctaLabel || "Үзэх").trim().slice(0, 40),
          targetUrl: safeTarget,
        };
      }

      const pointsCost = estimatedPriceMnt * POINTS_PER_MNT;

      if (
        input.paymentMethod === "points_instant" &&
        state.user.pointsBalance < pointsCost
      ) {
        return {
          ok: false,
          message: `Оноо хүрэлцэхгүй байна. Шаардлагатай: ${pointsCost.toLocaleString("en-US")} оноо (Таны үлдэгдэл: ${state.user.pointsBalance.toLocaleString("en-US")}).`,
        };
      }

      if (isLiveSupabase) {
        const resp = await fetch("/api/campaigns/create", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            packageType: input.packageType,
            paymentMethod: input.paymentMethod,
            orgName: cleanOrg,
            contact: cleanContact,
            title: cleanTitle || cleanOrg,
            description: cleanDesc,
            participantsCount: input.packageType === "banner" ? 0 : participants,
            questions: liveSurveyQuestions ?? null,
            targetAgeGroup: input.targetAgeGroup ?? "all",
            targetOccupation: input.targetOccupation ?? "all",
            externalUrl: cleanExternalUrl ?? null,
            targetHandle: input.targetHandle?.trim().slice(0, 100) ?? null,
            telegramChannel: input.telegramChannel?.trim().slice(0, 64) ?? null,
            verificationMode: input.verificationMode ?? "ai_proof",
            bannerDays: normalizedBannerDays,
            bannerConfig: cleanBanner ?? null,
            closesAt: input.closesAt ?? null,
            notes: cleanNotes,
          }),
        });
        const json = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          result?: {
            order_id?: string;
            task_id?: string;
            payment_ref?: string;
            status?: string;
          };
        };

        if (!resp.ok || !json.ok || !json.result) {
          return {
            ok: false,
            message: json.error ?? "Автомат захиалга үүсгэхэд алдаа гарлаа.",
          };
        }

        const resObj = json.result;
        await loadSupabaseData();
        return {
          ok: true,
          orderId: resObj.order_id,
          taskId: resObj.task_id,
          paymentRef: resObj.payment_ref,
          message:
            resObj.status === "paid_pending_review"
              ? "Таны баннерын захиалга төлөгдөж баталгаажлаа! Админ шалгасны дараа эсвэл идэвхтэй баннерын дараа байршина."
              : input.paymentMethod === "points_instant"
                ? "Таны захиалга баталгаажиж сайт дээр шууд нийтлэгдлээ!"
                : `Нэхэмжлэх үүслээ (Код: ${resObj.payment_ref}). Төлбөр ормогц автоматаар нийтэлнэ.`,
        };
      }

      const orderId = uid("adv");
      const nowIso = new Date().toISOString();

      if (input.paymentMethod === "points_instant") {
        const taskId = input.packageType === "banner" ? undefined : uid("camp");
        const createdTask: TaskItem | null =
          input.packageType === "banner"
            ? null
            : {
                id: taskId!,
                creatorUserId: state.user.id,
                title: cleanTitle,
                description: cleanDesc,
                category: "survey",
                rewardPoints,
                estimatedMinutes: Math.max(
                  2,
                  Math.ceil((preparedQuestions?.length ?? 4) * 0.5)
                ),
                quotaTotal: participants,
                quotaUsed: 0,
                externalUrl: undefined,
                instructions:
                  "Асуулт бүрийг анхааралтай уншиж бодитой хариулна уу. 7 давхар анти-бот хяналттай.",
                requireScreenshot: false,
                verificationMode: undefined,
                targetHandle: undefined,
                telegramChannel: undefined,
                targetAgeGroup: input.targetAgeGroup ?? "all",
                targetOccupation: input.targetOccupation ?? "all",
                isActive: true,
                closesAt: input.closesAt ?? null,
                questions: preparedQuestions,
                createdAt: nowIso,
              };

        const order: AdvertiserOrder = {
          id: orderId,
          creatorUserId: state.user.id,
          packageType: input.packageType,
          orgName: cleanOrg,
          contact: cleanContact,
          participantsCount: input.packageType === "banner" ? 0 : participants,
          questionsCount: preparedQuestions?.length ?? 0,
          estimatedPriceMnt,
          pointsCost,
          paymentMethod: "points_instant",
          originalPayerBank: input.originalPayerBank?.trim().slice(0, 140) || undefined,
          publishedTaskId: taskId,
          campaignTitle: cleanTitle || cleanBanner?.title || cleanOrg,
          campaignDescription: cleanDesc,
          targetAgeGroup: input.targetAgeGroup ?? "all",
          targetOccupation: input.targetOccupation ?? "all",
          externalUrl: cleanExternalUrl,
          targetHandle: input.targetHandle?.trim().slice(0, 100),
          telegramChannel: input.telegramChannel?.trim().slice(0, 64),
          verificationMode: input.verificationMode,
          questions: preparedQuestions,
          bannerDays: input.bannerDays,
          bannerConfig: cleanBanner,
          notes: cleanNotes,
          status: "live",
          createdAt: nowIso,
        };

        updateState((prev) => ({
          ...prev,
          user: {
            ...prev.user,
            pointsBalance: prev.user.pointsBalance - pointsCost,
          },
          tasks: createdTask ? [createdTask, ...prev.tasks] : prev.tasks,
          sponsorBanner: cleanBanner ?? prev.sponsorBanner,
          advertiserOrders: [order, ...prev.advertiserOrders],
          ledger: [
            {
              id: uid("led"),
              amount: -pointsCost,
              type: "campaign",
              description: `Автомат захиалга: ${cleanTitle || cleanOrg}`,
              createdAt: nowIso,
            },
            ...prev.ledger,
          ],
        }));

        return {
          ok: true,
          orderId,
          taskId,
          message:
            "Баяр хүргэе! Таны захиалга 100% автоматаар баталгаажиж сайт дээр ШУУД нийтлэгдлээ!",
        };
      }

      const paymentRef = generatePaymentRef();
      const pendingOrder: AdvertiserOrder = {
        id: orderId,
        creatorUserId: state.user.id,
        packageType: input.packageType,
        orgName: cleanOrg,
        contact: cleanContact,
        participantsCount: input.packageType === "banner" ? 0 : participants,
        questionsCount: preparedQuestions?.length ?? 0,
        estimatedPriceMnt,
        pointsCost,
        paymentMethod: "invoice_auto",
        paymentRef,
        originalPayerBank: input.originalPayerBank?.trim().slice(0, 140) || undefined,
        campaignTitle: cleanTitle || cleanBanner?.title || cleanOrg,
        campaignDescription: cleanDesc,
        targetAgeGroup: input.targetAgeGroup ?? "all",
        targetOccupation: input.targetOccupation ?? "all",
        externalUrl: cleanExternalUrl,
        targetHandle: input.targetHandle?.trim().slice(0, 100),
        telegramChannel: input.telegramChannel?.trim().slice(0, 64),
        verificationMode: input.verificationMode,
        questions: preparedQuestions,
        bannerDays: input.bannerDays,
        bannerConfig: cleanBanner,
        notes: cleanNotes,
        status: "awaiting_payment",
        createdAt: nowIso,
      };

      updateState((prev) => ({
        ...prev,
        advertiserOrders: [pendingOrder, ...prev.advertiserOrders],
      }));

      fetch("/api/notify-admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventType: "advertiser_order",
          entityId: orderId,
          summary: `[Автомат нэхэмжлэх ${paymentRef}] ${cleanOrg} (${input.packageType}) — ${estimatedPriceMnt.toLocaleString("en-US")} ₮`,
        }),
      }).catch(() => {});

      return {
        ok: true,
        orderId,
        paymentRef,
        message: `Автомат захиалга бүртгэгдлээ! Гүйлгээний утга: ${paymentRef} (${estimatedPriceMnt.toLocaleString("en-US")} ₮) — төлбөр ормогц шууд нийтлэгдэнэ.`,
      };
    },
    [
      isLiveSupabase,
      loadSupabaseData,
      requireAuthResult,
      state.user.id,
      state.user.pointsBalance,
      updateState,
    ]
  );

  const toggleMyCampaignActive = useCallback(
    async (taskId: string): Promise<ActionResult> => {
      const blocked = requireAuthResult();
      if (blocked) return blocked;

      const target = state.tasks.find((t) => t.id === taskId);
      if (!target || target.creatorUserId !== state.user.id) {
        return { ok: false, message: "Зөвхөн өөрийн захиалгыг удирдах боломжтой." };
      }

      if (isLiveSupabase) {
        const supabase = createSupabaseBrowserClient();
        if (!supabase) return { ok: false, message: "Холболтын алдаа." };
        const { error } = await supabase.rpc("toggle_my_task_active", {
          p_task_id: taskId,
        });
        if (error) {
          return { ok: false, message: "Төлөв өөрчилж чадсангүй." };
        }
        await loadSupabaseData();
        return { ok: true, message: "Захиалгын төлөв шинэчлэгдлээ." };
      }

      const nextActive = target.isActive === false;
      updateState((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) =>
          t.id === taskId ? { ...t, isActive: nextActive } : t
        ),
      }));
      return {
        ok: true,
        message: nextActive ? "Захиалга идэвхжлээ." : "Захиалга түр зогслоо.",
      };
    },
    [
      isLiveSupabase,
      loadSupabaseData,
      requireAuthResult,
      state.tasks,
      state.user.id,
      updateState,
    ]
  );

  const updateMyCampaign = useCallback(
    async (input: {
      taskId: string;
      title: string;
      description: string;
      instructions: string;
      targetAgeGroup: string;
      targetOccupation: string;
      closesAt: string | null;
      questions?: SurveyQuestion[];
    }): Promise<ActionResult> => {
      const blocked = requireAuthResult();
      if (blocked) return blocked;

      const target = state.tasks.find((t) => t.id === input.taskId);
      if (!target || target.creatorUserId !== state.user.id) {
        return {
          ok: false,
          message: "Зөвхөн өөрийн үүсгэсэн судалгаа/даалгаврыг засварлана.",
        };
      }

      const cleanTitle = input.title.trim().slice(0, 120);
      const cleanDesc = input.description.trim().slice(0, 600);
      const cleanInstructions = input.instructions.trim().slice(0, 1200);
      if (cleanTitle.length < 4) {
        return {
          ok: false,
          message: "Гарчиг дор хаяж 4 тэмдэгттэй байна.",
        };
      }
      if (cleanDesc.length < 8) {
        return {
          ok: false,
          message: "Тайлбар дор хаяж 8 тэмдэгттэй байна.",
        };
      }

      let cleanClosesAt: string | null = null;
      if (input.closesAt && input.closesAt.trim()) {
        const parsedTs = new Date(input.closesAt).getTime();
        if (!Number.isFinite(parsedTs)) {
          return { ok: false, message: "Хаах огноо/цагийн формат буруу байна." };
        }
        cleanClosesAt = new Date(parsedTs).toISOString();
      }

      const cleanQuestions =
        target.category === "survey" && Array.isArray(input.questions)
          ? input.questions
              .map((q, idx) => {
                const cleanOpts =
                  q.type === "single"
                    ? (q.options ?? [])
                        .map((o) => o.trim().slice(0, 120))
                        .filter(Boolean)
                    : undefined;
                const rawCorrect = q.correctAnswer?.trim().slice(0, 120);
                const rawCorrectList = Array.isArray(q.correctAnswers)
                  ? Array.from(
                      new Set(
                        q.correctAnswers
                          .map((c) => c.trim().slice(0, 120))
                          .filter((c) => Boolean(c) && cleanOpts?.includes(c))
                      )
                    )
                  : [];
                const validSingle =
                  q.type === "single" &&
                  rawCorrect &&
                  cleanOpts?.includes(rawCorrect)
                    ? rawCorrect
                    : undefined;
                const finalCorrectList =
                  q.type === "single"
                    ? rawCorrectList.length > 0
                      ? rawCorrectList
                      : validSingle
                        ? [validSingle]
                        : undefined
                    : undefined;
                return {
                  id: q.id || `q${idx + 1}`,
                  prompt: q.prompt.trim().slice(0, 240),
                  type: q.type,
                  options: cleanOpts,
                  trapExpectedValue: q.trapExpectedValue,
                  correctAnswer: finalCorrectList?.[0],
                  correctAnswers: finalCorrectList,
                  imageUrl: sanitizeImageDataUrl(q.imageUrl),
                };
              })
              .filter((q) => q.prompt.length >= 3)
          : target.questions;

      if (
        target.category === "survey" &&
        (!cleanQuestions || cleanQuestions.length < 2)
      ) {
        return {
          ok: false,
          message: "Судалгаа дор хаяж 2 асуулттай байх ёстой.",
        };
      }

      const privacyCheck = validateCampaignPrivacy({
        title: cleanTitle,
        description: cleanDesc,
        instructions: cleanInstructions,
        questions: cleanQuestions,
      });
      if (!privacyCheck.ok) {
        return {
          ok: false,
          message:
            privacyCheck.reason ??
            "Хэрэглэгчийн хувийн мэдээлэл асуухыг хориглоно.",
        };
      }

      if (isLiveSupabase) {
        const updateBody: Record<string, unknown> = {
          taskId: input.taskId,
          title: cleanTitle,
          description: cleanDesc,
          instructions: cleanInstructions,
          closesAt: cleanClosesAt,
          targetAgeGroup: input.targetAgeGroup,
          targetOccupation: input.targetOccupation,
        };
        if (target.category === "survey" && Array.isArray(input.questions)) {
          updateBody.questions = cleanQuestions;
        }
        const resp = await fetch("/api/campaigns/update", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(updateBody),
        });
        const json = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
        };
        if (!resp.ok || !json.ok) {
          return {
            ok: false,
            message: json.error ?? "Өөрчлөлт хадгалж чадсангүй. Дахин оролдоно уу.",
          };
        }
      }

      const nowIso = new Date().toISOString();
      const closedBySchedule = Boolean(
        cleanClosesAt && new Date(cleanClosesAt).getTime() <= Date.now()
      );

      updateState((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) =>
          t.id === input.taskId
            ? {
                ...t,
                title: cleanTitle,
                description: cleanDesc,
                instructions: cleanInstructions || cleanDesc,
                targetAgeGroup: input.targetAgeGroup,
                targetOccupation: input.targetOccupation,
                closesAt: cleanClosesAt,
                isActive: closedBySchedule ? false : t.isActive,
                questions: cleanQuestions,
                updatedAt: nowIso,
              }
            : t
        ),
        advertiserOrders: prev.advertiserOrders.map((o) =>
          o.publishedTaskId === input.taskId
            ? {
                ...o,
                campaignTitle: cleanTitle,
                campaignDescription: cleanDesc,
                targetAgeGroup: input.targetAgeGroup,
                targetOccupation: input.targetOccupation,
                questions: cleanQuestions,
              }
            : o
        ),
      }));

      return {
        ok: true,
        message: closedBySchedule
          ? "Өөрчлөлт хадгалагдаж, заасан хугацаа өнгөрсөн тул судалгаа хаагдлаа."
          : "Судалгааны мэдээлэл болон хугацаа амжилттай шинэчлэгдлээ.",
      };
    },
    [isLiveSupabase, requireAuthResult, state.tasks, state.user.id, updateState]
  );

  const closeMyCampaign = useCallback(
    async (taskId: string): Promise<ActionResult> => {
      const blocked = requireAuthResult();
      if (blocked) return blocked;

      const target = state.tasks.find((t) => t.id === taskId);
      if (!target || target.creatorUserId !== state.user.id) {
        return {
          ok: false,
          message: "Зөвхөн өөрийн кампанит ажлыг хаах боломжтой.",
        };
      }

      if (isLiveSupabase) {
        const resp = await fetch("/api/campaigns/close", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ taskId }),
        });
        const json = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
        };
        if (!resp.ok || !json.ok) {
          return {
            ok: false,
            message: json.error ?? "Судалгааг хааж чадсангүй. Дахин оролдоно уу.",
          };
        }
      }

      const nowIso = new Date().toISOString();
      updateState((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) =>
          t.id === taskId
            ? { ...t, isActive: false, closesAt: nowIso, updatedAt: nowIso }
            : t
        ),
        advertiserOrders: prev.advertiserOrders.map((o) =>
          o.publishedTaskId === taskId && o.status === "live"
            ? { ...o, status: "completed" }
            : o
        ),
      }));

      return {
        ok: true,
        message:
          "Судалгаа хаагдлаа. Үлдсэн квот байгаа бол 100% буцаалт авах боломжтой.",
      };
    },
    [isLiveSupabase, requireAuthResult, state.tasks, state.user.id, updateState]
  );

  const activateAdvertiserOrder = useCallback(
    async (orderId: string): Promise<ActionResult> => {
      if (!isAdminAuthenticated) {
        return { ok: false, message: "Зөвхөн Админ эрхтэй." };
      }

      if (isLiveSupabase) {
        const resp = await fetch("/api/admin/data", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "activate_order",
            payload: { id: orderId },
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
        };
        if (!resp.ok || !data.ok) {
          return {
            ok: false,
            message: data.error ?? "Захиалгыг идэвхжүүлж чадсангүй.",
          };
        }
        await loadSupabaseData();
        await loadLiveAdminData();
        return {
          ok: true,
          message: "Захиалгын төлбөр баталгаажиж сайт дээр нийтлэгдлээ!",
        };
      }

      const targetOrder = state.advertiserOrders.find((o) => o.id === orderId);
      if (!targetOrder || targetOrder.status !== "awaiting_payment") {
        return { ok: false, message: "Хүлээгдэж буй захиалга олдсонгүй." };
      }

      const nowIso = new Date().toISOString();
      const taskId =
        targetOrder.packageType === "banner" ? undefined : uid("camp");
      const perPersonMnt =
        targetOrder.packageType === "survey"
          ? 350 + targetOrder.questionsCount * 50
          : 250;
      const rewardPoints =
        targetOrder.packageType === "survey"
          ? Math.round(perPersonMnt * POINTS_PER_MNT * 0.5)
          : 1500;

      const createdTask: TaskItem | null =
        targetOrder.packageType === "banner"
          ? null
          : {
              id: taskId!,
              creatorUserId: targetOrder.creatorUserId,
              title: targetOrder.campaignTitle || targetOrder.orgName,
              description:
                targetOrder.campaignDescription || targetOrder.notes || "",
              category:
                targetOrder.packageType === "survey" ? "survey" : "social",
              rewardPoints,
              estimatedMinutes:
                targetOrder.packageType === "survey"
                  ? Math.max(2, Math.ceil(targetOrder.questionsCount * 0.5))
                  : 2,
              quotaTotal: Math.max(5, targetOrder.participantsCount),
              quotaUsed: 0,
              externalUrl:
                targetOrder.packageType === "survey"
                  ? undefined
                  : targetOrder.externalUrl,
              instructions:
                targetOrder.campaignDescription ||
                targetOrder.notes ||
                "Зааврын дагуу гүйцэтгэнэ үү.",
              requireScreenshot:
                targetOrder.packageType === "social" &&
                (targetOrder.verificationMode ?? "ai_proof") === "ai_proof",
              verificationMode:
                targetOrder.packageType === "social"
                  ? targetOrder.verificationMode ?? "ai_proof"
                  : undefined,
              targetHandle: targetOrder.targetHandle,
              telegramChannel: targetOrder.telegramChannel,
              targetAgeGroup: targetOrder.targetAgeGroup ?? "all",
              targetOccupation: targetOrder.targetOccupation ?? "all",
              isActive: true,
              questions: targetOrder.questions,
              createdAt: nowIso,
            };

      updateState((prev) => ({
        ...prev,
        tasks: createdTask ? [createdTask, ...prev.tasks] : prev.tasks,
        sponsorBanner: targetOrder.bannerConfig ?? prev.sponsorBanner,
        advertiserOrders: prev.advertiserOrders.map((o) =>
          o.id === orderId
            ? {
                ...o,
                status: "live",
                publishedTaskId: taskId,
              }
            : o
        ),
      }));

      return {
        ok: true,
        message: "Төлбөр баталгаажиж захиалга автоматаар нийтлэгдлээ!",
      };
    },
    [
      isAdminAuthenticated,
      isLiveSupabase,
      loadLiveAdminData,
      loadSupabaseData,
      state.advertiserOrders,
      updateState,
    ]
  );

  const confirmLocalOrderPaid = useCallback(
    async (
      orderId: string,
      receipt?: QPayPaymentReceipt
    ): Promise<ActionResult> => {
      if (isLiveSupabase) {
        await loadSupabaseData();
        return {
          ok: true,
          message: "QPay төлбөр баталгаажиж захиалга нийтлэгдлээ!",
        };
      }

      const targetOrder = state.advertiserOrders.find(
        (o) =>
          o.id === orderId &&
          o.creatorUserId === state.user.id &&
          o.status === "awaiting_payment"
      );
      if (!targetOrder) {
        return {
          ok: true,
          message: "QPay төлбөр баталгаажлаа!",
        };
      }

      const nowIso = new Date().toISOString();
      const taskId =
        targetOrder.packageType === "banner" ? undefined : uid("camp");
      const perPersonMnt =
        targetOrder.packageType === "survey"
          ? 350 + targetOrder.questionsCount * 50
          : 250;
      const rewardPoints =
        targetOrder.packageType === "survey"
          ? Math.round(perPersonMnt * POINTS_PER_MNT * 0.5)
          : 1500;

      const createdTask: TaskItem | null =
        targetOrder.packageType === "banner"
          ? null
          : {
              id: taskId!,
              creatorUserId: targetOrder.creatorUserId,
              title: targetOrder.campaignTitle || targetOrder.orgName,
              description:
                targetOrder.campaignDescription || targetOrder.notes || "",
              category:
                targetOrder.packageType === "survey" ? "survey" : "social",
              rewardPoints,
              estimatedMinutes:
                targetOrder.packageType === "survey"
                  ? Math.max(2, Math.ceil(targetOrder.questionsCount * 0.5))
                  : 2,
              quotaTotal: Math.max(5, targetOrder.participantsCount),
              quotaUsed: 0,
              externalUrl:
                targetOrder.packageType === "survey"
                  ? undefined
                  : targetOrder.externalUrl,
              instructions:
                targetOrder.campaignDescription ||
                targetOrder.notes ||
                "Зааврын дагуу гүйцэтгэнэ үү.",
              requireScreenshot:
                targetOrder.packageType === "social" &&
                (targetOrder.verificationMode ?? "ai_proof") === "ai_proof",
              verificationMode:
                targetOrder.packageType === "social"
                  ? targetOrder.verificationMode ?? "ai_proof"
                  : undefined,
              targetHandle: targetOrder.targetHandle,
              telegramChannel: targetOrder.telegramChannel,
              targetAgeGroup: targetOrder.targetAgeGroup ?? "all",
              targetOccupation: targetOrder.targetOccupation ?? "all",
              isActive: true,
              questions: targetOrder.questions,
              createdAt: nowIso,
            };

      updateState((prev) => ({
        ...prev,
        tasks: createdTask ? [createdTask, ...prev.tasks] : prev.tasks,
        sponsorBanner: targetOrder.bannerConfig ?? prev.sponsorBanner,
        advertiserOrders: prev.advertiserOrders.map((o) =>
          o.id === orderId
            ? {
                ...o,
                status: "live",
                publishedTaskId: taskId,
                qpayReceipt: receipt ?? o.qpayReceipt ?? null,
              }
            : o
        ),
      }));

      return {
        ok: true,
        message: "QPay төлбөр баталгаажиж захиалга сайт дээр нийтлэгдлээ!",
      };
    },
    [
      isLiveSupabase,
      loadSupabaseData,
      state.advertiserOrders,
      state.user.id,
      updateState,
    ]
  );

  const refundUnfilledCampaign = useCallback(
    async (input: {
      orderId: string;
      refundMode: "points" | "bank";
      bankDetails?: string;
    }): Promise<ActionResult> => {
      const blocked = requireAuthResult();
      if (blocked) return blocked;

      const targetOrder = state.advertiserOrders.find(
        (o) =>
          o.id === input.orderId &&
          o.creatorUserId === state.user.id &&
          (o.status === "live" ||
            o.status === "completed" ||
            o.status === "paid_pending_review" ||
            (o.status === "new" &&
              o.packageType === "banner" &&
              o.paymentMethod === "points_instant")) &&
          o.refundStatus !== "requested" &&
          o.refundStatus !== "processing" &&
          o.refundStatus !== "pending_bank" &&
          o.refundStatus !== "completed" &&
          !o.refundedMnt
      );
      if (!targetOrder) {
        return {
          ok: false,
          message: "Идэвхтэй захиалга олдсонгүй эсвэл аль хэдийн хаагдсан байна.",
        };
      }

      const isBanner = targetOrder.packageType === "banner";
      const linkedTask = targetOrder.publishedTaskId
        ? state.tasks.find((t) => t.id === targetOrder.publishedTaskId)
        : undefined;
      if (!isBanner && !linkedTask) {
        return {
          ok: false,
          message: "Холбогдсон даалгавар олдсонгүй.",
        };
      }

      const pendingCount = linkedTask
        ? Math.max(0, Number(linkedTask.pendingCount ?? 0))
        : 0;
      const unfilled = linkedTask
        ? Math.max(0, linkedTask.quotaTotal - linkedTask.quotaUsed - pendingCount)
        : 0;
      if (!isBanner && unfilled <= 0) {
        return {
          ok: false,
          message:
            pendingCount > 0
              ? "Хянагдаж буй оролцогчдыг тооцоход үлдсэн буцаах квот байхгүй байна."
              : "Бүх оролцогчийн тоо дүүрсэн тул үлдэгдэл буцаалт байхгүй.",
        };
      }

      const effectiveRefundMode: "points" | "bank" =
        targetOrder.paymentMethod === "points_instant"
          ? "points"
          : input.refundMode;

      const lockedOriginBank = targetOrder.originalPayerBank?.trim();
      const requestedBank = input.bankDetails?.trim();
      const resolvedBankAccount = (lockedOriginBank || requestedBank || "").slice(
        0,
        160
      );

      if (effectiveRefundMode === "bank" && resolvedBankAccount.length < 6) {
        return {
          ok: false,
          message:
            "Анх шилжүүлэг хийсэн банкны нэр, дансны дугаараа оруулна уу (бусад данс руу буцаахгүй).",
        };
      }

      if (isLiveSupabase) {
        const resp = await fetch("/api/campaigns/refund", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            orderId: targetOrder.id,
            refundMode: effectiveRefundMode,
            bankDetails:
              effectiveRefundMode === "bank" ? resolvedBankAccount : undefined,
            reason:
              effectiveRefundMode === "bank"
                ? `Буцаах данс: ${resolvedBankAccount}`
                : "",
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          message?: string;
          error?: string;
        };
        if (!resp.ok || !data.ok) {
          return {
            ok: false,
            message: data.error ?? "Буцаалтын хүсэлт илгээж чадсангүй.",
          };
        }
        await loadSupabaseData();
        return {
          ok: true,
          message: data.message ?? "Буцаалтын хүсэлт амжилттай бүртгэгдлээ.",
        };
      }

      const nowIso = new Date().toISOString();
      const refundMnt = isBanner
        ? targetOrder.estimatedPriceMnt
        : Math.floor(
            targetOrder.estimatedPriceMnt *
              (unfilled / Math.max(1, linkedTask!.quotaTotal))
          );
      const refundPoints = refundMnt * POINTS_PER_MNT;

      const qpayAuditMeta = [
        targetOrder.paymentRef ? `Ref: ${targetOrder.paymentRef}` : null,
        targetOrder.qpayReceipt?.paymentId
          ? `QPay ID: ${targetOrder.qpayReceipt.paymentId}`
          : null,
        targetOrder.qpayReceipt?.paymentWallet
          ? `Апп: ${targetOrder.qpayReceipt.paymentWallet}`
          : null,
        targetOrder.qpayReceipt?.bankTransactionNo
          ? `Банк гүйлгээ №: ${targetOrder.qpayReceipt.bankTransactionNo}`
          : null,
      ]
        .filter(Boolean)
        .join(" · ");

      const refundNote =
        effectiveRefundMode === "points"
          ? isBanner
            ? `Баннер цуцалж оноогоор буцаагдлаа (+${formatPoints(refundPoints)} оноо)`
            : `Оноогоор буцаагдлаа (+${formatPoints(refundPoints)} оноо · ${unfilled} үлдсэн)`
          : `Зөвхөн анх төлсөн данс руу буцаана (${formatPoints(refundMnt)} ₮ · ${resolvedBankAccount}${qpayAuditMeta ? ` · ${qpayAuditMeta}` : ""})`;

      updateState((prev) => ({
        ...prev,
        tasks: linkedTask
          ? prev.tasks.map((t) =>
              t.id === linkedTask.id
                ? { ...t, isActive: false, quotaTotal: t.quotaUsed }
                : t
            )
          : prev.tasks,
        sponsorBanner:
          isBanner && prev.sponsorBanner.enabled
            ? { ...prev.sponsorBanner, enabled: false }
            : prev.sponsorBanner,
        advertiserOrders: prev.advertiserOrders.map((o) =>
          o.id === targetOrder.id
            ? {
                ...o,
                status: effectiveRefundMode === "points" ? "refunded" : "completed",
                originalPayerBank:
                  lockedOriginBank || resolvedBankAccount || o.originalPayerBank,
                refundedUnfilledCount: isBanner ? 0 : unfilled,
                refundedMnt: refundMnt,
                refundMode: effectiveRefundMode,
                refundStatus:
                  effectiveRefundMode === "bank" ? "pending_bank" : "completed",
                refundNote,
              }
            : o
        ),
        user:
          effectiveRefundMode === "points"
            ? {
                ...prev.user,
                pointsBalance: prev.user.pointsBalance + refundPoints,
              }
            : prev.user,
        ledger:
          effectiveRefundMode === "points"
            ? [
                {
                  id: uid("led"),
                  amount: refundPoints,
                  type: "refund",
                  description: isBanner
                    ? `Спонсор баннерын буцаалт (${targetOrder.campaignTitle || targetOrder.orgName})`
                    : `Үлдсэн квотын буцаалт (${unfilled} хүн · ${targetOrder.campaignTitle || targetOrder.orgName})`,
                  createdAt: nowIso,
                },
                ...prev.ledger,
              ]
            : prev.ledger,
        supportTickets:
          effectiveRefundMode === "bank"
            ? [
                {
                  id: uid("tkt"),
                  userId: prev.user.id,
                  userName: prev.user.displayName,
                  category: "payout",
                  subject: `Захиалгын буцаалт (${formatPoints(refundMnt)} ₮ — Анх төлсөн данс руу)`,
                  message: `Захиалга: ${targetOrder.campaignTitle || targetOrder.orgName} (${targetOrder.id}). ${isBanner ? "Спонсор баннер буцаалт." : `Бөглөгдөөгүй квот: ${unfilled}/${linkedTask!.quotaTotal}.`} Буцаах дүрэм: ЗӨВХӨН анх төлбөр хийсэн эх данс руу буцаана (${resolvedBankAccount}). ${qpayAuditMeta ? `QPay тулгалт: ${qpayAuditMeta}. ` : ""}Санхүү банкны орлогын хуулгатай тулгасны дараа шилжүүлнэ.`,
                  status: "open",
                  createdAt: nowIso,
                  updatedAt: nowIso,
                },
                ...prev.supportTickets,
              ]
            : prev.supportTickets,
      }));

      return {
        ok: true,
        message:
          effectiveRefundMode === "points"
            ? isBanner
              ? `Амжилттай! Баннерын захиалга цуцлагдаж +${formatPoints(refundPoints)} оноо таны хэтэвчинд шууд орлоо.`
              : `Амжилттай! ${unfilled} үлдсэн оролцогчийн +${formatPoints(refundPoints)} оноо таны хэтэвчинд шууд орлоо.`
            : `Амжилттай! ${formatPoints(refundMnt)} ₮-ийг зөвхөн анх төлбөр хийсэн данс руу (${resolvedBankAccount}) буцаах хүсэлт бүртгэгдлээ (орлогын хуулгаар тулгаж 1–3 ажлын өдөрт шилжинэ).`,
      };
    },
    [
      isLiveSupabase,
      loadSupabaseData,
      requireAuthResult,
      state.advertiserOrders,
      state.tasks,
      state.user.id,
      updateState,
    ]
  );

  const completeAdvertiserBankRefund = useCallback(
    async (orderId: string, adminNote?: string): Promise<ActionResult> => {
      if (!isAdminAuthenticated) {
        return { ok: false, message: "Зөвхөн Админ гүйцэтгэнэ." };
      }
      const cleanNote = (adminNote ?? "").trim().slice(0, 200);
      const stamp = new Date().toISOString().slice(0, 10);

      if (isLiveSupabase) {
        const target = state.advertiserOrders.find((o) => o.id === orderId);
        const resp = await fetch("/api/admin/data", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "complete_bank_refund",
            payload: {
              id: orderId,
              refundedMnt: target?.refundedMnt ?? target?.estimatedPriceMnt ?? 0,
              refundMode: "bank",
              refundNote: `Шилжүүлэг хийгдсэн (${stamp}${cleanNote ? ` · ${cleanNote}` : ""})`,
            },
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
        };
        if (!resp.ok || !data.ok) {
          return {
            ok: false,
            message: data.error ?? "Буцаалтыг бүртгэж чадсангүй.",
          };
        }
        await loadLiveAdminData();
        return {
          ok: true,
          message: "Банкны эх данс руу буцаалт шилжүүлснийг баталгаажууллаа.",
        };
      }

      updateState((prev) => ({
        ...prev,
        advertiserOrders: prev.advertiserOrders.map((o) =>
          o.id === orderId
            ? {
                ...o,
                status: "completed",
                refundStatus: "completed",
                refundNote: `${o.refundNote ? `${o.refundNote} · ` : ""}Шилжүүлэг хийгдсэн (${stamp}${cleanNote ? ` · ${cleanNote}` : ""})`,
              }
            : o
        ),
      }));
      return {
        ok: true,
        message: "Банкны эх данс руу буцаалт шилжүүлснийг баталгаажууллаа.",
      };
    },
    [
      isAdminAuthenticated,
      isLiveSupabase,
      loadLiveAdminData,
      state.advertiserOrders,
      updateState,
    ]
  );

  const markOrderEbarimtCancelled = useCallback(
    async (orderId: string, note?: string): Promise<ActionResult> => {
      if (!isAdminAuthenticated) {
        return { ok: false, message: "Зөвхөн Админ гүйцэтгэнэ." };
      }
      const cleanNote =
        String(note ?? "").trim().slice(0, 240) ||
        "Гараар цуцлагдсан (ebarimt.mn)";
      if (isLiveSupabase) {
        const resp = await fetch("/api/admin/data", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "mark_ebarimt_cancelled",
            payload: { id: orderId, note: cleanNote },
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
        };
        if (!resp.ok || !data.ok) {
          return {
            ok: false,
            message: data.error ?? "e-Баримтын төлөв шинэчилж чадсангүй.",
          };
        }
        await loadLiveAdminData();
        return {
          ok: true,
          message: "e-Баримт цуцлагдсан (CANCELLED) төлөвт орлоо.",
        };
      }
      const nowIso = new Date().toISOString();
      updateState((prev) => ({
        ...prev,
        advertiserOrders: prev.advertiserOrders.map((o) =>
          o.id === orderId
            ? {
                ...o,
                ebarimtStatus: "cancelled",
                ebarimtCancelledAt: nowIso,
                ebarimtNote: cleanNote,
              }
            : o
        ),
      }));
      return {
        ok: true,
        message: "e-Баримт цуцлагдсан (CANCELLED) төлөвт орлоо.",
      };
    },
    [isAdminAuthenticated, isLiveSupabase, loadLiveAdminData, updateState]
  );

  const recordOrderEbarimtIssued = useCallback(
    (orderId: string, receipt: EbarimtReceiptData, issuedAt?: string) => {
      const issuedIso = issuedAt || new Date().toISOString();
      updateState((prev) => ({
        ...prev,
        advertiserOrders: prev.advertiserOrders.map((o) =>
          o.id === orderId
            ? {
                ...o,
                ebarimtStatus: "issued",
                qpayEbarimtId: receipt.id,
                ebarimtDdtd: receipt.ddtd ?? o.ebarimtDdtd,
                ebarimtData: receipt,
                ebarimtIssuedAt: issuedIso,
              }
            : o
        ),
      }));
    },
    [updateState]
  );

  const getAdvertiserSurveyReport = useCallback(
    async (taskId: string): Promise<AnonymizedSurveyReport | null> => {
      if (!isAuthenticated) return null;
      const task = state.tasks.find((t) => t.id === taskId);
      if (!task || task.creatorUserId !== state.user.id) {
        return null;
      }

      if (isLiveSupabase) {
        const resp = await fetch("/api/campaigns/report", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ taskId }),
        });
        const json = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          report?: AnonymizedSurveyReport;
        };
        if (!resp.ok || !json.ok || !json.report) return null;
        return json.report;
      }

      const allKnownSubs = collectAllLocalSubmissions(state.submissions);
      return buildAnonymizedSurveyReport(task, allKnownSubs);
    },
    [
      isAuthenticated,
      isLiveSupabase,
      state.submissions,
      state.tasks,
      state.user.id,
    ]
  );

  const downloadMyCampaignCsv = useCallback(
    async (
      taskId: string
    ): Promise<{ ok: boolean; count: number; message: string }> => {
      if (!isAuthenticated) {
        return { ok: false, count: 0, message: "Нэвтрэх шаардлагатай." };
      }
      const task = state.tasks.find((t) => t.id === taskId);
      if (!task || task.creatorUserId !== state.user.id) {
        return {
          ok: false,
          count: 0,
          message: "Зөвхөн өөрийн судалгааны тайланг татах боломжтой.",
        };
      }

      if (isLiveSupabase) {
        const resp = await fetch("/api/campaigns/report", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ taskId }),
        });
        const json = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          report?: AnonymizedSurveyReport;
          cleanQuestions?: SurveyQuestion[];
          rows?: Array<{
            seed?: string;
            date?: string;
            answers?: Record<string, string>;
          }>;
        };
        if (!resp.ok || !json.ok || !json.report) {
          return { ok: false, count: 0, message: "Тайлан татахад алдаа гарлаа." };
        }
        if (json.report.lockedByKAnonymity) {
          return {
            ok: false,
            count: json.report.totalApproved,
            message:
              "Оролцогчдын нууцлалыг хамгаалах (k-Anonymity) үүднээс дор хаяж 5 баталгаажсан хариулт цугларсны дараа CSV тайлан татах боломжтой.",
          };
        }
        const cleanTask: TaskItem = {
          ...task,
          questions: Array.isArray(json.cleanQuestions)
            ? json.cleanQuestions
            : task.questions,
        };
        const syntheticSubs: TaskSubmission[] = (json.rows ?? []).map(
          (r, i) => ({
            id: String(r.seed ?? `row_${i}`),
            taskId,
            taskTitle: task.title,
            userId: "anonymized",
            userName: "Нууцалсан",
            rewardPoints: 0,
            proofText: "",
            answers: r.answers ?? {},
            status: "approved",
            createdAt: `${r.date ?? "2026-01-01"}T00:00:00Z`,
          })
        );
        return downloadAnonymizedAdvertiserCsv(cleanTask, syntheticSubs);
      }

      const allKnownSubs = collectAllLocalSubmissions(state.submissions);
      return downloadAnonymizedAdvertiserCsv(task, allKnownSubs);
    },
    [
      isAuthenticated,
      isLiveSupabase,
      state.submissions,
      state.tasks,
      state.user.id,
    ]
  );

  const checkIdentityAvailability = useCallback(
    (
      field: "username" | "email" | "phone",
      value: string
    ): { available: boolean; reason?: string } => {
      const trimmed = value.trim();
      if (!trimmed) return { available: true };
      if (isLiveSupabase) return { available: true };

      if (field === "username") {
        const cleanU = normalizeUsername(trimmed);
        if (!isValidUsername(cleanU)) return { available: true };
        const conflict = localIdentities.some(
          (entry) =>
            entry.id !== state.user.id && entry.usernameLower === cleanU
        );
        if (conflict) {
          return {
            available: false,
            reason:
              "Энэ нэвтрэх нэр аль хэдийн бүртгэлтэй байна (давхцах боломжгүй).",
          };
        }
        return { available: true };
      }

      if (field === "phone") {
        const normPhone = normalizePhone(trimmed);
        if (!isValidMongolianPhone(normPhone)) return { available: true };
        const conflict = localIdentities.some(
          (entry) =>
            entry.id !== state.user.id &&
            entry.phoneNormalized &&
            entry.phoneNormalized === normPhone
        );
        if (conflict) {
          return {
            available: false,
            reason:
              "Энэ утасны дугаар өөр бүртгэлд ашиглагдаж байна (1 утас = 1 бүртгэл).",
          };
        }
        return { available: true };
      }

      if (!isValidEmail(trimmed)) return { available: true };
      const lowerE = trimmed.toLowerCase();
      const canonicalE = canonicalizeEmail(lowerE);
      const conflict = localIdentities.some(
        (entry) =>
          entry.id !== state.user.id &&
          (entry.emailLower === lowerE || entry.canonicalEmail === canonicalE)
      );
      if (conflict) {
        return {
          available: false,
          reason:
            "Энэ и-мэйл (эсвэл +alias / цэгтэй хувилбар) өөр бүртгэлд ашиглагдаж байна. 1 хэрэглэгч 1 и-мэйл ашиглана.",
        };
      }
      return { available: true };
    },
    [isLiveSupabase, localIdentities, state.user.id]
  );

  const updateSponsorBanner = useCallback(
    async (cfg: SponsorBannerConfig): Promise<ActionResult> => {
      if (!isAdminAuthenticated) {
        return { ok: false, message: "Зөвхөн Админ эрхтэй." };
      }
      const bannerUrlCheck = inspectTaskUrlSafety(cfg.targetUrl, {
        allowRelative: true,
      });
      if (cfg.enabled && !bannerUrlCheck.ok) {
        return {
          ok: false,
          message:
            bannerUrlCheck.reasons[0] ??
            "Фишинг эсвэл сэжигтэй холбоос хориотой.",
        };
      }
      const cleanHref = sanitizeSafeHref(cfg.targetUrl);
      if (cfg.enabled && !cleanHref) {
        return {
          ok: false,
          message: "Холбоос зөвхөн /зам эсвэл https:// эхлэлтэй байна.",
        };
      }

      if (isLiveSupabase) {
        const resp = await fetch("/api/admin/data", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "update_sponsor_banner",
            payload: { ...cfg, targetUrl: cleanHref ?? "/advertise" },
          }),
        });
        if (!resp.ok) {
          return { ok: false, message: "Хадгалж чадсангүй." };
        }
        await loadSupabaseData();
        await loadLiveAdminData();
        return { ok: true, message: "Спонсор баннер шинэчлэгдлээ." };
      }

      updateState((prev) => ({
        ...prev,
        sponsorBanner: {
          ...cfg,
          targetUrl: cleanHref ?? "/advertise",
        },
      }));
      return { ok: true, message: "Спонсор баннер шинэчлэгдлээ." };
    },
    [
      isAdminAuthenticated,
      isLiveSupabase,
      loadLiveAdminData,
      loadSupabaseData,
      updateState,
    ]
  );

  const updateProfileSettings = useCallback(
    async (patch: {
      displayName?: string;
      hideName?: boolean;
      hidePoints?: boolean;
      ageGroup?: AgeGroup;
      occupation?: OccupationType;
      location?: LocationType;
    }): Promise<ActionResult> => {
      const blocked = requireAuthResult();
      if (blocked) return blocked;

      const nextName =
        patch.displayName !== undefined
          ? patch.displayName.trim().slice(0, 48)
          : state.user.displayName;
      if (nextName.length < 2) {
        return {
          ok: false,
          message: "Хэрэглэгчийн нэр дор хаяж 2 тэмдэгттэй байна.",
        };
      }

      if (isLiveSupabase) {
        const supabase = createSupabaseBrowserClient();
        if (!supabase) return { ok: false, message: "Холболтын алдаа." };
        const { error } = await supabase.rpc("update_my_profile_settings", {
          p_display_name: nextName,
          p_hide_name: patch.hideName ?? state.user.hideName,
          p_hide_points: patch.hidePoints ?? state.user.hidePoints,
          p_age_group: patch.ageGroup ?? state.user.ageGroup ?? "18-24",
          p_occupation:
            patch.occupation ?? state.user.occupation ?? "student_uni",
          p_location: patch.location ?? state.user.location ?? "ulaanbaatar",
        });
        if (error) {
          const msg = error.message || "";
          return {
            ok: false,
            message: msg.includes("30 хоногт")
              ? "Хүн ам зүйн мэдээллийг 30 хоногт 1 удаа өөрчлөх боломжтой."
              : msg.includes("USER_RESTRICTED")
                ? "Таны бүртгэл түр хязгаарлагдсан байна."
                : "Тохиргоо хадгалахад алдаа гарлаа.",
          };
        }
        await loadSupabaseData();
        return { ok: true, message: "Профайлын тохиргоо хадгалагдлаа." };
      }

      updateState((prev) => {
        const nextHideName =
          patch.hideName !== undefined ? patch.hideName : prev.user.hideName;
        const nextVisible = nextHideName
          ? maskHiddenName(nextName)
          : nextName;

        return {
          ...prev,
          user: {
            ...prev.user,
            displayName: nextName,
            hideName: nextHideName,
            hidePoints:
              patch.hidePoints !== undefined
                ? patch.hidePoints
                : prev.user.hidePoints,
            ageGroup: patch.ageGroup ?? prev.user.ageGroup,
            occupation: patch.occupation ?? prev.user.occupation,
            location: patch.location ?? prev.user.location,
          },
          submissions: prev.submissions.map((s) =>
            s.userId === prev.user.id ? { ...s, userName: nextVisible } : s
          ),
          redemptions: prev.redemptions.map((r) =>
            r.userId === prev.user.id ? { ...r, userName: nextVisible } : r
          ),
        };
      });
      return { ok: true, message: "Профайлын тохиргоо хадгалагдлаа." };
    },
    [
      isLiveSupabase,
      loadSupabaseData,
      requireAuthResult,
      state.user.ageGroup,
      state.user.displayName,
      state.user.hideName,
      state.user.hidePoints,
      state.user.location,
      state.user.occupation,
      updateState,
    ]
  );

  const updateSavedBankAccount = useCallback(
    async (
      input: {
        bankCode: CommercialBankCode;
        accountNumber: string;
        holderName: string;
      } | null
    ): Promise<ActionResult> => {
      const blocked = requireAuthResult();
      if (blocked) return blocked;

      let nextBank: SavedBankAccount | null = null;
      if (input !== null) {
        if (!isValidCommercialBankCode(input.bankCode)) {
          return { ok: false, message: "Арилжааны банкаа зөв сонгоно уу." };
        }
        const cleanAcct = normalizeBankAccountInput(input.accountNumber);
        if (!isValidCommercialAccountFormat(cleanAcct)) {
          return {
            ok: false,
            message:
              "IBAN дансны дугаар 16–20 тэмдэгттэй (MN...) зөв оруулна уу.",
          };
        }
        const cleanHolder = input.holderName
          .replace(/[\u0000-\u001F\u007F]/g, "")
          .trim()
          .slice(0, 80);
        if (cleanHolder.length < 2) {
          return {
            ok: false,
            message: "Данс эзэмшигчийн нэрийг зөв оруулна уу.",
          };
        }
        nextBank = {
          bankCode: input.bankCode,
          accountNumber: cleanAcct,
          holderName: cleanHolder,
          updatedAt: new Date().toISOString(),
        };
      }

      if (isLiveSupabase) {
        const supabase = createSupabaseBrowserClient();
        if (!supabase) return { ok: false, message: "Холболтын алдаа." };
        const { error } = await supabase.auth.updateUser({
          data: { saved_bank_account: nextBank },
        });
        if (error) {
          return {
            ok: false,
            message: "Банкны данс хадгалахад алдаа гарлаа.",
          };
        }
      }

      updateState((prev) => ({
        ...prev,
        user: {
          ...prev.user,
          savedBankAccount: nextBank,
        },
      }));

      return {
        ok: true,
        message: nextBank
          ? "Таталтын банкны данс амжилттай хадгалагдлаа."
          : "Хадгалсан банкны данс устгагдлаа.",
      };
    },
    [isLiveSupabase, requireAuthResult, updateState]
  );

  const toggleHidePoints = useCallback(() => {
    if (!isAuthenticated) return;
    const nextVal = !state.user.hidePoints;
    if (isLiveSupabase) {
      const supabase = createSupabaseBrowserClient();
      if (supabase) {
        void supabase
          .rpc("update_my_profile_settings", {
            p_display_name: state.user.displayName,
            p_hide_name: state.user.hideName,
            p_hide_points: nextVal,
            p_age_group: state.user.ageGroup ?? "18-24",
            p_occupation: state.user.occupation ?? "student_uni",
            p_location: state.user.location ?? "ulaanbaatar",
          })
          .then(() => loadSupabaseData());
      }
      return;
    }

    updateState((prev) => ({
      ...prev,
      user: {
        ...prev.user,
        hidePoints: !prev.user.hidePoints,
      },
    }));
  }, [
    isAuthenticated,
    isLiveSupabase,
    loadSupabaseData,
    state.user.ageGroup,
    state.user.displayName,
    state.user.hideName,
    state.user.hidePoints,
    state.user.location,
    state.user.occupation,
    updateState,
  ]);

  const loginAdmin = useCallback(
    async (input: {
      email: string;
      password: string;
      totpCode?: string;
      turnstileToken?: string;
    }): Promise<ActionResult> => {
      try {
        const resp = await fetch("/api/admin/session", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(input),
        });
        const data = (await resp.json()) as {
          ok?: boolean;
          isAdmin?: boolean;
          error?: string;
        };
        if (!resp.ok || !data.ok) {
          return {
            ok: false,
            message: data.error ?? "Нэвтрэх и-мэйл эсвэл нууц үг буруу байна.",
          };
        }
        setIsAdminAuthenticated(true);
        setAdminAuthChecked(true);
        return { ok: true, message: "Амжилттай нэвтэрлээ." };
      } catch {
        return { ok: false, message: "Сервертэй холбогдож чадсангүй." };
      }
    },
    []
  );

  const logoutAdmin = useCallback(async () => {
    try {
      await fetch("/api/admin/session", {
        method: "DELETE",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
    } catch {
      // Clear local auth flag regardless
    }
    setIsAdminAuthenticated(false);
  }, []);

  const registerAccount = useCallback(
    async (input: {
      username: string;
      displayName?: string;
      email: string;
      phone: string;
      password: string;
      ageGroup: AgeGroup;
      occupation: OccupationType;
      location: LocationType;
      referralCode?: string;
      acceptedTerms?: boolean;
      turnstileToken?: string;
    }): Promise<ActionResult> => {
      const cleanUsername = input.username.trim().toLowerCase();
      const cleanName = (input.displayName?.trim() || cleanUsername).slice(0, 48);
      const cleanEmail = input.email.trim().toLowerCase();
      const cleanPhone = normalizePhone(input.phone);
      const rawRef = input.referralCode?.trim().toUpperCase() ?? "";
      const storedRef =
        window.localStorage.getItem(PENDING_REF_KEY)?.trim().toUpperCase() ??
        "";
      const finalRef = SAFE_CODE_RE.test(rawRef)
        ? rawRef
        : SAFE_CODE_RE.test(storedRef)
          ? storedRef
          : "";

      if (!isValidUsername(cleanUsername)) {
        return {
          ok: false,
          message:
            "Нэвтрэх нэр 3–24 тэмдэгттэй (a-z, 0-9, _, ., -) байх ёстой.",
        };
      }
      if (cleanName.length < 2) {
        return {
          ok: false,
          message: "Хэрэглэгчийн нэр дор хаяж 2 тэмдэгттэй байна.",
        };
      }
      if (!isValidEmail(cleanEmail)) {
        return { ok: false, message: "Зөв и-мэйл хаяг оруулна уу." };
      }
      if (!isValidMongolianPhone(cleanPhone)) {
        return {
          ok: false,
          message: "Зөв 8 оронтой утасны дугаар оруулна уу.",
        };
      }
      if (input.password.length < 8) {
        return {
          ok: false,
          message: "Нууц үг хамгийн багадаа 8 тэмдэгт байх ёстой.",
        };
      }

      if (isLiveSupabase) {
        const resp = await fetch("/api/auth/register", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            username: cleanUsername,
            displayName: cleanName,
            email: cleanEmail,
            phone: cleanPhone,
            password: input.password,
            ageGroup: input.ageGroup,
            occupation: input.occupation,
            location: input.location,
            referralCode: finalRef || undefined,
            acceptedTerms: input.acceptedTerms === true,
            turnstileToken: input.turnstileToken,
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          hasSession?: boolean;
          error?: string;
        };
        if (!resp.ok || !data.ok) {
          return {
            ok: false,
            message: data.error ?? "Бүртгэл үүсгэхэд алдаа гарлаа.",
          };
        }
        try {
          window.localStorage.removeItem(PENDING_REF_KEY);
        } catch {
          // Ignore storage warnings
        }
        if (data.hasSession) {
          await loadSupabaseData();
          return { ok: true, message: "Бүртгэл амжилттай үүслээ!" };
        }
        return {
          ok: true,
          message:
            "Бүртгэл үүслээ! И-мэйл хаяг руу тань баталгаажуулах холбоос илгээгдлээ.",
        };
      }

      // Local Preview registration with strict 1-email (canonical), 1-phone & unique username check
      const accounts = readLocalAccounts();
      const identities = buildLocalIdentityDirectory();
      const canonicalNewEmail = canonicalizeEmail(cleanEmail);
      if (
        accounts[cleanEmail] ||
        identities.some(
          (entry) =>
            entry.emailLower === cleanEmail ||
            entry.canonicalEmail === canonicalNewEmail
        )
      ) {
        return {
          ok: false,
          message:
            "Энэ и-мэйл хаяг аль хэдийн бүртгэлтэй байна (1 хэрэглэгч 1 и-мэйл ашиглана).",
        };
      }
      if (
        identities.some(
          (entry) =>
            entry.phoneNormalized && entry.phoneNormalized === cleanPhone
        )
      ) {
        return {
          ok: false,
          message:
            "Энэ утасны дугаар аль хэдийн бүртгэлтэй байна (1 утас = 1 бүртгэл).",
        };
      }
      const usernameTaken = identities.some(
        (entry) => entry.usernameLower === cleanUsername
      );
      if (usernameTaken) {
        return {
          ok: false,
          message: "Энэ нэвтрэх нэр аль хэдийн бүртгэлтэй байна.",
        };
      }

      const { saltHex, hashHex } = await hashLocalPassword(input.password);
      const boundInviterCode = finalRef ? findLocalReferrerCode(finalRef) : null;
      const newProfile: UserProfile = {
        id: uid("usr"),
        username: cleanUsername,
        displayName: cleanName,
        email: cleanEmail,
        phone: cleanPhone,
        role: "user",
        pointsBalance: 0,
        trustScore: 100,
        hiddenRankScore: 0,
        referralCode: generateLocalReferralCode(),
        referredByCode: boundInviterCode,
        referralEarnedPoints: 0,
        lastCheckinDate: null,
        checkinStreak: 0,
        completedSurveysCount: 0,
        hideName: false,
        hidePoints: false,
        ageGroup: input.ageGroup,
        occupation: input.occupation,
        location: input.location,
      };

      accounts[cleanEmail] = {
        user: newProfile,
        saltHex,
        hashHex,
        submissions: [],
        ledger: [],
        redemptions: [],
      };
      writeLocalAccounts(accounts);
      window.localStorage.setItem(AUTH_MODE_KEY, `account:${cleanEmail}`);
      window.localStorage.removeItem(PENDING_REF_KEY);

      setIsAuthenticated(true);
      setState((prev) => ({
        ...prev,
        user: newProfile,
        submissions: [],
        ledger: [],
        redemptions: [],
      }));
      refreshLocalPeers(newProfile.id);

      return {
        ok: true,
        message: "Шинэ бүртгэл амжилттай үүслээ! Тавтай морил.",
      };
    },
    [isLiveSupabase, loadSupabaseData, refreshLocalPeers]
  );

  const signInWithIdentifier = useCallback(
    async (identifier: string, password: string): Promise<ActionResult> => {
      const cleanId = identifier.trim().toLowerCase();
      if (!cleanId || !password) {
        return {
          ok: false,
          message: "Нэвтрэх нэр эсвэл и-мэйл, нууц үгээ оруулна уу.",
        };
      }

      if (isLiveSupabase) {
        const supabase = createSupabaseBrowserClient();
        if (!supabase) return { ok: false, message: "Холболтын алдаа." };

        if (cleanId.includes("@")) {
          const { error } = await supabase.auth.signInWithPassword({
            email: cleanId,
            password,
          });
          if (error) {
            if (/email\s+not\s+confirmed/i.test(String(error.message ?? ""))) {
              return {
                ok: false,
                code: "EMAIL_NOT_CONFIRMED",
                email: cleanId,
                message: "И-мэйл хаягаа баталгаажуулсны дараа нэвтэрнэ үү.",
              };
            }
            return {
              ok: false,
              message: "И-мэйл хаяг эсвэл нууц үг буруу байна.",
            };
          }
        } else {
          const resp = await fetch("/api/auth/username-login", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ identifier: cleanId, password }),
          });
          if (!resp.ok) {
            const data = (await resp.json().catch(() => ({}))) as {
              error?: string;
              code?: string;
              email?: string;
            };
            return {
              ok: false,
              code: data.code,
              email: data.email,
              message: data.error ?? "Нэвтрэх нэр эсвэл нууц үг буруу байна.",
            };
          }
        }

        await loadSupabaseData();
        return { ok: true, message: "Амжилттай нэвтэрлээ!" };
      }

      const accounts = readLocalAccounts();
      let matchedEmail: string | null = null;
      let record = accounts[cleanId];
      if (record) {
        matchedEmail = cleanId;
      } else if (cleanId.includes("@")) {
        const canonicalTarget = canonicalizeEmail(cleanId);
        for (const [emailKey, acc] of Object.entries(accounts)) {
          if (canonicalizeEmail(emailKey) === canonicalTarget) {
            matchedEmail = emailKey;
            record = acc;
            break;
          }
        }
      } else {
        for (const [emailKey, acc] of Object.entries(accounts)) {
          if (acc?.user?.username?.toLowerCase() === cleanId) {
            matchedEmail = emailKey;
            record = acc;
            break;
          }
        }
      }

      if (!record || !matchedEmail) {
        return {
          ok: false,
          message: "Нэвтрэх нэр/И-мэйл эсвэл нууц үг буруу байна.",
        };
      }

      const valid = await verifyLocalPassword(
        password,
        record.saltHex,
        record.hashHex
      );
      if (!valid) {
        return {
          ok: false,
          message: "Нэвтрэх нэр/И-мэйл эсвэл нууц үг буруу байна.",
        };
      }

      const loadedUser = sanitizeStoredUser(record.user);
      window.localStorage.setItem(AUTH_MODE_KEY, `account:${matchedEmail}`);
      setIsAuthenticated(true);
      setState((prev) => ({
        ...prev,
        user: loadedUser,
        submissions: (record.submissions ?? []).map((s) => ({
          ...s,
          proofImageDataUrl: sanitizeImageDataUrl(s.proofImageDataUrl),
        })),
        ledger: record.ledger ?? [],
        redemptions: record.redemptions ?? [],
      }));
      refreshLocalPeers(loadedUser.id);

      return { ok: true, message: "Амжилттай нэвтэрлээ!" };
    },
    [isLiveSupabase, loadSupabaseData, refreshLocalPeers]
  );

  const signInDemoAccount = useCallback(async (): Promise<ActionResult> => {
    if (isLiveSupabase) {
      return { ok: false, message: "Зөвхөн туршилтын горимд ажиллана." };
    }
    window.localStorage.setItem(AUTH_MODE_KEY, "demo");
    const rawShared = window.localStorage.getItem(STORAGE_KEY);
    const parsedShared = rawShared
      ? safeJsonParse<Partial<AppState>>(rawShared)
      : null;
    const demoUser = sanitizeStoredUser(parsedShared?.user);
    setIsAuthenticated(true);
    setState((prev) => ({
      ...prev,
      user: demoUser,
      submissions: (parsedShared?.submissions ?? INITIAL_SUBMISSIONS).map(
        (s) => ({
          ...s,
          proofImageDataUrl: sanitizeImageDataUrl(s.proofImageDataUrl),
        })
      ),
      ledger: parsedShared?.ledger ?? INITIAL_LEDGER,
      redemptions: parsedShared?.redemptions ?? INITIAL_REDEMPTIONS,
    }));
    refreshLocalPeers(demoUser.id);
    return { ok: true, message: "Туршилтын бүртгэлээр амжилттай нэвтэрлээ." };
  }, [isLiveSupabase, refreshLocalPeers]);

  const signInWithGoogle = useCallback(async (): Promise<ActionResult> => {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      return {
        ok: false,
        message: "Google нэвтрэлт зөвхөн Supabase холбогдсон үед идэвхжинэ.",
      };
    }
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    });
    if (error) {
      return { ok: false, message: "Google нэвтрэлт эхлүүлж чадсангүй." };
    }
    return { ok: true, message: "Google хуудас руу шилжиж байна..." };
  }, []);

  const completeGoogleOnboarding = useCallback(
    async (input: {
      username: string;
      password: string;
      phone: string;
      ageGroup: AgeGroup;
      occupation: OccupationType;
      location: LocationType;
      referralCode?: string;
      acceptedTerms: boolean;
    }): Promise<ActionResult> => {
      if (!isLiveSupabase) {
        setNeedsOnboarding(false);
        return { ok: true, message: "Бүртгэл амжилттай баталгаажлаа!" };
      }
      try {
        const resp = await fetch("/api/auth/complete-onboarding", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(input),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
        };
        if (!resp.ok || !data.ok) {
          return {
            ok: false,
            message:
              data.error ?? "Бүртгэл хадгалахад алдаа гарлаа. Дахин оролдоно уу.",
          };
        }
        try {
          window.localStorage.removeItem(PENDING_REF_KEY);
        } catch {
          // Ignore storage warnings
        }
        setNeedsOnboarding(false);
        await loadSupabaseData();
        return {
          ok: true,
          message: "Бүртгэл амжилттай баталгаажлаа! Тавтай морил.",
        };
      } catch {
        return {
          ok: false,
          message: "Сервертэй холбогдож чадсангүй. Дахин оролдоно уу.",
        };
      }
    },
    [isLiveSupabase, loadSupabaseData]
  );

  const requestPasswordReset = useCallback(
    async (
      email: string,
      newLocalPassword?: string
    ): Promise<ActionResult> => {
      const cleanEmail = email.trim().toLowerCase();
      if (!isValidEmail(cleanEmail)) {
        return { ok: false, message: "Зөв и-мэйл хаяг оруулна уу." };
      }

      if (isLiveSupabase) {
        try {
          const resp = await fetch("/api/auth/forgot-password", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: cleanEmail }),
          });
          const data = (await resp.json().catch(() => ({}))) as {
            ok?: boolean;
            message?: string;
            error?: string;
          };
          if (!resp.ok || !data.ok) {
            return {
              ok: false,
              message: data.error ?? "Хүсэлт илгээж чадсангүй.",
            };
          }
          return {
            ok: true,
            message:
              data.message ?? "Нууц үг сэргээх холбоос илгээгдлээ.",
          };
        } catch {
          return { ok: false, message: "Сүлжээний алдаа гарлаа." };
        }
      }

      const nextPass = newLocalPassword ?? "";
      if (nextPass.length < 8) {
        return {
          ok: false,
          message: "Шинэ нууц үг хамгийн багадаа 8 тэмдэгт байх ёстой.",
        };
      }

      const accounts = readLocalAccounts();
      const record = accounts[cleanEmail];
      if (!record) {
        return {
          ok: false,
          message: "Энэ и-мэйл хаягаар бүртгэл олдсонгүй.",
        };
      }

      const { saltHex, hashHex } = await hashLocalPassword(nextPass);
      accounts[cleanEmail] = { ...record, saltHex, hashHex };
      writeLocalAccounts(accounts);
      return {
        ok: true,
        message:
          "Нууц үг амжилттай шинэчлэгдлээ! Одоо шинэ нууц үгээрээ нэвтэрнэ үү.",
      };
    },
    [isLiveSupabase]
  );

  const verifyActiveLocalPassword = useCallback(
    async (currentPassword: string): Promise<ActionResult> => {
      if (!currentPassword) {
        return { ok: false, message: "Хуучин нууц үгээ оруулна уу." };
      }

      const accounts = readLocalAccounts();
      const emailKey = state.user.email.trim().toLowerCase();
      const record =
        accounts[emailKey] ??
        Object.values(accounts).find((acc) => acc?.user?.id === state.user.id);

      if (record?.saltHex && record?.hashHex) {
        const valid = await verifyLocalPassword(
          currentPassword,
          record.saltHex,
          record.hashHex
        );
        return valid
          ? { ok: true, message: "" }
          : { ok: false, message: "Хуучин нууц үг буруу байна." };
      }

      if (state.user.id === INITIAL_USER.id) {
        if (currentPassword.length !== DEMO_DEFAULT_PASSWORD.length) {
          return { ok: false, message: "Хуучин нууц үг буруу байна." };
        }
        let diff = 0;
        for (let i = 0; i < DEMO_DEFAULT_PASSWORD.length; i++) {
          diff |=
            currentPassword.charCodeAt(i) ^
            DEMO_DEFAULT_PASSWORD.charCodeAt(i);
        }
        return diff === 0
          ? { ok: true, message: "" }
          : { ok: false, message: "Хуучин нууц үг буруу байна." };
      }

      return { ok: false, message: "Хуучин нууц үг буруу байна." };
    },
    [state.user.email, state.user.id]
  );

  const completePasswordRecovery = useCallback(
    async (newPassword: string): Promise<ActionResult> => {
      if (!isAuthenticated) {
        return { ok: false, message: "Сэргээх холбоос хүчингүй байна." };
      }
      if (newPassword.length < 8) {
        return {
          ok: false,
          message: "Шинэ нууц үг хамгийн багадаа 8 тэмдэгт байх ёстой.",
        };
      }
      try {
        const resp = await fetch("/api/auth/reset-complete", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ newPassword }),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          message?: string;
          error?: string;
        };
        if (!resp.ok || !data.ok) {
          return {
            ok: false,
            message:
              data.error ?? "Нууц үг шинэчлэхэд алдаа гарлаа. Дахин оролдоно уу.",
          };
        }
        return {
          ok: true,
          message: data.message ?? "Шинэ нууц үг амжилттай хадгалагдлаа.",
        };
      } catch {
        return { ok: false, message: "Сервертэй холбогдож чадсангүй." };
      }
    },
    [isAuthenticated]
  );

  const updatePassword = useCallback(
    async (
      currentPassword: string,
      newPassword: string
    ): Promise<ActionResult> => {
      if (!isAuthenticated) {
        return { ok: false, message: "Эхлээд нэвтэрсэн байх шаардлагатай." };
      }
      if (!currentPassword) {
        return { ok: false, message: "Хуучин нууц үгээ оруулна уу." };
      }
      if (newPassword.length < 8) {
        return {
          ok: false,
          message: "Шинэ нууц үг хамгийн багадаа 8 тэмдэгт байх ёстой.",
        };
      }
      if (newPassword === currentPassword) {
        return {
          ok: false,
          message: "Шинэ нууц үг хуучин нууц үгээс өөр байх ёстой.",
        };
      }

      if (isLiveSupabase) {
        const resp = await fetch("/api/auth/account", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "update_password",
            currentPassword,
            newPassword,
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
        };
        if (!resp.ok || !data.ok) {
          return {
            ok: false,
            message: data.error ?? "Нууц үг шинэчлэхэд алдаа гарлаа.",
          };
        }
        return { ok: true, message: "Нууц үг амжилттай солигдлоо." };
      }

      const verified = await verifyActiveLocalPassword(currentPassword);
      if (!verified.ok) return verified;

      const cleanEmail = state.user.email.trim().toLowerCase();
      if (!cleanEmail) {
        return { ok: false, message: "Бүртгэлийн и-мэйл хаяг олдсонгүй." };
      }

      const accounts = readLocalAccounts();
      const { saltHex, hashHex } = await hashLocalPassword(newPassword);
      const existing =
        accounts[cleanEmail] ??
        Object.values(accounts).find((acc) => acc?.user?.id === state.user.id);
      accounts[cleanEmail] = {
        user: { ...state.user, role: "user" },
        saltHex,
        hashHex,
        submissions: existing?.submissions ?? state.submissions,
        ledger: existing?.ledger ?? state.ledger,
        redemptions: existing?.redemptions ?? state.redemptions,
      };
      writeLocalAccounts(accounts);
      refreshLocalPeers(state.user.id);
      return { ok: true, message: "Нууц үг амжилттай солигдлоо." };
    },
    [
      isAuthenticated,
      isLiveSupabase,
      refreshLocalPeers,
      state.ledger,
      state.redemptions,
      state.submissions,
      state.user,
      verifyActiveLocalPassword,
    ]
  );

  const updateEmail = useCallback(
    async (
      newEmail: string,
      currentPassword: string
    ): Promise<ActionResult> => {
      if (!isAuthenticated) {
        return { ok: false, message: "Эхлээд нэвтэрсэн байх шаардлагатай." };
      }
      if (!currentPassword) {
        return { ok: false, message: "Хуучин нууц үгээ оруулна уу." };
      }
      const cleanNext = newEmail.trim().toLowerCase();
      if (!isValidEmail(cleanNext)) {
        return { ok: false, message: "Зөв и-мэйл хаяг оруулна уу." };
      }
      const oldEmail = state.user.email.trim().toLowerCase();
      if (cleanNext === oldEmail) {
        return { ok: false, message: "Шинэ и-мэйл хаяг одоогийнхтой ижил байна." };
      }

      if (isLiveSupabase) {
        const resp = await fetch("/api/auth/account", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "update_email",
            newEmail: cleanNext,
            currentPassword,
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          message?: string;
        };
        if (!resp.ok || !data.ok) {
          return {
            ok: false,
            message: data.error ?? "И-мэйл хаяг солиход алдаа гарлаа.",
          };
        }
        await loadSupabaseData();
        return {
          ok: true,
          message:
            data.message ??
            "Шинэ и-мэйл хаяг руу баталгаажуулах холбоос илгээгдлээ.",
        };
      }

      const verified = await verifyActiveLocalPassword(currentPassword);
      if (!verified.ok) return verified;

      const accounts = readLocalAccounts();
      const identities = buildLocalIdentityDirectory();
      const nextCanonical = canonicalizeEmail(cleanNext);
      const emailTaken = identities.some(
        (entry) =>
          entry.id !== state.user.id &&
          (entry.emailLower === cleanNext ||
            entry.canonicalEmail === nextCanonical)
      );
      if (accounts[cleanNext] || emailTaken) {
        return {
          ok: false,
          message:
            "Энэ и-мэйл хаяг аль хэдийн өөр бүртгэлд ашиглагдаж байна (1 хэрэглэгч 1 и-мэйл).",
        };
      }

      const authMode = window.localStorage.getItem(AUTH_MODE_KEY) ?? "logged_out";
      const matchedEntry =
        accounts[oldEmail]
          ? ([oldEmail, accounts[oldEmail]] as const)
          : Object.entries(accounts).find(
              ([, acc]) => acc?.user?.id === state.user.id
            );

      if (matchedEntry) {
        const [oldKey, oldRecord] = matchedEntry;
        delete accounts[oldKey];
        accounts[cleanNext] = {
          ...oldRecord,
          user: { ...oldRecord.user, email: cleanNext, role: "user" },
        };
        writeLocalAccounts(accounts);
        if (authMode.startsWith("account:")) {
          window.localStorage.setItem(AUTH_MODE_KEY, `account:${cleanNext}`);
        }
      }

      updateState((prev) => ({
        ...prev,
        user: { ...prev.user, email: cleanNext },
      }));
      refreshLocalPeers(state.user.id);
      return { ok: true, message: "И-мэйл хаяг амжилттай шинэчлэгдлээ." };
    },
    [
      isAuthenticated,
      isLiveSupabase,
      loadSupabaseData,
      refreshLocalPeers,
      state.user.email,
      state.user.id,
      updateState,
      verifyActiveLocalPassword,
    ]
  );

  const updateUsername = useCallback(
    async (
      newUsername: string,
      currentPassword: string
    ): Promise<ActionResult> => {
      if (!isAuthenticated) {
        return { ok: false, message: "Эхлээд нэвтэрсэн байх шаардлагатай." };
      }
      if (!currentPassword) {
        return { ok: false, message: "Хуучин нууц үгээ оруулна уу." };
      }
      const cleanUsername = newUsername.trim().toLowerCase();
      if (!isValidUsername(cleanUsername)) {
        return {
          ok: false,
          message:
            "Нэвтрэх нэр 3–24 тэмдэгттэй (a-z, 0-9, _, ., -) байх ёстой.",
        };
      }
      if (cleanUsername === state.user.username.toLowerCase()) {
        return { ok: false, message: "Шинэ нэвтрэх нэр одоогийнхтой ижил байна." };
      }

      if (isLiveSupabase) {
        const resp = await fetch("/api/auth/account", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "update_username",
            newUsername: cleanUsername,
            currentPassword,
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
        };
        if (!resp.ok || !data.ok) {
          return {
            ok: false,
            message: data.error ?? "Нэвтрэх нэр солиход алдаа гарлаа.",
          };
        }
        await loadSupabaseData();
        return { ok: true, message: "Нэвтрэх нэр амжилттай солигдлоо." };
      }

      const verified = await verifyActiveLocalPassword(currentPassword);
      if (!verified.ok) return verified;

      const identities = buildLocalIdentityDirectory();
      const taken = identities.some(
        (entry) =>
          entry.id !== state.user.id && entry.usernameLower === cleanUsername
      );
      if (taken) {
        return {
          ok: false,
          message: "Энэ нэвтрэх нэр аль хэдийн бүртгэлтэй байна.",
        };
      }

      const accounts = readLocalAccounts();
      const emailKey = state.user.email.trim().toLowerCase();
      const matchedEntry =
        accounts[emailKey]
          ? ([emailKey, accounts[emailKey]] as const)
          : Object.entries(accounts).find(
              ([, acc]) => acc?.user?.id === state.user.id
            );
      if (matchedEntry) {
        const [k, rec] = matchedEntry;
        accounts[k] = {
          ...rec,
          user: { ...rec.user, username: cleanUsername, role: "user" },
        };
        writeLocalAccounts(accounts);
      }

      updateState((prev) => ({
        ...prev,
        user: { ...prev.user, username: cleanUsername },
      }));
      refreshLocalPeers(state.user.id);
      return { ok: true, message: "Нэвтрэх нэр амжилттай солигдлоо." };
    },
    [
      isAuthenticated,
      isLiveSupabase,
      loadSupabaseData,
      refreshLocalPeers,
      state.user.email,
      state.user.id,
      state.user.username,
      updateState,
      verifyActiveLocalPassword,
    ]
  );

  const updateAccountCredentials = useCallback(
    async (input: {
      currentPassword: string;
      newUsername?: string;
      newEmail?: string;
      newPhone?: string;
      newPassword?: string;
    }): Promise<ActionResult> => {
      if (!isAuthenticated) {
        return { ok: false, message: "Эхлээд нэвтэрсэн байх шаардлагатай." };
      }
      if (!input.currentPassword) {
        return { ok: false, message: "Хуучин нууц үгээ оруулна уу." };
      }

      const cleanNextUsername =
        input.newUsername !== undefined
          ? input.newUsername.trim().toLowerCase()
          : undefined;
      const usernameChanged = Boolean(
        cleanNextUsername &&
          cleanNextUsername !== state.user.username.toLowerCase()
      );

      const cleanNextEmail =
        input.newEmail !== undefined
          ? input.newEmail.trim().toLowerCase()
          : undefined;
      const oldEmail = state.user.email.trim().toLowerCase();
      const emailChanged = Boolean(
        cleanNextEmail && cleanNextEmail !== oldEmail
      );

      const cleanNextPhone =
        input.newPhone !== undefined && input.newPhone.trim()
          ? normalizePhone(input.newPhone)
          : undefined;
      const oldPhone = normalizePhone(state.user.phone ?? "");
      const phoneChanged = Boolean(
        cleanNextPhone && cleanNextPhone !== oldPhone
      );

      const nextPassword = input.newPassword ?? "";
      const passwordChanged = nextPassword.length > 0;

      if (!usernameChanged && !emailChanged && !phoneChanged && !passwordChanged) {
        return {
          ok: false,
          message:
            "Өөрчлөх мэдээллээ оруулна уу (нэвтрэх нэр, и-мэйл, утас эсвэл шинэ нууц үг).",
        };
      }

      if (usernameChanged && !isValidUsername(cleanNextUsername!)) {
        return {
          ok: false,
          message:
            "Нэвтрэх нэр 3–24 тэмдэгттэй (a-z, 0-9, _, ., -) байх ёстой.",
        };
      }
      if (emailChanged && !isValidEmail(cleanNextEmail!)) {
        return { ok: false, message: "Зөв и-мэйл хаяг оруулна уу." };
      }
      if (phoneChanged && !isValidMongolianPhone(cleanNextPhone!)) {
        return {
          ok: false,
          message: "Зөв 8 оронтой утасны дугаар оруулна уу.",
        };
      }
      if (passwordChanged) {
        if (nextPassword.length < 8) {
          return {
            ok: false,
            message: "Шинэ нууц үг хамгийн багадаа 8 тэмдэгт байх ёстой.",
          };
        }
        if (nextPassword === input.currentPassword) {
          return {
            ok: false,
            message: "Шинэ нууц үг хуучин нууц үгээс өөр байх ёстой.",
          };
        }
      }

      if (isLiveSupabase) {
        const resp = await fetch("/api/auth/account", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "update_credentials",
            currentPassword: input.currentPassword,
            newUsername: usernameChanged ? cleanNextUsername : undefined,
            newEmail: emailChanged ? cleanNextEmail : undefined,
            newPhone: phoneChanged ? cleanNextPhone : undefined,
            newPassword: passwordChanged ? nextPassword : undefined,
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          message?: string;
        };
        if (!resp.ok || !data.ok) {
          return {
            ok: false,
            message: data.error ?? "Мэдээлэл шинэчлэхэд алдаа гарлаа.",
          };
        }
        await loadSupabaseData();
        return {
          ok: true,
          message:
            data.message ?? "Бүртгэлийн мэдээлэл амжилттай шинэчлэгдлээ.",
        };
      }

      const verified = await verifyActiveLocalPassword(input.currentPassword);
      if (!verified.ok) return verified;

      const identities = buildLocalIdentityDirectory();
      if (
        usernameChanged &&
        identities.some(
          (entry) =>
            entry.id !== state.user.id &&
            entry.usernameLower === cleanNextUsername
        )
      ) {
        return {
          ok: false,
          message: "Энэ нэвтрэх нэр аль хэдийн бүртгэлтэй байна.",
        };
      }

      if (
        phoneChanged &&
        identities.some(
          (entry) =>
            entry.id !== state.user.id &&
            entry.phoneNormalized &&
            entry.phoneNormalized === cleanNextPhone
        )
      ) {
        return {
          ok: false,
          message:
            "Энэ утасны дугаар аль хэдийн өөр бүртгэлд ашиглагдаж байна (1 утас = 1 бүртгэл).",
        };
      }

      const accounts = readLocalAccounts();
      if (emailChanged) {
        const nextCanonical = canonicalizeEmail(cleanNextEmail!);
        const emailTaken =
          Boolean(accounts[cleanNextEmail!]) ||
          identities.some(
            (entry) =>
              entry.id !== state.user.id &&
              (entry.emailLower === cleanNextEmail ||
                entry.canonicalEmail === nextCanonical)
          );
        if (emailTaken) {
          return {
            ok: false,
            message:
              "Энэ и-мэйл хаяг аль хэдийн өөр бүртгэлд ашиглагдаж байна (1 хэрэглэгч 1 и-мэйл).",
          };
        }
      }

      const finalUsername = usernameChanged
        ? cleanNextUsername!
        : state.user.username;
      const finalEmail = emailChanged ? cleanNextEmail! : oldEmail;
      const finalPhone = phoneChanged ? cleanNextPhone! : state.user.phone;

      const authMode = window.localStorage.getItem(AUTH_MODE_KEY) ?? "logged_out";
      const matchedEntry = accounts[oldEmail]
        ? ([oldEmail, accounts[oldEmail]] as const)
        : Object.entries(accounts).find(
            ([, acc]) => acc?.user?.id === state.user.id
          );

      if (passwordChanged || matchedEntry) {
        const creds = passwordChanged
          ? await hashLocalPassword(nextPassword)
          : {
              saltHex: matchedEntry![1].saltHex,
              hashHex: matchedEntry![1].hashHex,
            };

        if (matchedEntry && matchedEntry[0] !== finalEmail) {
          delete accounts[matchedEntry[0]];
        }

        const existingRec = matchedEntry?.[1];
        accounts[finalEmail] = {
          user: {
            ...state.user,
            username: finalUsername,
            email: finalEmail,
            phone: finalPhone,
            role: "user",
          },
          saltHex: creds.saltHex,
          hashHex: creds.hashHex,
          submissions: existingRec?.submissions ?? state.submissions,
          ledger: existingRec?.ledger ?? state.ledger,
          redemptions: existingRec?.redemptions ?? state.redemptions,
        };
        writeLocalAccounts(accounts);
        if (authMode.startsWith("account:")) {
          window.localStorage.setItem(AUTH_MODE_KEY, `account:${finalEmail}`);
        }
      }

      updateState((prev) => ({
        ...prev,
        user: {
          ...prev.user,
          username: finalUsername,
          email: finalEmail,
          phone: finalPhone,
        },
      }));
      refreshLocalPeers(state.user.id);
      return {
        ok: true,
        message: "Бүртгэлийн мэдээлэл амжилттай шинэчлэгдлээ.",
      };
    },
    [
      isAuthenticated,
      isLiveSupabase,
      loadSupabaseData,
      refreshLocalPeers,
      state.ledger,
      state.redemptions,
      state.submissions,
      state.user,
      updateState,
      verifyActiveLocalPassword,
    ]
  );

  const deleteMyAccount = useCallback(
    async (currentPassword: string): Promise<ActionResult> => {
      if (!isAuthenticated) {
        return { ok: false, message: "Нэвтэрсэн байх шаардлагатай." };
      }
      if (!currentPassword) {
        return { ok: false, message: "Хуучин нууц үгээ оруулна уу." };
      }

      if (isLiveSupabase) {
        try {
          const resp = await fetch("/api/auth/account", {
            method: "DELETE",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ currentPassword }),
          });
          const data = (await resp.json().catch(() => ({}))) as {
            ok?: boolean;
            error?: string;
          };
          if (!resp.ok || !data.ok) {
            return {
              ok: false,
              message: data.error ?? "Бүртгэл устгахад алдаа гарлаа.",
            };
          }
        } catch {
          return { ok: false, message: "Сервертэй холбогдож чадсангүй." };
        }
        setIsAuthenticated(false);
        setNeedsOnboarding(false);
        setRemoteReferralCount(0);
        setState((prev) => ({
          ...prev,
          user: GUEST_USER,
          submissions: [],
          ledger: [],
          redemptions: [],
          advertiserOrders: [],
          creatorRequests: [],
          supportTickets: [],
        }));
        return { ok: true, message: "Таны бүртгэл бүрмөсөн устгагдлаа." };
      }

      const verified = await verifyActiveLocalPassword(currentPassword);
      if (!verified.ok) return verified;

      const authMode = window.localStorage.getItem(AUTH_MODE_KEY) ?? "logged_out";
      const accounts = readLocalAccounts();
      let changedAccs = false;
      if (authMode.startsWith("account:")) {
        const emailKey = authMode.slice("account:".length);
        if (accounts[emailKey]) {
          delete accounts[emailKey];
          changedAccs = true;
        }
      } else {
        for (const [k, acc] of Object.entries(accounts)) {
          if (acc?.user?.id === state.user.id) {
            delete accounts[k];
            changedAccs = true;
          }
        }
        window.localStorage.removeItem(STORAGE_KEY);
      }
      if (changedAccs) {
        writeLocalAccounts(accounts);
      }
      window.localStorage.setItem(AUTH_MODE_KEY, "logged_out");
      setIsAuthenticated(false);
      setState((prev) => ({
        ...prev,
        user: GUEST_USER,
        submissions: [],
        ledger: [],
        redemptions: [],
      }));
      refreshLocalPeers("guest");
      return { ok: true, message: "Таны бүртгэл бүрмөсөн устгагдлаа." };
    },
    [
      isAuthenticated,
      isLiveSupabase,
      refreshLocalPeers,
      state.user.id,
      verifyActiveLocalPassword,
    ]
  );

  const signOut = useCallback(async () => {
    if (isLiveSupabase) {
      const supabase = createSupabaseBrowserClient();
      if (supabase) {
        await supabase.auth.signOut();
      }
      setIsAuthenticated(false);
      setNeedsOnboarding(false);
      setRemoteReferralCount(0);
      setState((prev) => ({
        ...prev,
        user: GUEST_USER,
        submissions: [],
        ledger: [],
        redemptions: [],
        advertiserOrders: [],
        creatorRequests: [],
        supportTickets: [],
      }));
      return;
    }

    try {
      window.localStorage.setItem(AUTH_MODE_KEY, "logged_out");
    } catch {
      // Ignore storage errors
    }
    setIsAuthenticated(false);
    setNeedsOnboarding(false);
    setRemoteReferralCount(0);
    setState((prev) => ({
      ...prev,
      user: GUEST_USER,
      submissions: [],
      ledger: [],
      redemptions: [],
      advertiserOrders: [],
      creatorRequests: [],
      supportTickets: [],
    }));
    refreshLocalPeers("guest");
  }, [isLiveSupabase, refreshLocalPeers]);

  const resetDemoData = useCallback(() => {
    const accounts = readLocalAccounts();
    let changed = false;
    for (const [k, acc] of Object.entries(accounts)) {
      if (acc?.user?.id === INITIAL_USER.id) {
        delete accounts[k];
        changed = true;
      }
    }
    if (changed) writeLocalAccounts(accounts);
    window.localStorage.removeItem(STORAGE_KEY);
    window.localStorage.setItem(AUTH_MODE_KEY, "demo");
    setIsAuthenticated(true);
    setState(DEFAULT_STATE);
    refreshLocalPeers(INITIAL_USER.id);
  }, [refreshLocalPeers]);

  const leaderboardPeers = useMemo(() => {
    if (remoteLeaderboard !== null) return remoteLeaderboard;
    return [...INITIAL_LEADERBOARD_PEERS, ...localRegisteredPeers];
  }, [localRegisteredPeers, remoteLeaderboard]);

  return (
    <AppStoreContext.Provider
      value={{
        ...state,
        user: {
          ...state.user,
          role: isAdminAuthenticated ? "admin" : "user",
        },
        isLiveSupabase,
        isHydrated,
        isAuthenticated,
        authLoading,
        platformStats,
        leaderboardPeers,
        isAdminAuthenticated,
        adminAuthChecked,
        refreshLiveData: loadSupabaseData,
        refreshAdminData: loadLiveAdminData,
        refreshAdminSession,
        dailyCheckin,
        submitTaskProof,
        completeAutoVerifiedTask,
        completeSurvey,
        requestRedemption,
        cancelRedemption,
        approveSubmission,
        rejectSubmission,
        markRedemptionPaid,
        refundRedemption,
        createTask,
        toggleTaskActive,
        deleteTask,
        toggleBanUser,
        applyReferralCode,
        redeemPromoCode,
        createPromoCode,
        togglePromoCode,
        submitAdvertiserOrder,
        markAdvertiserOrderContacted,
        myCreatorRequest,
        hasCreatorAccess,
        canRequestPayout,
        invitedFriendsCount,
        completedTasksCount,
        claimedMilestoneKeys,
        claimMilestoneBonus,
        createSupportTicket,
        replySupportTicket,
        goalRewardKey,
        setGoalRewardKey,
        notifications,
        unreadNotificationsCount,
        markNotificationRead,
        markAllNotificationsRead,
        requestCreatorAccess,
        reviewCreatorRequest,
        createAutomatedCampaign,
        toggleMyCampaignActive,
        updateMyCampaign,
        closeMyCampaign,
        activateAdvertiserOrder,
        confirmLocalOrderPaid,
        refundUnfilledCampaign,
        completeAdvertiserBankRefund,
        markOrderEbarimtCancelled,
        recordOrderEbarimtIssued,
        getAdvertiserSurveyReport,
        downloadMyCampaignCsv,
        checkIdentityAvailability,
        updateSponsorBanner,
        updateProfileSettings,
        updateSavedBankAccount,
        toggleHidePoints,
        visibleDisplayName,
        loginAdmin,
        logoutAdmin,
        registerAccount,
        signInWithIdentifier,
        signInDemoAccount,
        signInWithGoogle,
        needsOnboarding,
        completeGoogleOnboarding,
        requestPasswordReset,
        isUsingDefaultDemoPassword,
        completePasswordRecovery,
        updatePassword,
        updateEmail,
        updateUsername,
        updateAccountCredentials,
        deleteMyAccount,
        signOut,
        resetDemoData,
      }}
    >
      {children}
    </AppStoreContext.Provider>
  );
}

export function useAppStore() {
  const ctx = useContext(AppStoreContext);
  if (!ctx) throw new Error("useAppStore must be used inside AppStoreProvider");
  return ctx;
}
