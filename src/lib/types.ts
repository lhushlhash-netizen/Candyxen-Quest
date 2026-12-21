import type { CommercialBankCode } from "./banks";

export interface SavedBankAccount {
  bankCode: CommercialBankCode;
  accountNumber: string;
  holderName: string;
  updatedAt: string;
}

export type TaskCategory = "survey" | "social" | "quiz";
export type TaskPlatform = "all" | "mobile" | "desktop";
export type RewardCategory =
  | "roblox"
  | "mlbb"
  | "pubg"
  | "freefire"
  | "genshin"
  | "valorant"
  | "cash";
export type UserRole = "user" | "admin";
export type VerificationMode = "manual" | "ai_proof" | "telegram";
export type SupportTicketCategory = "missing_points" | "payout" | "other";
export type SupportTicketStatus =
  | "open"
  | "waiting_offerwall"
  | "resolved"
  | "rejected";
export type OfferwallElapsedWindow = "under_24h" | "24_48h" | "over_48h";

export type AgeGroup = "13-17" | "18-24" | "25-34" | "35+";
export type OccupationType =
  | "student_school"
  | "student_uni"
  | "employed"
  | "other";
export type LocationType = "ulaanbaatar" | "province";

export interface SurveyQuestion {
  id: string;
  prompt: string;
  type: "single" | "text";
  options?: string[];
  /** If set, user must pick this exact option or immediately fail the trap check */
  trapExpectedValue?: string;
  /** Optional graded answer: if set, respondent must pick this exact option to pass */
  correctAnswer?: string;
  /** Optional multi-correct graded answers: if set, picking ANY listed option passes */
  correctAnswers?: string[];
  /** Optional safe compressed image attachment (verified via AI moderation) */
  imageUrl?: string;
}

export interface TaskItem {
  id: string;
  creatorUserId?: string;
  title: string;
  description: string;
  category: TaskCategory;
  rewardPoints: number;
  estimatedMinutes: number;
  quotaTotal: number;
  quotaUsed: number;
  externalUrl?: string;
  instructions: string;
  requireScreenshot?: boolean;
  verificationMode?: VerificationMode;
  targetHandle?: string;
  telegramChannel?: string;
  targetAgeGroup?: string;
  targetOccupation?: string;
  isFeatured?: boolean;
  isActive?: boolean;
  closesAt?: string | null;
  updatedAt?: string;
  approvedCount?: number;
  pendingCount?: number;
  rejectedCount?: number;
  platform?: TaskPlatform;
  questions?: SurveyQuestion[];
  createdAt: string;
}

export interface UserProfile {
  id: string;
  username: string;
  displayName: string;
  email: string;
  phone?: string;
  role: UserRole;
  pointsBalance: number;
  trustScore: number;
  hiddenRankScore: number;
  referralCode: string;
  referredByCode?: string | null;
  referralEarnedPoints: number;
  lastCheckinDate: string | null;
  checkinStreak: number;
  completedSurveysCount: number;
  hideName: boolean;
  hidePoints: boolean;
  ageGroup?: AgeGroup;
  occupation?: OccupationType;
  location?: LocationType;
  canCreateCampaigns?: boolean;
  savedBankAccount?: SavedBankAccount | null;
}

export interface TaskSubmission {
  id: string;
  taskId: string;
  taskTitle: string;
  userId: string;
  userName: string;
  rewardPoints: number;
  proofText: string;
  proofImageDataUrl?: string;
  proofImageHash?: string;
  aiVerified?: boolean;
  aiVerificationNote?: string;
  deviceHash?: string;
  durationSec?: number;
  qualityScore?: number;
  fraudFlags?: string[];
  answers?: Record<string, string>;
  status: "pending" | "approved" | "rejected";
  createdAt: string;
}

export interface LedgerEntry {
  id: string;
  amount: number;
  type:
    | "checkin"
    | "daily_poll"
    | "task"
    | "survey"
    | "offerwall"
    | "redeem"
    | "refund"
    | "vip_bonus"
    | "rank_bonus"
    | "referral_bonus"
    | "promo"
    | "campaign"
    | "milestone";
  milestoneKey?: string;
  description: string;
  createdAt: string;
}

export interface RedemptionRequest {
  id: string;
  userId: string;
  userName: string;
  rewardKey: string;
  rewardTitle: string;
  pointsCost: number;
  destination: string;
  status: "pending" | "processing" | "paid" | "refunded" | "cancelled";
  deliveryNote?: string;
  createdAt: string;
}

export interface PayoutProof {
  id: string;
  maskedUser: string;
  rewardTitle: string;
  pointsCost: number;
  dateLabel: string;
}

export interface RewardCatalogItem {
  key: string;
  title: string;
  category: RewardCategory;
  pointsCost: number;
  mntValue: number;
  badge?: string;
  inputLabel: string;
  inputPlaceholder: string;
  note: string;
  regionWarning?: string;
  deliveryType?: "game_auto" | "roblox_plus" | "bank_transfer";
  feeLabel?: string;
  netDeliveryLabel?: string;
  deliverySlaLabel?: string;
}

export interface PromoCodeItem {
  id: string;
  code: string;
  points: number;
  maxUses: number;
  usedCount: number;
  redeemedByUserIds: string[];
  isActive: boolean;
}

export type AdvertiserOrderStatus =
  | "new"
  | "contacted"
  | "awaiting_payment"
  | "paid_pending_review"
  | "live"
  | "completed"
  | "refunded";

export interface QPayPaymentReceipt {
  paymentId: string;
  paymentWallet?: string;
  paymentType?: "P2P" | "CARD" | string;
  paidAt?: string;
  bankCode?: string;
  bankTransactionNo?: string;
  bankTransactionId?: string;
}

export interface EbarimtReceiptData {
  id: string;
  /** 33-digit Mongolian Tax Authority DDTD (`ebarimt_receipt_id`) */
  ddtd?: string;
  barimtStatus: string;
  barimtStatusDate?: string;
  status?: boolean;
  receiverType: "CITIZEN" | "COMPANY";
  receiver?: string;
  districtCode?: string;
  merchantTin?: string;
  merchantRegisterNo?: string;
  taxType?: string;
  lottery?: string;
  qrData?: string;
  amount: number;
  vatAmount: number;
  cityTaxAmount: number;
}

export interface AdvertiserOrder {
  id: string;
  creatorUserId?: string;
  packageType: "survey" | "social" | "banner";
  orgName: string;
  contact: string;
  participantsCount: number;
  questionsCount: number;
  estimatedPriceMnt: number;
  pointsCost?: number;
  paymentMethod?: "points_instant" | "invoice_auto" | "inquiry";
  paymentRef?: string;
  qpayReceipt?: QPayPaymentReceipt | null;
  originalPayerBank?: string;
  publishedTaskId?: string;
  campaignTitle?: string;
  campaignDescription?: string;
  targetAgeGroup?: string;
  targetOccupation?: string;
  externalUrl?: string;
  targetHandle?: string;
  telegramChannel?: string;
  verificationMode?: VerificationMode;
  questions?: SurveyQuestion[];
  bannerDays?: 1 | 3 | 7;
  bannerConfig?: SponsorBannerConfig;
  notes: string;
  status: AdvertiserOrderStatus;
  refundedUnfilledCount?: number;
  refundedMnt?: number;
  refundMode?: "points" | "bank";
  refundStatus?: "none" | "pending_bank" | "requested" | "processing" | "completed";
  ebarimtStatus?: "none" | "issued" | "cancelled";
  qpayEbarimtId?: string;
  ebarimtDdtd?: string;
  ebarimtData?: EbarimtReceiptData | null;
  ebarimtIssuedAt?: string;
  ebarimtCancelledAt?: string;
  ebarimtNote?: string;
  refundNote?: string;
  createdAt: string;
}

export interface AutomatedCampaignInput {
  packageType: "survey" | "social" | "banner";
  paymentMethod: "points_instant" | "invoice_auto";
  orgName: string;
  contact: string;
  title: string;
  description: string;
  participantsCount: number;
  questions?: SurveyQuestion[];
  targetAgeGroup?: string;
  targetOccupation?: string;
  externalUrl?: string;
  targetHandle?: string;
  telegramChannel?: string;
  verificationMode?: VerificationMode;
  bannerDays?: 1 | 3 | 7;
  bannerConfig?: SponsorBannerConfig;
  closesAt?: string | null;
  originalPayerBank?: string;
  notes?: string;
}

export type CreatorRequestStatus = "pending" | "approved" | "rejected";

export interface CreatorAccessRequest {
  id: string;
  userId: string;
  username: string;
  displayName: string;
  orgName: string;
  contact: string;
  purpose: string;
  status: CreatorRequestStatus;
  reviewNote?: string;
  createdAt: string;
}

export interface SponsorBannerConfig {
  enabled: boolean;
  badge: string;
  title: string;
  ctaLabel: string;
  targetUrl: string;
  expiresAt?: string;
  orderId?: string;
}

export interface LeaderboardEntry {
  id: string;
  displayName: string;
  pointsBalance: number;
  pointsHidden?: boolean;
  surveysCount: number;
  hiddenRankScore?: number;
  isCurrentUser?: boolean;
  rankPosition?: number;
}

export interface InAppNotification {
  id: string;
  title: string;
  body: string;
  href: string;
  tone: "success" | "info" | "warning";
  read: boolean;
  createdAt: string;
}

export interface SupportTicket {
  id: string;
  userId: string;
  userName: string;
  category: SupportTicketCategory;
  subject: string;
  message: string;
  status: SupportTicketStatus;
  relatedTaskId?: string;
  relatedTaskTitle?: string;
  offerwallElapsed?: OfferwallElapsedWindow;
  offerwallTxId?: string;
  waitUntil?: string;
  proofImageDataUrl?: string;
  isFakeClaim?: boolean;
  adminReply?: string;
  updatedAt: string;
  createdAt: string;
}
