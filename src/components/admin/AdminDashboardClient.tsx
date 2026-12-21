"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  Eye,
  EyeOff,
  FileText,
  Globe,
  KeyRound,
  LifeBuoy,
  Link2,
  Loader2,
  Lock,
  LogOut,
  Mail,
  Megaphone,
  PauseCircle,
  PlayCircle,
  PlusCircle,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Ticket,
  Trash2,
  UserCheck,
  X,
  Zap,
} from "lucide-react";
import { useAppStore } from "@/components/AppStoreProvider";
import { EbarimtReceiptCard } from "@/components/advertise/EbarimtReceiptCard";
import { TurnstileWidget } from "@/components/TurnstileWidget";
import {
  formatMnt,
  formatPoints,
  isManualPayoutReward,
  pointsToMnt,
} from "@/lib/config";
import { downloadSurveyCsv } from "@/lib/csvExport";
import {
  AGE_GROUP_LABELS,
  OCCUPATION_LABELS,
  formatTargetAgeLabel,
  formatTargetOccupationLabel,
} from "@/lib/demographics";
import { inspectTaskUrlSafety } from "@/lib/phishingGuard";
import { inspectCampaignSafety } from "@/lib/privacyGuard";
import { sanitizeImageDataUrl, sanitizeSupportImageUrl } from "@/lib/url";
import type {
  AgeGroup,
  OccupationType,
  RedemptionRequest,
  SurveyQuestion,
  TaskCategory,
  TaskPlatform,
  VerificationMode,
} from "@/lib/types";

type AdminTab =
  | "submissions"
  | "redemptions"
  | "catalog"
  | "creator_requests"
  | "tickets"
  | "create"
  | "marketing"
  | "fraud";

interface DraftQuestion {
  prompt: string;
  type: "single" | "text";
  optionsText: string;
  trapExpectedValue: string;
}

const EMPTY_QUESTION: DraftQuestion = {
  prompt: "",
  type: "single",
  optionsText: "",
  trapExpectedValue: "",
};

const QUICK_TICKET_REPLIES: {
  label: string;
  text: string;
  suggestFake?: boolean;
}[] = [
  {
    label: "Бүртгэл олдсонгүй",
    text: "Таны дурдсан даалгавар биелүүлсэн бүртгэл системд олдсонгүй. Эхлээд даалгавраа зааврын дагуу гүйцэтгэнэ үү.",
    suggestFake: true,
  },
  {
    label: "Анти-чит унасан",
    text: "Шалгалтын явцад хэт хурдан бөглөсөн эсвэл анхаарлын шалгалтад буруу хариулсан тул оноо тооцогдоогүй байна.",
  },
  {
    label: "Offerwall Postback хүлээх",
    text: "Гадны Offerwall-ийн оноог зөвхөн TimeWall / CPX баталгаажуулж илгээмэгц автоматаар олгоно. Тухайн сүлжээний Support-оор шалгуулна уу.",
  },
  {
    label: "Offerwall 1–2 хоног хүлээх",
    text: "Гадны Offerwall (TimeWall / CPX)-ийн баталгаажуулалт ба бүртгэлийн лог 1–2 хоног (24–48 цаг) хүртэл саатаж ирдэг тул таны хүсэлтийг 48 цагийн хүлээлтэд авлаа. Postback ирмэгц оноо автоматаар орно.",
  },
  {
    label: "Шалгаж шийдвэрлэлээ",
    text: "Шалгаж үзээд шийдвэрлэлээ, баярлалаа.",
  },
];

export function AdminDashboardClient() {
  const {
    isAdminAuthenticated,
    adminAuthChecked,
    loginAdmin,
    logoutAdmin,
    refreshAdminData,
    tasks,
    submissions,
    redemptions,
    promoCodes,
    advertiserOrders,
    creatorRequests,
    supportTickets,
    sponsorBanner,
    bannedUserIds,
    approveSubmission,
    rejectSubmission,
    markRedemptionPaid,
    refundRedemption,
    createTask,
    toggleTaskActive,
    deleteTask,
    toggleBanUser,
    createPromoCode,
    togglePromoCode,
    markAdvertiserOrderContacted,
    activateAdvertiserOrder,
    completeAdvertiserBankRefund,
    markOrderEbarimtCancelled,
    reviewCreatorRequest,
    replySupportTicket,
    updateSponsorBanner,
  } = useAppStore();

  const [showRefundSop, setShowRefundSop] = useState(false);
  const [bankRefundNotes, setBankRefundNotes] = useState<Record<string, string>>(
    {}
  );
  const [refundActionLoadingId, setRefundActionLoadingId] = useState<
    string | null
  >(null);
  const [expandedAdminEbarimtOrderId, setExpandedAdminEbarimtOrderId] =
    useState<string | null>(null);

  const [adminEmailInput, setAdminEmailInput] = useState("");
  const [adminPasswordInput, setAdminPasswordInput] = useState("");
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [adminTotpInput, setAdminTotpInput] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const [totpRequired, setTotpRequired] = useState(false);
  const [adminSessionEmail, setAdminSessionEmail] = useState<string | null>(
    null
  );
  const [auditLogs, setAuditLogs] = useState<
    Array<{
      id: string;
      event: string;
      ip: string;
      maskedEmail: string;
      userAgent: string;
      reason?: string;
      timestamp: string;
    }>
  >([]);
  const [showAuditLogs, setShowAuditLogs] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [showOwnerUnlock, setShowOwnerUnlock] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/admin/session", { cache: "no-store", credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          data: {
            isAdmin?: boolean;
            totpRequired?: boolean;
            adminEmail?: string;
            auditLogs?: typeof auditLogs;
          } | null
        ) => {
          if (!active || !data) return;
          setTotpRequired(Boolean(data.totpRequired));
          if (data.adminEmail) setAdminSessionEmail(data.adminEmail);
          if (Array.isArray(data.auditLogs)) setAuditLogs(data.auditLogs);
        }
      )
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [isAdminAuthenticated]);
  const lockTapRef = useRef<{ count: number; lastTap: number }>({
    count: 0,
    lastTap: 0,
  });

  useEffect(() => {
    if (isAdminAuthenticated) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "l") ||
        (e.altKey && e.shiftKey && e.key.toLowerCase() === "a")
      ) {
        e.preventDefault();
        setShowOwnerUnlock((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isAdminAuthenticated]);

  const [tab, setTab] = useState<AdminTab>("submissions");
  const [fraudRadar, setFraudRadar] = useState<
    Array<{
      userId: string;
      displayName: string;
      username: string;
      trustScore: number;
      isBanned: boolean;
      rejectedCount: number;
      sharedDeviceTasks: number;
      fastSubmissions: number;
      riskScore: number;
      riskLevel: "low" | "medium" | "high";
      reasons: string[];
    }>
  >([]);
  const [fraudLoading, setFraudLoading] = useState(false);

  const loadFraudRadar = async () => {
    setFraudLoading(true);
    try {
      const resp = await fetch("/api/admin/data", { cache: "no-store" });
      if (!resp.ok) return;
      const json = (await resp.json().catch(() => ({}))) as {
        fraudRadar?: typeof fraudRadar;
      };
      if (Array.isArray(json.fraudRadar)) {
        setFraudRadar(json.fraudRadar);
      }
    } catch {
      // Non-blocking
    } finally {
      setFraudLoading(false);
    }
  };

  useEffect(() => {
    if (!isAdminAuthenticated) return;
    const t = window.setTimeout(() => {
      void loadFraudRadar();
    }, 0);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdminAuthenticated]);
  const [subFilter, setSubFilter] = useState<"pending" | "approved" | "rejected">(
    "pending"
  );
  const [redFilter, setRedFilter] =
    useState<RedemptionRequest["status"]>("pending");
  const [redQueueMode, setRedQueueMode] = useState<"manual" | "auto">("manual");
  const [manualCategoryFilter, setManualCategoryFilter] = useState<
    "all" | "roblox" | "bank"
  >("all");
  const [catalogSearch, setCatalogSearch] = useState("");
  const [catalogFilter, setCatalogFilter] = useState<
    "all" | "active" | "paused" | "flagged"
  >("all");
  const [expandedTaskIds, setExpandedTaskIds] = useState<Record<string, boolean>>(
    {}
  );
  const [ticketFilter, setTicketFilter] = useState<
    "open" | "waiting_offerwall" | "resolved" | "rejected"
  >("open");
  const [nowMs, setNowMs] = useState<number>(0);

  useEffect(() => {
    const t = window.setTimeout(() => setNowMs(Date.now()), 0);
    const id = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => {
      window.clearTimeout(t);
      window.clearInterval(id);
    };
  }, []);
  const [deliveryNotes, setDeliveryNotes] = useState<Record<string, string>>({});
  const [g2bulkStatus, setG2bulkStatus] = useState<{
    configured: boolean;
    balanceUsd: number;
    accountName?: string | null;
    error?: string;
  } | null>(null);
  const [g2bulkLoading, setG2bulkLoading] = useState(false);
  const [aiStatus, setAiStatus] = useState<{
    mode: string;
    geminiConfigured: boolean;
    geminiModels: string[];
    geminiCoolingDownSec: number;
    nvidiaConfigured: boolean;
    nvidiaTextModels: string[];
    nvidiaVisionModels: string[];
    nvidiaCoolingDownSec: number;
    telemetry: {
      geminiCalls: number;
      geminiErrors: number;
      nvidiaCalls: number;
      nvidiaErrors: number;
      failovers: number;
      lastEngine: string | null;
      lastModel: string | null;
      lastError: string | null;
    };
  } | null>(null);
  const [aiStatusLoading, setAiStatusLoading] = useState(false);
  const [aiTesting, setAiTesting] = useState(false);
  const [aiTestResult, setAiTestResult] = useState<{
    ok: boolean;
    engine: string;
    model: string;
    latencyMs: number;
    note: string;
  } | null>(null);
  const [g2bulkFulfillingId, setG2bulkFulfillingId] = useState<string | null>(
    null
  );
  const [supportedG2BulkKeys, setSupportedG2BulkKeys] = useState<string[]>([
    "mlbb_55",
    "mlbb_86",
    "mlbb_wdp",
    "mlbb_172",
    "pubg_60",
    "pubg_325",
    "ff_110",
    "ff_310",
    "genshin_60",
    "genshin_welkin",
    "valorant_5eur",
  ]);
  const [reqNotes, setReqNotes] = useState<Record<string, string>>({});

  const fetchG2BulkStatus = async () => {
    setG2bulkLoading(true);
    try {
      const resp = await fetch("/api/internal/fulfillment/balance", {
        cache: "no-store",
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        configured?: boolean;
        balanceUsd?: number;
        accountName?: string | null;
        supportedRewardKeys?: string[];
        error?: string;
      };
      if (resp.ok && data.ok) {
        setG2bulkStatus({
          configured: Boolean(data.configured),
          balanceUsd: Number(data.balanceUsd ?? 0),
          accountName: data.accountName,
        });
        if (Array.isArray(data.supportedRewardKeys)) {
          setSupportedG2BulkKeys(data.supportedRewardKeys);
        }
      } else {
        setG2bulkStatus({
          configured: Boolean(data.configured),
          balanceUsd: 0,
          error: data.error ?? "Автомат цэнэглэлт (API) холболт шалгаж чадсангүй",
        });
      }
    } catch {
      setG2bulkStatus({
        configured: false,
        balanceUsd: 0,
        error: "Сүлжээний алдаа",
      });
    } finally {
      setG2bulkLoading(false);
    }
  };

  const fetchAiStatus = async () => {
    setAiStatusLoading(true);
    try {
      const resp = await fetch("/api/ai/status", { cache: "no-store" });
      const data = await resp.json().catch(() => null);
      if (resp.ok && data?.ok) {
        setAiStatus(data);
      }
    } catch {
      // Ignore transient network errors
    } finally {
      setAiStatusLoading(false);
    }
  };

  const runAdminAiTest = async (target: "auto" | "gemini" | "nvidia" = "auto") => {
    setAiTesting(true);
    setAiTestResult(null);
    try {
      const resp = await fetch("/api/ai/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target }),
      });
      const data = (await resp.json().catch(() => null)) as {
        test?: {
          ok: boolean;
          engine: string;
          model: string;
          latencyMs: number;
          note: string;
        };
        status?: NonNullable<typeof aiStatus>;
      } | null;
      if (data?.test) setAiTestResult(data.test);
      if (data?.status) setAiStatus(data.status);
    } catch {
      setAiTestResult({
        ok: false,
        engine: "heuristic",
        model: "network-error",
        latencyMs: 0,
        note: "AI тест хийхэд сүлжээний алдаа гарлаа.",
      });
    } finally {
      setAiTesting(false);
    }
  };

  useEffect(() => {
    const t = window.setTimeout(() => {
      if (isAdminAuthenticated && tab === "redemptions") {
        void fetchG2BulkStatus();
      }
      if (isAdminAuthenticated && tab === "catalog") {
        void fetchAiStatus();
      }
    }, 0);
    return () => window.clearTimeout(t);
  }, [isAdminAuthenticated, tab]);

  const handleG2BulkAutoFulfill = async (red: RedemptionRequest) => {
    const okConfirm = window.confirm(
      `Автомат системээр "${red.rewardTitle}" шагналыг "${red.destination}" хаяг руу бодит үлдэгдлээс шууд илгээх үү?`
    );
    if (!okConfirm) return;

    setG2bulkFulfillingId(red.id);
    try {
      const resp = await fetch("/api/internal/fulfillment/dispatch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          redemptionId: red.id,
          rewardKey: red.rewardKey,
          destination: red.destination,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        deliveryNote?: string;
        status?: string;
        finalizedInDb?: boolean;
        error?: string;
      };

      if (!resp.ok || !data.ok) {
        if (resp.status !== 400) {
          await refreshAdminData();
        }
        setToast(data.error ?? "Автомат илгээлт амжилтгүй.");
        return;
      }

      const note =
        data.deliveryNote ?? `Автомат системээр боловсруулж байна (${data.status ?? "PENDING"})`;
      // ONLY call markRedemptionPaid when DB did NOT already finalize it (e.g. local preview mode)
      if (data.status === "COMPLETED") {
        if (data.finalizedInDb) {
          await refreshAdminData();
        } else {
          await markRedemptionPaid(red.id, note);
        }
        setToast(`Амжилттай олгогдлоо! ${note}`);
      } else if (data.status === "FAILED") {
        await refreshAdminData();
        setToast(`Захиалга амжилтгүй болж оноо буцаагдлаа. ${note}`);
      } else {
        await refreshAdminData();
        setToast(`Боловсруулж байна (webhook хүлээж байна): ${note}`);
      }
      await fetchG2BulkStatus();
    } catch {
      await refreshAdminData();
      setToast("Автомат олголтын сервертэй холбогдож чадсангүй.");
    } finally {
      setG2bulkFulfillingId(null);
    }
  };
  const [ticketReplies, setTicketReplies] = useState<Record<string, string>>({});
  const [markFakeByTicket, setMarkFakeByTicket] = useState<
    Record<string, boolean>
  >({});
  const [toast, setToast] = useState<string | null>(null);

  // New Task / Survey form state
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<TaskCategory>("survey");
  const [platform, setPlatform] = useState<TaskPlatform>("all");
  const [rewardPoints, setRewardPoints] = useState(1400);
  const [quotaTotal, setQuotaTotal] = useState(100);
  const [estimatedMinutes, setEstimatedMinutes] = useState(2);
  const [externalUrl, setExternalUrl] = useState("");
  const [instructions, setInstructions] = useState("");
  const [requireScreenshot, setRequireScreenshot] = useState(true);
  const [verificationMode, setVerificationMode] =
    useState<VerificationMode>("ai_proof");
  const [targetHandle, setTargetHandle] = useState("");
  const [telegramChannel, setTelegramChannel] = useState("");
  const [targetAgeGroup, setTargetAgeGroup] = useState<AgeGroup | "all">("all");
  const [targetOccupation, setTargetOccupation] = useState<
    OccupationType | "all"
  >("all");
  const [draftQuestions, setDraftQuestions] = useState<DraftQuestion[]>([
    {
      prompt: "Та өдөр тутмын хэрэглээндээ аль үйлчилгээг илүүд үздэг вэ?",
      type: "single",
      optionsText: "Сонголт 1, Сонголт 2, Сонголт 3",
      trapExpectedValue: "",
    },
  ]);

  // Sponsor Banner editor state
  const [bannerDraft, setBannerDraft] = useState(sponsorBanner);
  useEffect(() => {
    const t = window.setTimeout(() => setBannerDraft(sponsorBanner), 0);
    return () => window.clearTimeout(t);
  }, [sponsorBanner]);

  // New Promo Code state
  const [promoCodeInput, setPromoCodeInput] = useState("");
  const [promoPoints, setPromoPoints] = useState(500);
  const [promoMaxUses, setPromoMaxUses] = useState(50);

  const pendingSubs = submissions.filter((s) => s.status === "pending");
  const approvedSubs = submissions.filter((s) => s.status === "approved");
  const rejectedSubs = submissions.filter((s) => s.status === "rejected");
  const visibleSubs =
    subFilter === "pending"
      ? pendingSubs
      : subFilter === "approved"
        ? approvedSubs
        : rejectedSubs;
  const manualReds = redemptions.filter((r) => isManualPayoutReward(r.rewardKey));
  const autoGameReds = redemptions.filter(
    (r) => !isManualPayoutReward(r.rewardKey)
  );
  const pendingManualReds = manualReds.filter((r) => r.status === "pending");

  const activeQueueList =
    redQueueMode === "manual"
      ? manualReds.filter((r) => {
          if (manualCategoryFilter === "roblox") {
            return /^(robux_|roblox_)/i.test(r.rewardKey);
          }
          if (manualCategoryFilter === "bank") {
            return /^(cash_|bank_)/i.test(r.rewardKey);
          }
          return true;
        })
      : autoGameReds;

  const pendingReds = activeQueueList.filter((r) => r.status === "pending");
  const processingReds = activeQueueList.filter((r) => r.status === "processing");
  const paidReds = activeQueueList.filter((r) => r.status === "paid");
  const refundedReds = activeQueueList.filter((r) => r.status === "refunded");
  const cancelledReds = activeQueueList.filter((r) => r.status === "cancelled");
  const visibleReds = activeQueueList.filter((r) => r.status === redFilter);
  const pendingPointsTotal = pendingReds.reduce((s, r) => s + r.pointsCost, 0);
  const paidPointsTotal = paidReds.reduce((s, r) => s + r.pointsCost, 0);
  const returnedPointsTotal =
    refundedReds.reduce((s, r) => s + r.pointsCost, 0) +
    cancelledReds.reduce((s, r) => s + r.pointsCost, 0);

  const auditedTasks = tasks.map((t) => {
    const campaignAudit = inspectCampaignSafety({
      title: t.title,
      description: t.description,
      instructions: t.instructions,
      questions: t.questions,
    });
    const urlAudit = inspectTaskUrlSafety(t.externalUrl);
    const hasRisk = !campaignAudit.ok || !urlAudit.ok;
    const riskReasons = [
      ...(!campaignAudit.ok ? campaignAudit.issues : []),
      ...(!urlAudit.ok ? urlAudit.reasons : []),
    ];
    return { task: t, campaignAudit, urlAudit, hasRisk, riskReasons };
  });
  const flaggedTasksCount = auditedTasks.filter((item) => item.hasRisk).length;
  const visibleCatalogTasks = auditedTasks.filter(({ task: t, hasRisk }) => {
    const isActive = t.isActive !== false;
    if (catalogFilter === "active" && !isActive) return false;
    if (catalogFilter === "paused" && isActive) return false;
    if (catalogFilter === "flagged" && !hasRisk) return false;
    const q = catalogSearch.trim().toLowerCase();
    if (q) {
      const questionsBlob = (t.questions ?? [])
        .map((qs) => `${qs.prompt} ${(qs.options ?? []).join(" ")}`)
        .join(" ");
      const hay =
        `${t.title} ${t.description} ${t.externalUrl ?? ""} ${questionsBlob}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  const pendingCreatorReqs = creatorRequests.filter(
    (r) => r.status === "pending"
  );
  const openTickets = supportTickets.filter((t) => t.status === "open");
  const waitingOfferwallTickets = supportTickets.filter(
    (t) => t.status === "waiting_offerwall"
  );
  const resolvedTickets = supportTickets.filter((t) => t.status === "resolved");
  const rejectedTickets = supportTickets.filter((t) => t.status === "rejected");
  const visibleTickets =
    ticketFilter === "open"
      ? openTickets
      : ticketFilter === "waiting_offerwall"
        ? waitingOfferwallTickets
        : ticketFilter === "resolved"
          ? resolvedTickets
          : rejectedTickets;
  const newOrdersCount = advertiserOrders.filter(
    (o) => o.status === "new"
  ).length;
  const surveyTasks = tasks.filter(
    (t) => t.category === "survey" || t.category === "quiz"
  );

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    let builtQuestions: SurveyQuestion[] | undefined;

    if (category === "survey" || category === "quiz") {
      const cleaned: SurveyQuestion[] = [];
      for (let i = 0; i < draftQuestions.length; i++) {
        const dq = draftQuestions[i];
        if (!dq.prompt.trim()) continue;
        if (dq.type === "single") {
          const opts = dq.optionsText
            .split(",")
            .map((o) => o.trim())
            .filter(Boolean);
          if (opts.length < 2) {
            setToast(
              `Асуулт #${i + 1}: дор хаяж 2 сонголт таслалаар зааглаж бичнэ үү.`
            );
            return;
          }
          cleaned.push({
            id: `cq-${Date.now()}-${i}`,
            prompt: dq.prompt.trim(),
            type: "single",
            options: opts,
            trapExpectedValue: dq.trapExpectedValue.trim() || undefined,
          });
        } else {
          cleaned.push({
            id: `cq-${Date.now()}-${i}`,
            prompt: dq.prompt.trim(),
            type: "text",
          });
        }
      }
      if (cleaned.length === 0) {
        setToast("Судалгаанд дор хаяж 1 асуулт нэмнэ үү.");
        return;
      }
      builtQuestions = cleaned;
    }

    const res = await createTask({
      title,
      description,
      category,
      rewardPoints: Number(rewardPoints),
      quotaTotal: Number(quotaTotal),
      estimatedMinutes: Number(estimatedMinutes),
      externalUrl: externalUrl.trim() || undefined,
      instructions: instructions.trim() || description.trim(),
      requireScreenshot:
        category === "social" && verificationMode !== "telegram"
          ? requireScreenshot
          : false,
      verificationMode: category === "social" ? verificationMode : undefined,
      targetHandle: targetHandle.trim() || undefined,
      telegramChannel: telegramChannel.trim() || undefined,
      targetAgeGroup,
      targetOccupation,
      platform,
      questions: builtQuestions,
    });
    setToast(res.message);
    if (res.ok) {
      setTitle("");
      setDescription("");
      setExternalUrl("");
      setInstructions("");
      setTargetHandle("");
      setTelegramChannel("");
      setDraftQuestions([{ ...EMPTY_QUESTION }]);
    }
  };

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthLoading(true);
    const res = await loginAdmin({
      email: adminEmailInput,
      password: adminPasswordInput,
      totpCode: adminTotpInput || undefined,
      turnstileToken: turnstileToken || undefined,
    });
    setAuthLoading(false);
    if (!res.ok) {
      setAuthError(res.message);
      return;
    }
    setAdminPasswordInput("");
    setAdminTotpInput("");
  };

  if (!adminAuthChecked) {
    return (
      <div className="ink-card mx-auto max-w-md p-6 text-center text-xs text-text-muted">
        Шалгаж байна...
      </div>
    );
  }

  if (!isAdminAuthenticated) {
    const handleSecretUnlockTap = () => {
      const now = Date.now();
      if (now - lockTapRef.current.lastTap > 4000) {
        lockTapRef.current = { count: 1, lastTap: now };
      } else {
        lockTapRef.current = {
          count: lockTapRef.current.count + 1,
          lastTap: now,
        };
      }
      if (lockTapRef.current.count >= 5) {
        lockTapRef.current = { count: 0, lastTap: 0 };
        setShowOwnerUnlock(true);
      }
    };

    if (!showOwnerUnlock) {
      return (
        <div className="ink-card mx-auto max-w-md p-8 text-center space-y-5 my-8">
          <button
            type="button"
            onClick={handleSecretUnlockTap}
            aria-label="403 Not Authorized"
            className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-danger/35 bg-danger/10 text-danger cursor-default"
          >
            <ShieldAlert className="h-5 w-5" aria-hidden="true" />
          </button>
          <div className="space-y-1.5">
            <p className="font-mono text-xs font-bold uppercase tracking-[0.2em] text-danger">
              403
            </p>
            <h1 className="font-display text-xl font-extrabold text-text">
              Not Authorized
            </h1>
            <p className="text-xs text-text-muted leading-relaxed">
              Та энэ хуудсанд хандах эрхгүй байна.
            </p>
          </div>
          <Link
            href="/"
            className="ink-btn-secondary h-9 rounded-full px-5 text-xs font-semibold gap-1.5"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Нүүр хуудас руу буцах
          </Link>
        </div>
      );
    }

    return (
      <div className="ink-card mx-auto max-w-md p-6 space-y-4 my-8">
        <div className="text-center space-y-2">
          <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-border-strong bg-surface-2 text-text">
            <Lock className="h-5 w-5" aria-hidden="true" />
          </span>
          <h1 className="font-display text-lg font-bold text-text">
            Админ нэвтрэлт
          </h1>
          <p className="text-xs text-text-muted leading-relaxed">
            Salted scrypt + төхөөрөмж түгжсэн күүки + 5 оролдлогын хамгаалалттай
            эзэмшигчийн нэвтрэх цонх.
          </p>
        </div>

        <form onSubmit={handleAdminLogin} className="space-y-3">
          <div>
            <label
              htmlFor="admin_email"
              className="block text-xs font-medium text-text mb-1"
            >
              Админ и-мэйл хаяг
            </label>
            <div className="relative">
              <Mail
                className="h-4 w-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="admin_email"
                type="email"
                required
                autoComplete="username"
                value={adminEmailInput}
                onChange={(e) => setAdminEmailInput(e.target.value)}
                placeholder="admin@domain.com"
                className="ink-input !pl-10 !pr-3 text-xs"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="admin_password"
              className="block text-xs font-medium text-text mb-1"
            >
              Нууц үг
            </label>
            <div className="relative">
              <KeyRound
                className="h-4 w-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="admin_password"
                type={showAdminPassword ? "text" : "password"}
                required
                autoComplete="current-password"
                value={adminPasswordInput}
                onChange={(e) => setAdminPasswordInput(e.target.value)}
                placeholder="Нууц үг..."
                className="ink-input !pl-10 !pr-10 text-xs"
              />
              <button
                type="button"
                aria-label={
                  showAdminPassword ? "Нууц үг нуух" : "Нууц үг харуулах"
                }
                onClick={() => setShowAdminPassword((p) => !p)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-text-muted hover:text-text cursor-pointer"
              >
                {showAdminPassword ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          {totpRequired && (
            <div>
              <label
                htmlFor="admin_totp"
                className="block text-xs font-medium text-text mb-1"
              >
                2FA Баталгаажуулах код (Authenticator)
              </label>
              <input
                id="admin_totp"
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                value={adminTotpInput}
                onChange={(e) => setAdminTotpInput(e.target.value)}
                placeholder="000000"
                className="ink-input font-mono text-xs tracking-widest"
              />
            </div>
          )}

          <TurnstileWidget onToken={setTurnstileToken} />

          {authError && (
            <p className="rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger">
              {authError}
            </p>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowOwnerUnlock(false)}
              className="ink-btn-secondary rounded-full px-4 min-h-[42px] text-xs font-semibold cursor-pointer"
            >
              Буцах
            </button>
            <button
              type="submit"
              disabled={authLoading}
              className="ink-btn-primary flex-1 rounded-full px-4 min-h-[42px] text-xs font-semibold disabled:opacity-50 cursor-pointer"
            >
              {authLoading ? "Шалгаж байна..." : "Нэвтрэх"}
            </button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent-soft text-accent-text">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h1 className="font-display text-xl font-bold tracking-tight text-text">
              Админ удирдлагын самбар
            </h1>
            <p className="text-xs text-text-muted">
              {adminSessionEmail ? (
                <>
                  Нэвтэрсэн:{" "}
                  <strong className="font-mono text-text">
                    {adminSessionEmail}
                  </strong>{" "}
                  · Даалгавар, шагнал, автомат олголт ба захиалга удирдах.
                </>
              ) : (
                "Даалгавар шалгах, шагнал олгох, судалгаа үүсгэх, CSV тайлан ба захиалга удирдах."
              )}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowAuditLogs((p) => !p)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3 min-h-[38px] text-xs font-semibold text-text-muted hover:border-accent-border hover:text-text transition-colors cursor-pointer"
          >
            <Shield className="h-3.5 w-3.5 text-accent-text" />
            <span>Хандалтын лог ({auditLogs.length})</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setShowOwnerUnlock(false);
              void logoutAdmin();
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3.5 min-h-[38px] text-xs font-semibold text-text-muted hover:border-rose-500/50 hover:text-rose-500 transition-colors cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            Түгжих / Гарах
          </button>
        </div>
      </div>

      {showAuditLogs && (
        <section className="ink-card p-4 space-y-2.5 text-xs">
          <div className="flex items-center justify-between">
            <p className="font-bold text-text flex items-center gap-1.5">
              <Shield className="h-3.5 w-3.5 text-accent-text" />
              <span>Админ хандалтын аюулгүй байдлын лог (Сүүлийн 50)</span>
            </p>
            <button
              type="button"
              onClick={() => setShowAuditLogs(false)}
              className="text-text-muted hover:text-text cursor-pointer"
            >
              Хаах
            </button>
          </div>
          {auditLogs.length === 0 ? (
            <p className="text-text-muted">Одоогоор бүртгэгдсэн лог алга.</p>
          ) : (
            <div className="max-h-56 overflow-y-auto divide-y divide-border">
              {auditLogs.slice(0, 20).map((log) => (
                <div
                  key={log.id}
                  className="py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono font-bold ${
                        log.event === "login_success"
                          ? "bg-good/15 text-good"
                          : log.event === "logout"
                            ? "bg-surface-2 text-text-muted"
                            : "bg-danger/15 text-danger"
                      }`}
                    >
                      {log.event}
                    </span>
                    <span className="font-mono text-text">
                      {log.maskedEmail}
                    </span>
                    <span className="font-mono text-text-muted">
                      IP: {log.ip}
                    </span>
                    {log.reason && (
                      <span className="text-text-muted">· {log.reason}</span>
                    )}
                  </div>
                  <span className="font-mono text-text-subtle">
                    {log.timestamp.slice(0, 19).replace("T", " ")}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {toast && (
        <div
          aria-live="polite"
          className="flex items-center justify-between rounded-xl border border-accent-border bg-accent-soft px-4 py-2.5 text-xs font-medium text-accent-text"
        >
          <span>{toast}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="cursor-pointer p-1"
            aria-label="Мэдэгдэл хаах"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Admin Tabs */}
      <div className="flex overflow-x-auto sm:flex-wrap gap-1.5 pb-1">
        <button
          type="button"
          onClick={() => setTab("submissions")}
          className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
            tab === "submissions"
              ? "bg-accent text-accent-fg"
              : "border border-border bg-surface text-text-muted hover:text-text"
          }`}
        >
          Даалгавар шалгах ({pendingSubs.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("redemptions")}
          className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
            tab === "redemptions"
              ? "bg-accent text-accent-fg"
              : "border border-border bg-surface text-text-muted hover:text-text"
          }`}
        >
          Шагнал олгох ({pendingManualReds.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("catalog")}
          className={`inline-flex items-center gap-1 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
            tab === "catalog"
              ? "bg-accent text-accent-fg"
              : "border border-border bg-surface text-text-muted hover:text-text"
          }`}
        >
          <FileText className="h-3.5 w-3.5" />
          <span>Судалгаа & Даалгавар ({tasks.length})</span>
          {flaggedTasksCount > 0 && (
            <span className="ml-0.5 rounded-full bg-danger px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
              {flaggedTasksCount}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setTab("creator_requests")}
          className={`inline-flex items-center gap-1 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
            tab === "creator_requests"
              ? "bg-accent text-accent-fg"
              : "border border-border bg-surface text-text-muted hover:text-text"
          }`}
        >
          <UserCheck className="h-3.5 w-3.5" />
          Эрхийн хүсэлт ({pendingCreatorReqs.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("tickets")}
          className={`inline-flex items-center gap-1 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
            tab === "tickets"
              ? "bg-accent text-accent-fg"
              : "border border-border bg-surface text-text-muted hover:text-text"
          }`}
        >
          <LifeBuoy className="h-3.5 w-3.5" />
          Тусламж ({openTickets.length + waitingOfferwallTickets.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("create")}
          className={`inline-flex items-center gap-1 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
            tab === "create"
              ? "bg-accent text-accent-fg"
              : "border border-border bg-surface text-text-muted hover:text-text"
          }`}
        >
          <PlusCircle className="h-3.5 w-3.5" />
          Шинэ даалгавар / Судалгаа
        </button>
        <button
          type="button"
          onClick={() => setTab("marketing")}
          className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
            tab === "marketing"
              ? "bg-accent text-accent-fg"
              : "border border-border bg-surface text-text-muted hover:text-text"
          }`}
        >
          Тайлан, Баннер & Захиалга ({newOrdersCount})
        </button>
        <button
          type="button"
          onClick={() => {
            setTab("fraud");
            void loadFraudRadar();
          }}
          className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
            tab === "fraud"
              ? "bg-accent text-accent-fg"
              : "border border-border bg-surface text-text-muted hover:text-text"
          }`}
        >
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
          Эрсдэлийн хяналт ({fraudRadar.length})
        </button>
      </div>

      {/* Tab 1: Submissions & Fraud Monitor */}
      {tab === "submissions" && (
        <section className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setSubFilter("pending")}
              className={`rounded-full px-3 py-1 text-xs font-medium cursor-pointer ${
                subFilter === "pending"
                  ? "bg-accent text-accent-fg"
                  : "border border-border bg-surface text-text-muted hover:text-text"
              }`}
            >
              Хүлээгдэж буй ({pendingSubs.length})
            </button>
            <button
              type="button"
              onClick={() => setSubFilter("approved")}
              className={`rounded-full px-3 py-1 text-xs font-medium cursor-pointer ${
                subFilter === "approved"
                  ? "bg-accent text-accent-fg"
                  : "border border-border bg-surface text-text-muted hover:text-text"
              }`}
            >
              Амжилттай ({approvedSubs.length})
            </button>
            <button
              type="button"
              onClick={() => setSubFilter("rejected")}
              className={`rounded-full px-3 py-1 text-xs font-medium cursor-pointer ${
                subFilter === "rejected"
                  ? "bg-accent text-accent-fg"
                  : "border border-border bg-surface text-text-muted hover:text-text"
              }`}
            >
              Сэжигтэй / Татгалзсан ({rejectedSubs.length})
            </button>
          </div>

          {visibleSubs.length === 0 ? (
            <div className="rounded-xl border border-border bg-surface p-6 text-center text-sm text-text-muted">
              Энэ ангилалд илгээлт алга.
            </div>
          ) : (
            visibleSubs.map((sub) => (
              <div
                key={sub.id}
                className="rounded-xl border border-border bg-surface p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-bold text-text">{sub.userName}</span>
                    {bannedUserIds.includes(sub.userId) && (
                      <span className="rounded-full bg-rose-500/15 px-2 py-0.5 text-[10px] font-semibold text-rose-500">
                        Блоклосон
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => void toggleBanUser(sub.userId)}
                      className="inline-flex items-center gap-1 rounded border border-border px-1.5 py-0.5 text-[10px] font-medium text-text-muted hover:border-rose-500/50 hover:text-rose-500 cursor-pointer"
                    >
                      <Ban className="h-3 w-3" />
                      {bannedUserIds.includes(sub.userId)
                        ? "Блок гаргах"
                        : "Блоклох"}
                    </button>
                    <span className="text-accent font-semibold">
                      +{formatPoints(sub.rewardPoints)} оноо
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        sub.aiVerified
                          ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                          : "bg-surface-2 text-text-muted"
                      }`}
                    >
                      {sub.aiVerified ? "AI баталгаажсан" : "Гар шалгалт"}
                    </span>
                    {typeof sub.qualityScore === "number" && (
                      <span className="rounded bg-surface-2 px-1.5 py-0.5 text-[10px] font-semibold text-text">
                        Чанар: {sub.qualityScore}/100
                      </span>
                    )}
                    {typeof sub.durationSec === "number" && (
                      <span className="rounded bg-surface-2 px-1.5 py-0.5 text-[10px] text-text-muted">
                        Хугацаа: {sub.durationSec}с
                      </span>
                    )}
                    {sub.deviceHash && (
                      <span className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] text-text-muted">
                        Төхөөрөмж:{sub.deviceHash.slice(0, 8)}
                      </span>
                    )}
                    {sub.proofImageHash && (
                      <span className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] text-text-muted">
                        SHA256:{sub.proofImageHash.slice(0, 8)}
                      </span>
                    )}
                  </div>
                  <p className="text-sm font-semibold text-text">
                    {sub.taskTitle}
                  </p>
                  <p className="text-xs text-text-muted">{sub.proofText}</p>
                  {sub.fraudFlags && sub.fraudFlags.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {sub.fraudFlags.map((flag) => (
                        <span
                          key={flag}
                          className="rounded-md bg-rose-500/15 px-2 py-0.5 text-[10px] font-semibold text-rose-500"
                        >
                          {flag}
                        </span>
                      ))}
                    </div>
                  )}
                  {sub.aiVerificationNote && (
                    <p className="text-[11px] text-accent">
                      Шалгалтын тэмдэглэл: {sub.aiVerificationNote}
                    </p>
                  )}
                  {(() => {
                    const safeProofImg = sanitizeImageDataUrl(
                      sub.proofImageDataUrl
                    );
                    return safeProofImg ? (
                      <>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={safeProofImg}
                          alt="Баталгаажуулах зураг"
                          loading="lazy"
                          className="mt-2 max-h-40 rounded-lg border border-border"
                        />
                      </>
                    ) : null;
                  })()}
                </div>

                {sub.status === "pending" && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await approveSubmission(sub.id);
                        setToast(res.message);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Зөвшөөрөх
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await rejectSubmission(sub.id);
                        setToast(res.message);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 px-3 py-1.5 text-xs font-semibold text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                      Татгалзах
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </section>
      )}

      {/* Tab 2: Redemptions History & Payout Management */}
      {tab === "redemptions" && (
        <section className="space-y-3">
          {/* Manual (Roblox & Bank IBAN) vs Automated G2Bulk Split */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface p-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setRedQueueMode("manual");
                  setRedFilter("pending");
                }}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  redQueueMode === "manual"
                    ? "bg-accent text-accent-fg"
                    : "text-text-muted hover:bg-surface-2 hover:text-text"
                }`}
              >
                Гар олголт: Roblox & Данс ({pendingManualReds.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setRedQueueMode("auto");
                  setRedFilter("paid");
                }}
                className={`inline-flex items-center gap-1 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  redQueueMode === "auto"
                    ? "bg-accent text-accent-fg"
                    : "text-text-muted hover:bg-surface-2 hover:text-text"
                }`}
              >
                <Zap className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Автомат цэнэглэлт (API) түүх ({autoGameReds.length})</span>
              </button>
            </div>

            {redQueueMode === "manual" && (
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    { key: "all" as const, label: "Бүгд" },
                    { key: "roblox" as const, label: "Roblox Robux" },
                    { key: "bank" as const, label: "Дансан шилжүүлэг" },
                  ]
                ).map((cat) => (
                  <button
                    key={cat.key}
                    type="button"
                    onClick={() => setManualCategoryFilter(cat.key)}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                      manualCategoryFilter === cat.key
                        ? "border border-border-strong bg-surface-2 text-text"
                        : "border border-border bg-surface-2 text-text-muted hover:text-text"
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {redQueueMode === "manual" ? (
            <div className="rounded-xl border border-accent-border/70 bg-accent-soft/40 px-4 py-2.5 text-xs text-text-muted">
              <strong className="text-text">Гар олголтын дараалал:</strong> Энд
              зөвхөн <strong className="text-text">Roblox Robux</strong> болон{" "}
              <strong className="text-text">Банкны IBAN шилжүүлэг</strong>{" "}
              харагдана. MLBB, PUBG, Free Fire гэх мэт тоглоомын цэнэглэлтүүд
              API-аар автоматаар олгогддог тул Автомат API түүх хэсэгт тусдаа
              харагдана.
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent-border bg-surface-2 px-4 py-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <Zap
                  className="h-4 w-4 text-accent-text shrink-0"
                  aria-hidden="true"
                />
                <span className="font-bold text-text">Автомат цэнэглэлт (API) Холболт</span>
                {g2bulkStatus?.configured ? (
                  g2bulkStatus.error ? (
                    <span className="text-danger">{g2bulkStatus.error}</span>
                  ) : (
                    <span className="rounded-md bg-good/15 px-2.5 py-0.5 font-mono font-bold text-good tabular-nums">
                      Үлдэгдэл: ${g2bulkStatus.balanceUsd.toFixed(2)} USD
                      {g2bulkStatus.accountName
                        ? ` · ${g2bulkStatus.accountName}`
                        : ""}
                    </span>
                  )
                ) : (
                  <span className="text-text-muted">
                    {g2bulkLoading ? "Шалгаж байна..." : "Тохируулаагүй байна"}
                  </span>
                )}
              </div>
              <button
                type="button"
                disabled={g2bulkLoading}
                onClick={() => void fetchG2BulkStatus()}
                className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-border bg-surface px-2.5 text-[11px] font-semibold text-text hover:border-accent-border cursor-pointer disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3 w-3 ${g2bulkLoading ? "animate-spin" : ""}`}
                  aria-hidden="true"
                />
                <span>Шинэчлэх</span>
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="ink-card p-3.5">
              <p className="text-[11px] text-text-muted">Хүлээгдэж буй</p>
              <p className="font-mono text-sm font-bold text-text mt-1 tabular-nums">
                {pendingReds.length} хүсэлт · {formatPoints(pendingPointsTotal)}{" "}
                оноо
              </p>
              <p className="font-mono text-[11px] text-gold mt-0.5 tabular-nums">
                {formatMnt(pointsToMnt(pendingPointsTotal))}
              </p>
            </div>
            <div className="ink-card p-3.5">
              <p className="text-[11px] text-text-muted">Нийт олгосон</p>
              <p className="font-mono text-sm font-bold text-text mt-1 tabular-nums">
                {paidReds.length} шагнал · {formatPoints(paidPointsTotal)} оноо
              </p>
              <p className="font-mono text-[11px] text-good mt-0.5 tabular-nums">
                {formatMnt(pointsToMnt(paidPointsTotal))}
              </p>
            </div>
            <div className="ink-card p-3.5">
              <p className="text-[11px] text-text-muted">
                Буцаасан / Цуцалсан
              </p>
              <p className="font-mono text-sm font-bold text-text mt-1 tabular-nums">
                {refundedReds.length + cancelledReds.length} хүсэлт ·{" "}
                {formatPoints(returnedPointsTotal)} оноо
              </p>
              <p className="text-[11px] text-text-muted mt-0.5 tabular-nums">
                Буцаагдсан: {refundedReds.length} · Цуцалсан:{" "}
                {cancelledReds.length}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                {
                  key: "pending" as const,
                  label: `Хүлээгдэж буй (${pendingReds.length})`,
                },
                {
                  key: "processing" as const,
                  label: `Боловсруулж байна (${processingReds.length})`,
                },
                {
                  key: "paid" as const,
                  label: `Олгосон (${paidReds.length})`,
                },
                {
                  key: "refunded" as const,
                  label: `Буцаагдсан (${refundedReds.length})`,
                },
                {
                  key: "cancelled" as const,
                  label: `Цуцалсан (${cancelledReds.length})`,
                },
              ]
            ).map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setRedFilter(f.key)}
                className={`rounded-full px-3 py-1 text-xs font-medium cursor-pointer ${
                  redFilter === f.key
                    ? "bg-accent text-accent-fg"
                    : "border border-border bg-surface text-text-muted hover:text-text"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {visibleReds.length === 0 ? (
            <div className="rounded-xl border border-border bg-surface p-6 text-center text-sm text-text-muted">
              Энэ ангилалд шагнал таталтын түүх алга.
            </div>
          ) : (
            visibleReds.map((red) => (
              <div
                key={red.id}
                className="rounded-xl border border-border bg-surface p-4 space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-bold text-text">
                        {red.rewardTitle}{" "}
                        <span className="text-xs font-normal text-text-muted">
                          ({red.userName})
                        </span>
                      </p>
                      {bannedUserIds.includes(red.userId) && (
                        <span className="rounded-full bg-rose-500/15 px-2 py-0.5 text-[10px] font-semibold text-rose-500">
                          Блоклосон
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => void toggleBanUser(red.userId)}
                        className="inline-flex items-center gap-1 rounded border border-border px-1.5 py-0.5 text-[10px] font-medium text-text-muted hover:border-rose-500/50 hover:text-rose-500 cursor-pointer"
                      >
                        <Ban className="h-3 w-3" />
                        {bannedUserIds.includes(red.userId)
                          ? "Блок гаргах"
                          : "Блоклох"}
                      </button>
                    </div>
                    <p className="text-xs text-accent font-mono mt-0.5">
                      Илгээх хаяг/ID: {red.destination}
                    </p>
                    <p className="text-[11px] text-text-muted mt-0.5">
                      Огноо: {red.createdAt.slice(0, 16).replace("T", " ")}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 self-start sm:self-center">
                    <span className="text-xs font-semibold text-text-muted">
                      {formatPoints(red.pointsCost)} оноо (
                      {formatMnt(pointsToMnt(red.pointsCost))})
                    </span>
                    {red.status !== "pending" && (
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          red.status === "paid"
                            ? "bg-emerald-500/15 text-emerald-500"
                            : red.status === "processing"
                              ? "bg-accent-soft text-accent-text"
                              : red.status === "refunded"
                                ? "bg-rose-500/15 text-rose-500"
                                : "border border-border bg-surface-2 text-text-muted"
                        }`}
                      >
                        {red.status === "paid"
                          ? "Олгосон"
                          : red.status === "processing"
                            ? "Боловсруулж байна"
                            : red.status === "refunded"
                              ? "Буцаагдсан"
                              : "Цуцалсан"}
                      </span>
                    )}
                  </div>
                </div>

                {red.status === "pending" ? (
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={deliveryNotes[red.id] ?? ""}
                      onChange={(e) =>
                        setDeliveryNotes((prev) => ({
                          ...prev,
                          [red.id]: e.target.value,
                        }))
                      }
                      placeholder="Redeem PIN код эсвэл шилжүүлгийн тэмдэглэл (сонголтоор)"
                      className="flex-1 rounded-lg border border-border bg-surface-2 px-3 py-1.5 text-xs text-text focus:outline-none focus:ring-2 focus:ring-accent"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      {redQueueMode === "auto" &&
                        supportedG2BulkKeys.includes(red.rewardKey) && (
                          <button
                            type="button"
                            disabled={g2bulkFulfillingId === red.id}
                            onClick={() => void handleG2BulkAutoFulfill(red)}
                            className="inline-flex items-center gap-1 rounded-lg border border-good/40 bg-good/15 px-3.5 py-1.5 text-xs font-semibold text-good hover:bg-good/20 cursor-pointer disabled:opacity-50"
                          >
                            {g2bulkFulfillingId === red.id ? (
                              <Loader2
                                className="h-3.5 w-3.5 animate-spin"
                                aria-hidden="true"
                              />
                            ) : (
                              <Zap className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            <span>Автомат илгээх (API)</span>
                          </button>
                        )}
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await markRedemptionPaid(
                            red.id,
                            deliveryNotes[red.id]
                          );
                          setToast(res.message);
                        }}
                        className="rounded-lg bg-accent px-3.5 py-1.5 text-xs font-semibold text-accent-fg hover:bg-accent-hover cursor-pointer"
                      >
                        Олгосон
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await refundRedemption(
                            red.id,
                            deliveryNotes[red.id]
                          );
                          setToast(res.message);
                        }}
                        className="rounded-lg border border-rose-500/40 px-3 py-1.5 text-xs font-semibold text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                      >
                        Цуцалж буцаах
                      </button>
                    </div>
                  </div>
                ) : red.status === "processing" ? (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg bg-surface-2 px-3 py-2 text-xs">
                    <p className="text-text-muted">
                      Тэмдэглэл:{" "}
                      <span className="font-mono font-semibold text-text">
                        {red.deliveryNote || "Автомат системээр боловсруулж байна"}
                      </span>
                    </p>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={g2bulkFulfillingId === red.id}
                        onClick={async () => {
                          setG2bulkFulfillingId(red.id);
                          try {
                            const resp = await fetch(
                              "/api/internal/fulfillment/track",
                              {
                                method: "POST",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({ redemptionId: red.id }),
                              }
                            );
                            const data = (await resp.json().catch(() => ({}))) as {
                              ok?: boolean;
                              status?: string;
                              deliveryNote?: string;
                              finalizedInDb?: boolean;
                              error?: string;
                            };
                            if (!resp.ok || !data.ok) {
                              setToast(data.error ?? "Төлөв шалгаж чадсангүй.");
                              return;
                            }
                            if (data.status === "COMPLETED") {
                              if (data.finalizedInDb) {
                                await refreshAdminData();
                              } else {
                                await markRedemptionPaid(
                                  red.id,
                                  data.deliveryNote ?? red.deliveryNote
                                );
                              }
                              setToast(`Амжилттай олгогдлоо! ${data.deliveryNote ?? ""}`);
                            } else if (data.status === "FAILED") {
                              await refreshAdminData();
                              setToast(`Амжилтгүй — оноо буцаагдлаа. ${data.deliveryNote ?? ""}`);
                            } else {
                              setToast(data.deliveryNote ?? "Одоогоор боловсруулж байна.");
                            }
                          } catch {
                            setToast("Сервертэй холбогдож чадсангүй.");
                          } finally {
                            setG2bulkFulfillingId(null);
                          }
                        }}
                        className="rounded-lg border border-accent-border bg-accent-soft px-3 py-1 text-[11px] font-semibold text-accent-text hover:opacity-90 cursor-pointer disabled:opacity-50"
                      >
                        {g2bulkFulfillingId === red.id ? "Шалгаж байна…" : "Төлөв шалгах"}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await markRedemptionPaid(
                            red.id,
                            deliveryNotes[red.id] || red.deliveryNote
                          );
                          setToast(res.message);
                        }}
                        className="rounded-lg bg-accent px-3 py-1 text-[11px] font-semibold text-accent-fg hover:bg-accent-hover cursor-pointer"
                      >
                        Гараар олгосон болгох
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await refundRedemption(
                            red.id,
                            deliveryNotes[red.id] || "Захиалга амжилтгүй — оноо буцаагдлаа"
                          );
                          setToast(res.message);
                        }}
                        className="rounded-lg border border-rose-500/40 px-3 py-1 text-[11px] font-semibold text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                      >
                        Цуцалж буцаах
                      </button>
                    </div>
                  </div>
                ) : (
                  red.deliveryNote && (
                    <p className="rounded-lg bg-surface-2 px-3 py-2 text-xs text-text-muted">
                      Тэмдэглэл / PIN:{" "}
                      <span className="font-mono font-semibold text-text">
                        {red.deliveryNote}
                      </span>
                    </p>
                  )
                )}
              </div>
            ))
          )}
        </section>
      )}

      {/* Tab 2a: Survey & Task Question Inspector */}
      {tab === "catalog" && (
        <section className="space-y-3">
          {/* Dual AI Engine Status Card (Gemini Primary + NVIDIA NIM Fallback) */}
          <div className="rounded-xl border border-accent-border bg-surface-2 p-3.5 space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <ShieldCheck
                  className="h-4 w-4 text-accent-text shrink-0"
                  aria-hidden="true"
                />
                <span className="font-bold text-text">
                  AI Шалгалтын хөдөлгүүр (Үндсэн + Нөөц AI систем)
                </span>
                {aiStatus && (
                  <span className="rounded-md border border-border bg-surface px-2 py-0.5 font-mono text-[10px] font-semibold text-text-muted">
                    Горим: {aiStatus.mode}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={aiStatusLoading}
                  onClick={() => void fetchAiStatus()}
                  className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-border bg-surface px-2.5 text-[11px] font-semibold text-text hover:border-accent-border cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3 w-3 ${aiStatusLoading ? "animate-spin" : ""}`}
                    aria-hidden="true"
                  />
                  <span>Төлөв</span>
                </button>
                <button
                  type="button"
                  disabled={aiTesting}
                  onClick={() => void runAdminAiTest("auto")}
                  className="inline-flex min-h-[30px] items-center gap-1 rounded-lg bg-accent px-2.5 text-[11px] font-bold text-accent-fg hover:opacity-95 cursor-pointer disabled:opacity-50"
                >
                  {aiTesting ? (
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  ) : (
                    <Zap className="h-3 w-3" aria-hidden="true" />
                  )}
                  <span>{aiTesting ? "Тестлэж байна…" : "Шууд тестлэх"}</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <span
                className={`rounded-md px-2.5 py-0.5 font-semibold ${
                  aiStatus?.geminiConfigured
                    ? aiStatus.geminiCoolingDownSec > 0
                      ? "bg-gold/15 text-gold"
                      : "bg-good/15 text-good"
                    : "bg-surface text-text-muted border border-border"
                }`}
              >
                Gemini:{" "}
                {aiStatus?.geminiConfigured
                  ? aiStatus.geminiCoolingDownSec > 0
                    ? `Хүлээж байна (${aiStatus.geminiCoolingDownSec}с)`
                    : "Холбогдсон"
                  : "Тохируулаагүй"}
              </span>
              <span
                className={`rounded-md px-2.5 py-0.5 font-semibold ${
                  aiStatus?.nvidiaConfigured
                    ? aiStatus.nvidiaCoolingDownSec > 0
                      ? "bg-gold/15 text-gold"
                      : "bg-good/15 text-good"
                    : "bg-surface text-text-muted border border-border"
                }`}
              >
                Нөөц AI систем:{" "}
                {aiStatus?.nvidiaConfigured
                  ? aiStatus.nvidiaCoolingDownSec > 0
                    ? `Хүлээж байна (${aiStatus.nvidiaCoolingDownSec}с)`
                    : "Холбогдсон (Auto-Fallback)"
                  : "Түлхүүр оруулаагүй"}
              </span>
              {aiStatus && (
                <span className="font-mono text-[10px] text-text-muted tabular-nums">
                  Дуудалт G:{aiStatus.telemetry.geminiCalls} / N:
                  {aiStatus.telemetry.nvidiaCalls} · Шилжилт:{" "}
                  {aiStatus.telemetry.failovers}
                  {aiStatus.telemetry.lastEngine
                    ? ` · Сүүлд: ${aiStatus.telemetry.lastEngine} (${aiStatus.telemetry.lastModel ?? "-"})`
                    : ""}
                </span>
              )}
            </div>

            {aiTestResult && (
              <p
                className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-medium ${
                  aiTestResult.ok
                    ? "border-good/35 bg-good/10 text-good"
                    : "border-danger/35 bg-danger/10 text-danger"
                }`}
              >
                {aiTestResult.ok ? "✓" : "✕"} {aiTestResult.engine} ·{" "}
                <span className="font-mono">{aiTestResult.model}</span> ·{" "}
                {aiTestResult.latencyMs}ms — {aiTestResult.note}
              </p>
            )}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 rounded-xl border border-border bg-surface px-3.5 min-h-[42px] flex-1 max-w-md focus-within:border-accent-border">
              <Search
                className="h-4 w-4 text-text-muted shrink-0"
                aria-hidden="true"
              />
              <input
                type="search"
                value={catalogSearch}
                onChange={(e) => setCatalogSearch(e.target.value)}
                placeholder="Судалгааны нэр, асуулт, холбоосоор хайх…"
                className="w-full bg-transparent text-xs text-text placeholder:text-text-subtle focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { key: "all" as const, label: `Бүгд (${tasks.length})` },
                  {
                    key: "active" as const,
                    label: `Идэвхтэй (${tasks.filter((t) => t.isActive !== false).length})`,
                  },
                  {
                    key: "paused" as const,
                    label: `Зогсоосон (${tasks.filter((t) => t.isActive === false).length})`,
                  },
                  {
                    key: "flagged" as const,
                    label: `Эрсдэлтэй (${flaggedTasksCount})`,
                  },
                ]
              ).map((f) => (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setCatalogFilter(f.key)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold cursor-pointer ${
                    catalogFilter === f.key
                      ? "bg-accent text-accent-fg"
                      : "border border-border bg-surface text-text-muted hover:text-text"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {visibleCatalogTasks.length === 0 ? (
            <div className="rounded-xl border border-border bg-surface p-6 text-center text-xs text-text-muted">
              Хайлт болон шүүлтүүрт тохирох судалгаа/даалгавар олдсонгүй.
            </div>
          ) : (
            <div className="space-y-3">
              {visibleCatalogTasks.map(
                ({ task: t, campaignAudit, urlAudit, hasRisk, riskReasons }) => {
                  const isActive = t.isActive !== false;
                  const isExpanded = Boolean(expandedTaskIds[t.id]);
                  const qList = t.questions ?? [];
                  const flaggedIndexSet = new Set(
                    campaignAudit.matchedQuestions.map((m) => m.index)
                  );

                  return (
                    <div
                      key={t.id}
                      className={`rounded-xl border p-4 space-y-3 ${
                        hasRisk
                          ? "border-danger/60 bg-danger/5"
                          : "border-border bg-surface"
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="rounded-md border border-accent-border bg-accent-soft px-2 py-0.5 text-[10px] font-bold text-accent-text">
                              {t.category === "survey"
                                ? "Судалгаа"
                                : t.category === "quiz"
                                  ? "Сорил"
                                  : "Даалгавар"}
                            </span>
                            <span
                              className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                                isActive
                                  ? "bg-good/15 text-good"
                                  : "bg-gold/15 text-gold"
                              }`}
                            >
                              {isActive ? "Идэвхтэй" : "Зогсоосон"}
                            </span>
                            {hasRisk ? (
                              <span className="inline-flex items-center gap-1 rounded-md bg-danger/15 px-2 py-0.5 text-[10px] font-bold text-danger">
                                <ShieldAlert className="h-3 w-3" />
                                Анхаар: {riskReasons.length} зөрчил
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-md bg-good/15 px-2 py-0.5 text-[10px] font-semibold text-good">
                                <ShieldCheck className="h-3 w-3" />
                                Линк/PII цэвэр
                              </span>
                            )}
                            <span className="text-[11px] text-text-muted">
                              {t.creatorUserId
                                ? `Захиалагч: ${t.creatorUserId.slice(0, 8)}…`
                                : "Админ үүсгэсэн"}
                            </span>
                          </div>

                          <h3 className="text-sm font-bold text-text">
                            {t.title}
                          </h3>
                          <p className="text-xs text-text-muted">
                            {t.description}
                          </p>
                          <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-text-muted tabular-nums">
                            <span>
                              Шагнал:{" "}
                              <strong className="font-mono text-accent-text">
                                +{formatPoints(t.rewardPoints)} оноо
                              </strong>
                            </span>
                            <span>
                              Квот:{" "}
                              <strong className="font-mono text-text">
                                {t.quotaUsed}/{t.quotaTotal}
                              </strong>
                            </span>
                            <span>Асуулт: {qList.length}</span>
                            <span>
                              Зорилтот:{" "}
                              {formatTargetAgeLabel(t.targetAgeGroup)} ·{" "}
                              {formatTargetOccupationLabel(t.targetOccupation)}
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedTaskIds((prev) => ({
                                ...prev,
                                [t.id]: !prev[t.id],
                              }))
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-accent-border bg-accent-soft px-3 py-1.5 text-xs font-semibold text-accent-text hover:opacity-90 cursor-pointer"
                          >
                            {isExpanded ? (
                              <ChevronUp className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5" />
                            )}
                            <span>
                              {isExpanded
                                ? "Хураах"
                                : `Асуулт & Линк шалгах (${qList.length})`}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => void toggleTaskActive(t.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface-2 px-2.5 py-1.5 text-xs font-semibold text-text hover:border-accent cursor-pointer"
                          >
                            {isActive ? (
                              <>
                                <PauseCircle className="h-3.5 w-3.5 text-gold" />
                                Зогсоох
                              </>
                            ) : (
                              <>
                                <PlayCircle className="h-3.5 w-3.5 text-good" />
                                Сэргээх
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              void deleteTask(t.id);
                              setToast(`«${t.title}» устгагдлаа.`);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-danger/40 px-2.5 py-1.5 text-xs font-semibold text-danger hover:bg-danger/10 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Устгах
                          </button>
                        </div>
                      </div>

                      {hasRisk && (
                        <div className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger space-y-1">
                          <p className="font-bold">
                            Илэрсэн аюулгүй байдлын анхааруулга:
                          </p>
                          <ul className="list-disc pl-4 space-y-0.5">
                            {riskReasons.map((r, rIdx) => (
                              <li key={rIdx}>{r}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {isExpanded && (
                        <div className="border-t border-border pt-3 space-y-3">
                          {t.instructions && (
                            <div className="rounded-lg bg-surface-2 px-3 py-2 text-xs">
                              <span className="font-semibold text-text">
                                Заавар:{" "}
                              </span>
                              <span className="text-text-muted">
                                {t.instructions}
                              </span>
                            </div>
                          )}

                          {t.externalUrl && (
                            <div
                              className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
                                urlAudit.ok
                                  ? "border-border bg-surface-2"
                                  : "border-danger/50 bg-danger/10"
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <Globe
                                  className="h-3.5 w-3.5 shrink-0 text-text-muted"
                                  aria-hidden="true"
                                />
                                <span className="font-semibold text-text shrink-0">
                                  Гадаад холбоос:
                                </span>
                                <code className="font-mono text-[11px] text-accent-text break-all">
                                  {t.externalUrl}
                                </code>
                              </div>
                              <span
                                className={`rounded px-2 py-0.5 text-[10px] font-bold shrink-0 ${
                                  urlAudit.ok
                                    ? "bg-good/15 text-good"
                                    : "bg-danger/20 text-danger"
                                }`}
                              >
                                {urlAudit.ok
                                  ? "HTTPS баталгаат"
                                  : "Фишинг эрсдэлтэй"}
                              </span>
                            </div>
                          )}

                          {qList.length === 0 ? (
                            <p className="text-xs text-text-muted">
                              Энэ даалгавар нь бүтэцлэгдсэн асуултгүй (гадны
                              эсвэл энгийн даалгавар).
                            </p>
                          ) : (
                            <div className="space-y-2">
                              <p className="text-[11px] font-bold uppercase tracking-wider text-text-subtle">
                                Бүх асуулт ба сонголтууд ({qList.length})
                              </p>
                              {qList.map((q, qIdx) => {
                                const qFlagged = flaggedIndexSet.has(qIdx);
                                return (
                                  <div
                                    key={q.id || qIdx}
                                    className={`rounded-lg border p-3 text-xs space-y-1.5 ${
                                      qFlagged
                                        ? "border-danger/50 bg-danger/10"
                                        : "border-border bg-surface-2"
                                    }`}
                                  >
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <div className="flex items-center gap-1.5">
                                        <span className="font-mono font-bold text-accent-text">
                                          #{qIdx + 1}
                                        </span>
                                        <span className="rounded bg-surface px-1.5 py-0.5 text-[10px] font-semibold text-text-muted border border-border">
                                          {q.type === "single"
                                            ? "Сонголттой"
                                            : "Нээлттэй бичвэр"}
                                        </span>
                                        {q.trapExpectedValue && (
                                          <span className="rounded bg-gold/15 px-1.5 py-0.5 text-[10px] font-bold text-gold">
                                            Урхи асуулт · Зөв:{" "}
                                            {q.trapExpectedValue}
                                          </span>
                                        )}
                                        {(() => {
                                          const correctList =
                                            Array.isArray(q.correctAnswers) &&
                                            q.correctAnswers.length > 0
                                              ? q.correctAnswers
                                              : q.correctAnswer
                                                ? [q.correctAnswer]
                                                : [];
                                          if (correctList.length === 0) {
                                            return null;
                                          }
                                          return (
                                            <span className="rounded bg-good/15 px-1.5 py-0.5 text-[10px] font-bold text-good">
                                              Зөв хариулт:{" "}
                                              {correctList.join(" · ")}
                                            </span>
                                          );
                                        })()}
                                        {qFlagged && (
                                          <span className="inline-flex items-center gap-1 rounded bg-danger/20 px-1.5 py-0.5 text-[10px] font-bold text-danger">
                                            <Link2 className="h-3 w-3" />
                                            Хориотой агуулга/Линк илэрсэн
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                    <p className="font-semibold text-text">
                                      {q.prompt}
                                    </p>
                                    {sanitizeImageDataUrl(q.imageUrl) && (
                                      <div className="pt-1">
                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                        <img
                                          src={sanitizeImageDataUrl(q.imageUrl)}
                                          alt={`Асуулт #${qIdx + 1}-ийн зураг`}
                                          className="max-h-28 rounded-lg border border-border object-contain bg-surface"
                                        />
                                      </div>
                                    )}
                                    {q.type === "single" &&
                                      Array.isArray(q.options) &&
                                      q.options.length > 0 && (
                                        <div className="flex flex-wrap gap-1.5 pt-1">
                                          {q.options.map((opt, optIdx) => {
                                            const correctList =
                                              Array.isArray(q.correctAnswers) &&
                                              q.correctAnswers.length > 0
                                                ? q.correctAnswers
                                                : q.correctAnswer
                                                  ? [q.correctAnswer]
                                                  : [];
                                            const isCorrectOpt =
                                              correctList.includes(opt);
                                            return (
                                              <span
                                                key={optIdx}
                                                className={`rounded-md border px-2 py-0.5 text-[11px] ${
                                                  isCorrectOpt
                                                    ? "border-good/50 bg-good/15 font-bold text-good"
                                                    : "border-border bg-surface text-text-muted"
                                                }`}
                                              >
                                                {isCorrectOpt ? "✓ " : ""}
                                                {opt}
                                              </span>
                                            );
                                          })}
                                        </div>
                                      )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                }
              )}
            </div>
          )}
        </section>
      )}

      {/* Tab 2b: Creator Access Requests (Accept / Reject) */}
      {tab === "creator_requests" && (
        <section className="space-y-3">
          {creatorRequests.length === 0 ? (
            <div className="rounded-xl border border-border bg-surface p-6 text-center text-sm text-text-muted">
              Асуулт болон захиалга оруулах эрхийн хүсэлт одоогоор алга.
            </div>
          ) : (
            creatorRequests.map((reqItem) => (
              <div
                key={reqItem.id}
                className="rounded-xl border border-border bg-surface p-4 space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-text">
                        {reqItem.orgName}
                      </span>
                      <span className="text-xs font-mono text-text-muted">
                        @{reqItem.username} ({reqItem.displayName})
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                          reqItem.status === "approved"
                            ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                            : reqItem.status === "rejected"
                              ? "bg-rose-500/15 text-rose-500"
                              : "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                        }`}
                      >
                        {reqItem.status === "approved"
                          ? "Зөвшөөрсөн"
                          : reqItem.status === "rejected"
                            ? "Татгалзсан"
                            : "Хүлээгдэж буй"}
                      </span>
                    </div>
                    <p className="text-xs text-accent mt-0.5">
                      Холбоо: {reqItem.contact}
                    </p>
                    <p className="text-xs text-text-muted mt-1 leading-relaxed">
                      Зорилго: {reqItem.purpose}
                    </p>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={reqNotes[reqItem.id] ?? reqItem.reviewNote ?? ""}
                    onChange={(e) =>
                      setReqNotes((prev) => ({
                        ...prev,
                        [reqItem.id]: e.target.value,
                      }))
                    }
                    placeholder="Тайлбар эсвэл татгалзсан шалтгаан (сонголтоор)"
                    className="flex-1 rounded-lg border border-border bg-surface-2 px-3 py-1.5 text-xs text-text focus:outline-none focus:ring-2 focus:ring-accent"
                  />
                  <div className="flex items-center gap-2 shrink-0">
                    {reqItem.status !== "approved" && (
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await reviewCreatorRequest(
                            reqItem.id,
                            "approved",
                            reqNotes[reqItem.id]
                          );
                          setToast(res.message);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                      >
                        <Check className="h-3.5 w-3.5" />
                        Зөвшөөрөх (Accept)
                      </button>
                    )}
                    {reqItem.status !== "rejected" && (
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await reviewCreatorRequest(
                            reqItem.id,
                            "rejected",
                            reqNotes[reqItem.id] || "Эрх цуцлагдсан / татгалзсан"
                          );
                          setToast(res.message);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 px-3 py-1.5 text-xs font-semibold text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                        {reqItem.status === "approved"
                          ? "Эрх цуцлах"
                          : "Татгалзах"}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))
          )}
        </section>
      )}

      {/* Tab 2c: Support Tickets */}
      {tab === "tickets" && (
        <section className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setTicketFilter("open")}
              className={`rounded-full px-3 py-1 text-xs font-medium cursor-pointer ${
                ticketFilter === "open"
                  ? "bg-accent text-accent-fg"
                  : "border border-border bg-surface text-text-muted hover:text-text"
              }`}
            >
              Нээлттэй ({openTickets.length})
            </button>
            <button
              type="button"
              onClick={() => setTicketFilter("waiting_offerwall")}
              className={`rounded-full px-3 py-1 text-xs font-medium cursor-pointer ${
                ticketFilter === "waiting_offerwall"
                  ? "bg-accent text-accent-fg"
                  : "border border-border bg-surface text-text-muted hover:text-text"
              }`}
            >
              Offerwall хүлээлт ({waitingOfferwallTickets.length})
            </button>
            <button
              type="button"
              onClick={() => setTicketFilter("resolved")}
              className={`rounded-full px-3 py-1 text-xs font-medium cursor-pointer ${
                ticketFilter === "resolved"
                  ? "bg-accent text-accent-fg"
                  : "border border-border bg-surface text-text-muted hover:text-text"
              }`}
            >
              Шийдвэрлэсэн ({resolvedTickets.length})
            </button>
            <button
              type="button"
              onClick={() => setTicketFilter("rejected")}
              className={`rounded-full px-3 py-1 text-xs font-medium cursor-pointer ${
                ticketFilter === "rejected"
                  ? "bg-accent text-accent-fg"
                  : "border border-border bg-surface text-text-muted hover:text-text"
              }`}
            >
              Татгалзсан ({rejectedTickets.length})
            </button>
          </div>

          {visibleTickets.length === 0 ? (
            <div className="rounded-xl border border-border bg-surface p-6 text-center text-sm text-text-muted">
              Энэ ангилалд тусламжийн хүсэлт алга.
            </div>
          ) : (
            visibleTickets.map((tk) => {
              const userSubs = submissions.filter(
                (s) => s.userId === tk.userId
              );
              const userFakeCount = supportTickets.filter(
                (t) => t.userId === tk.userId && t.isFakeClaim
              ).length;
              const isUserBanned = bannedUserIds.includes(tk.userId);
              const proofImg = tk.proofImageDataUrl
                ? sanitizeSupportImageUrl(tk.proofImageDataUrl)
                : null;
              const isOfferwallTicket = Boolean(
                tk.relatedTaskId?.startsWith("offerwall:") ||
                  /timewall|cpx|offerwall/i.test(
                    `${tk.subject} ${tk.relatedTaskTitle ?? ""}`
                  )
              );
              const waitRemainingHours =
                tk.waitUntil && nowMs > 0
                  ? Math.ceil((Date.parse(tk.waitUntil) - nowMs) / (1000 * 60 * 60))
                  : null;

              return (
                <div
                  key={tk.id}
                  className="rounded-xl border border-border bg-surface p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-bold text-text">
                          {tk.subject}{" "}
                          <span className="text-xs font-normal text-text-muted">
                            ({tk.userName})
                          </span>
                        </p>
                        {tk.relatedTaskTitle && (
                          <span className="rounded-full border border-accent-border bg-accent-soft px-2.5 py-0.5 text-[10px] font-semibold text-accent-text">
                            {tk.relatedTaskTitle}
                          </span>
                        )}
                        {tk.offerwallTxId && (
                          <span className="rounded-full border border-border bg-surface-2 px-2 py-0.5 font-mono text-[10px] text-text-muted">
                            ID: {tk.offerwallTxId}
                          </span>
                        )}
                        {tk.offerwallElapsed === "over_48h" && (
                          <span className="rounded-full border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-500">
                            48ц+ хэтэрсэн
                          </span>
                        )}
                        {tk.isFakeClaim && (
                          <span className="rounded-full border border-danger/35 bg-danger/10 px-2 py-0.5 text-[10px] font-bold text-danger">
                            Хуурамч хүсэлт
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-text-muted mt-0.5">
                        Төрөл:{" "}
                        {tk.category === "missing_points"
                          ? "Оноо ороогүй"
                          : tk.category === "payout"
                            ? "Шагнал таталт"
                            : "Бусад"}{" "}
                        · {tk.createdAt.slice(0, 16).replace("T", " ")}
                      </p>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        tk.status === "resolved"
                          ? "bg-emerald-500/15 text-emerald-500"
                          : tk.status === "rejected"
                            ? "bg-rose-500/15 text-rose-500"
                            : tk.status === "waiting_offerwall"
                              ? "border border-border-strong bg-surface-2 text-text"
                              : "bg-amber-500/15 text-amber-500"
                      }`}
                    >
                      {tk.status === "resolved"
                        ? "Шийдвэрлэсэн"
                        : tk.status === "rejected"
                          ? "Татгалзсан"
                          : tk.status === "waiting_offerwall"
                            ? "Offerwall хүлээлт (48ц)"
                            : "Нээлттэй"}
                    </span>
                  </div>

                  <p className="rounded-lg bg-surface-2 p-2.5 text-xs text-text-muted">
                    {tk.message}
                  </p>

                  {proofImg && (
                    <div className="space-y-1">
                      <p className="text-[11px] font-semibold text-text-muted">
                        Хэрэглэгчийн хавсаргасан баталгаа:
                      </p>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={proofImg}
                        alt="Хэрэглэгчийн нотолгоо"
                        className="max-h-44 w-auto rounded-lg border border-border object-contain"
                      />
                    </div>
                  )}

                  {/* Auto-Verification Evidence Box */}
                  <div className="rounded-xl border border-border bg-surface-2 p-3 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-text inline-flex items-center gap-1.5">
                        <ShieldCheck
                          className="h-3.5 w-3.5 text-accent-text"
                          aria-hidden="true"
                        />
                        Автомат шалгалтын мэдээлэл
                      </span>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono tabular-nums">
                        <span className="text-text-muted">
                          Оролдлого: {userSubs.length}
                        </span>
                        <span
                          className={
                            userFakeCount > 0
                              ? "font-bold text-rose-500"
                              : "text-text-muted"
                          }
                        >
                          Хуурамч анхааруулга: {userFakeCount}/3
                        </span>
                        {(userFakeCount >= 2 || isUserBanned) && (
                          <button
                            type="button"
                            onClick={() => toggleBanUser(tk.userId)}
                            className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold cursor-pointer ${
                              isUserBanned
                                ? "border-emerald-500/40 text-emerald-500 hover:bg-emerald-500/10"
                                : "border-rose-500/40 text-rose-500 hover:bg-rose-500/10"
                            }`}
                          >
                            {isUserBanned ? "Хориг гаргах" : "Хэрэглэгчийг хориглох"}
                          </button>
                        )}
                      </div>
                    </div>

                    {isOfferwallTicket && (
                      <div className="rounded-lg border border-accent-border/70 bg-accent-soft/50 px-3 py-2 text-[11px] text-text space-y-1">
                        <p className="font-semibold text-accent-text flex items-center gap-1.5">
                          <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>
                            Offerwall лог 1–2 хоног (24–48 цаг) саатаж ирдэг тул
                            шууд «Хуурамч» гэж бүү тэмдэглэ — «48ц хүлээлгэх»
                            товчоор хүлээлгээд Postback логийг дахин шалгана уу.
                          </span>
                        </p>
                        {tk.status === "waiting_offerwall" &&
                          waitRemainingHours !== null && (
                            <p className="font-mono font-bold text-text tabular-nums">
                              {waitRemainingHours > 0
                                ? `48ц хүлээлт: ~${waitRemainingHours} цаг үлдсэн`
                                : "48 цаг дууссан — TimeWall/CPX логийг дахин шалгаад шийдвэрлэнэ үү."}
                            </p>
                          )}
                      </div>
                    )}

                    {userSubs.length === 0 ? (
                      <p className="text-[11px] text-amber-500 font-medium inline-flex items-center gap-1">
                        <AlertTriangle
                          className="h-3.5 w-3.5 shrink-0"
                          aria-hidden="true"
                        />
                        Энэ хэрэглэгчийн систем дэх даалгавар/судалгааны оролдлогын
                        бүртгэл олдсонгүй.
                      </p>
                    ) : (
                      <div className="space-y-1">
                        {userSubs.slice(0, 4).map((s) => (
                          <div
                            key={s.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface px-2.5 py-1.5 text-[11px]"
                          >
                            <span className="font-medium text-text truncate max-w-[260px]">
                              {s.taskTitle}
                            </span>
                            <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
                              {typeof s.durationSec === "number" && (
                                <span className="text-text-muted">
                                  {s.durationSec}с
                                </span>
                              )}
                              {s.fraudFlags && s.fraudFlags.length > 0 && (
                                <span className="text-rose-500 font-semibold">
                                  [{s.fraudFlags.join(", ")}]
                                </span>
                              )}
                              <span
                                className={
                                  s.status === "approved"
                                    ? "font-bold text-emerald-500"
                                    : s.status === "rejected"
                                      ? "font-bold text-rose-500"
                                      : "font-bold text-amber-500"
                                }
                              >
                                {s.status}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {tk.status === "open" || tk.status === "waiting_offerwall" ? (
                    <div className="space-y-2.5">
                      {tk.status === "waiting_offerwall" && tk.adminReply && (
                        <p className="text-xs text-accent-text">
                          Одоогийн тайлбар: {tk.adminReply}
                        </p>
                      )}
                      <div className="flex flex-wrap gap-1.5">
                        {QUICK_TICKET_REPLIES.map((preset) => (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() => {
                              setTicketReplies((prev) => ({
                                ...prev,
                                [tk.id]: preset.text,
                              }));
                              if (preset.suggestFake) {
                                setMarkFakeByTicket((prev) => ({
                                  ...prev,
                                  [tk.id]: true,
                                }));
                              }
                            }}
                            className="rounded-full border border-border bg-surface-2 px-2.5 py-1 text-[11px] font-medium text-text-muted hover:text-text hover:border-accent-border transition-colors cursor-pointer"
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>

                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          value={ticketReplies[tk.id] ?? ""}
                          onChange={(e) =>
                            setTicketReplies((prev) => ({
                              ...prev,
                              [tk.id]: e.target.value,
                            }))
                          }
                          placeholder="Хэрэглэгчид өгөх тайлбар / хариу бичих..."
                          className="flex-1 rounded-lg border border-border bg-surface-2 px-3 py-1.5 text-xs text-text focus:outline-none focus:ring-2 focus:ring-accent"
                        />
                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          {tk.status === "open" && (
                            <button
                              type="button"
                              onClick={async () => {
                                const waitReply =
                                  (ticketReplies[tk.id] ?? "").trim() ||
                                  "Гадны Offerwall-ийн бүртгэл ба лог 1–2 хоног (24–48 цаг) саатаж ирдэг тул 48 цагийн хяналтын хүлээлтэд авлаа.";
                                const res = await replySupportTicket(
                                  tk.id,
                                  waitReply,
                                  { status: "waiting_offerwall" }
                                );
                                setToast(res.message);
                              }}
                              className="rounded-lg border border-accent-border bg-accent-soft px-3 py-1.5 text-xs font-semibold text-accent-text hover:bg-accent hover:text-accent-fg transition-colors cursor-pointer"
                            >
                              48ц хүлээлгэх
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await replySupportTicket(
                                tk.id,
                                ticketReplies[tk.id] ?? "",
                                { status: "resolved" }
                              );
                              setToast(res.message);
                            }}
                            className="rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 cursor-pointer"
                          >
                            Шийдвэрлэх
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await replySupportTicket(
                                tk.id,
                                ticketReplies[tk.id] ?? "",
                                {
                                  status: "rejected",
                                  markAsFake: Boolean(markFakeByTicket[tk.id]),
                                }
                              );
                              setToast(res.message);
                            }}
                            className="rounded-lg bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 cursor-pointer"
                          >
                            Татгалзах
                          </button>
                        </div>
                      </div>

                      <label className="inline-flex items-center gap-2 text-[11px] text-rose-500 font-medium cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={Boolean(markFakeByTicket[tk.id])}
                          onChange={(e) =>
                            setMarkFakeByTicket((prev) => ({
                              ...prev,
                              [tk.id]: e.target.checked,
                            }))
                          }
                          className="rounded border-border accent-rose-500"
                        />
                        <span>
                          Хуурамч хүсэлт гэж тэмдэглэх (+1 анхааруулга, цолны
                          далд оноо -40)
                        </span>
                      </label>
                    </div>
                  ) : (
                    tk.adminReply && (
                      <p
                        className={`text-xs ${
                          tk.status === "rejected"
                            ? "text-rose-500"
                            : "text-emerald-600 dark:text-emerald-400"
                        }`}
                      >
                        Хариу: {tk.adminReply}
                      </p>
                    )
                  )}
                </div>
              );
            })
          )}
        </section>
      )}

      {/* Tab 3: Create New Task or Survey (with Question Builder) */}
      {tab === "create" && (
        <form
          onSubmit={handleCreateTask}
          className="rounded-xl border border-border bg-surface p-5 space-y-4 max-w-2xl"
        >
          <div>
            <label className="block text-xs font-medium text-text mb-1">
              Гарчиг
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Жишээ: Оюутнуудын цахим сургалтын судалгаа"
              className="w-full rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm text-text focus:outline-none focus:ring-2 focus:ring-accent"
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-text mb-1">
                Төрөл
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as TaskCategory)}
                className="w-full rounded-lg border border-border bg-surface-2 px-2.5 py-2 text-xs text-text"
              >
                <option value="social">Сошиал</option>
                <option value="survey">Судалгаа</option>
                <option value="quiz">Богино сорил</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-text mb-1">
                Шагнал (оноо)
              </label>
              <input
                type="number"
                min={100}
                step={100}
                value={rewardPoints}
                onChange={(e) => setRewardPoints(Number(e.target.value))}
                className="w-full rounded-lg border border-border bg-surface-2 px-2.5 py-2 text-xs text-text"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-text mb-1">
                Нийт тоо
              </label>
              <input
                type="number"
                min={1}
                value={quotaTotal}
                onChange={(e) => setQuotaTotal(Number(e.target.value))}
                className="w-full rounded-lg border border-border bg-surface-2 px-2.5 py-2 text-xs text-text"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-text mb-1">
                Хугацаа (мин)
              </label>
              <input
                type="number"
                min={1}
                value={estimatedMinutes}
                onChange={(e) => setEstimatedMinutes(Number(e.target.value))}
                className="w-full rounded-lg border border-border bg-surface-2 px-2.5 py-2 text-xs text-text"
              />
            </div>
          </div>

          {/* Demographic & Device Targeting */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-text mb-1">
                Зорилтот насны бүлэг
              </label>
              <select
                value={targetAgeGroup}
                onChange={(e) =>
                  setTargetAgeGroup(e.target.value as AgeGroup | "all")
                }
                className="w-full rounded-lg border border-border bg-surface-2 px-2.5 py-2 text-xs text-text"
              >
                <option value="all">Бүх насныхан</option>
                {(Object.keys(AGE_GROUP_LABELS) as AgeGroup[]).map((k) => (
                  <option key={k} value={k}>
                    {AGE_GROUP_LABELS[k]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-text mb-1">
                Зорилтот ажил / сургалт
              </label>
              <select
                value={targetOccupation}
                onChange={(e) =>
                  setTargetOccupation(e.target.value as OccupationType | "all")
                }
                className="w-full rounded-lg border border-border bg-surface-2 px-2.5 py-2 text-xs text-text"
              >
                <option value="all">Бүх гишүүд</option>
                {(Object.keys(OCCUPATION_LABELS) as OccupationType[]).map((k) => (
                  <option key={k} value={k}>
                    {OCCUPATION_LABELS[k]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-text mb-1">
                Тохирох төхөөрөмж
              </label>
              <select
                value={platform}
                onChange={(e) => setPlatform(e.target.value as TaskPlatform)}
                className="w-full rounded-lg border border-border bg-surface-2 px-2.5 py-2 text-xs text-text"
              >
                <option value="all">Бүх төхөөрөмж</option>
                <option value="mobile">Зөвхөн Гар утас</option>
                <option value="desktop">Зөвхөн Веб / PC</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-text mb-1">
              Товч тайлбар
            </label>
            <input
              type="text"
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Юу хийхийг товч тайлбарлана уу"
              className="w-full rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm text-text"
            />
          </div>

          {category === "social" ? (
            <>
              <div>
                <label className="block text-xs font-medium text-text mb-1">
                  Гадаад холбоос (сонголтоор)
                </label>
                <input
                  type="url"
                  value={externalUrl}
                  onChange={(e) => setExternalUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm text-text"
                />
                {externalUrl.trim() &&
                  (() => {
                    const check = inspectTaskUrlSafety(externalUrl);
                    return !check.ok ? (
                      <p className="mt-1 text-[11px] font-semibold text-danger">
                        {check.reasons[0]}
                      </p>
                    ) : null;
                  })()}
              </div>

              <div>
                <label className="block text-xs font-medium text-text mb-1">
                  Алхамчилсан заавар
                </label>
                <textarea
                  rows={3}
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  placeholder="1. Холбоосоор орно..."
                  className="w-full rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm text-text"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-text mb-1">
                  Баталгаажуулалтын горим
                </label>
                <select
                  value={verificationMode}
                  onChange={(e) =>
                    setVerificationMode(e.target.value as VerificationMode)
                  }
                  className="w-full rounded-lg border border-border bg-surface-2 px-3 py-2 text-xs text-text"
                >
                  <option value="ai_proof">
                    AI зураг + SHA-256 давхардал шалгагч (TikTok / FB / IG)
                  </option>
                  <option value="telegram">
                    Telegram Bot · 100% Автомат гишүүнчлэл шалгах
                  </option>
                  <option value="manual">Энгийн гар шалгалт</option>
                </select>
              </div>

              {verificationMode === "ai_proof" && (
                <div>
                  <label className="block text-xs font-medium text-text mb-1">
                    Зорилтот хуудас / сувгийн нэр (AI тулгаж шалгана)
                  </label>
                  <input
                    type="text"
                    value={targetHandle}
                    onChange={(e) => setTargetHandle(e.target.value)}
                    placeholder="Жишээ: @mongolgaming_mn"
                    className="w-full rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm text-text"
                  />
                </div>
              )}

              {verificationMode === "telegram" && (
                <div>
                  <label className="block text-xs font-medium text-text mb-1">
                    Telegram сувгийн хаяг (@суваг)
                  </label>
                  <input
                    type="text"
                    required
                    value={telegramChannel}
                    onChange={(e) => setTelegramChannel(e.target.value)}
                    placeholder="Жишээ: @daalgavar_mn"
                    className="w-full rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm text-text"
                  />
                </div>
              )}

              {verificationMode !== "telegram" && (
                <label className="flex items-center gap-2 text-xs text-text cursor-pointer">
                  <input
                    type="checkbox"
                    checked={requireScreenshot}
                    onChange={(e) => setRequireScreenshot(e.target.checked)}
                    className="accent-accent"
                  />
                  Дэлгэцийн зураг заавал шаардах
                </label>
              )}
            </>
          ) : (
            /* Interactive Survey Question Builder */
            <div className="space-y-3 border-t border-border pt-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-text">
                  Судалгааны асуултууд ({draftQuestions.length})
                </h2>
                <button
                  type="button"
                  onClick={() =>
                    setDraftQuestions((prev) => [...prev, { ...EMPTY_QUESTION }])
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface-2 px-2.5 py-1 text-xs font-semibold text-text hover:border-accent cursor-pointer"
                >
                  <PlusCircle className="h-3.5 w-3.5" />
                  Асуулт нэмэх
                </button>
              </div>

              {draftQuestions.map((dq, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-border bg-surface-2 p-3.5 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-accent">
                      Асуулт #{idx + 1}
                    </span>
                    <div className="flex items-center gap-2">
                      <select
                        value={dq.type}
                        onChange={(e) =>
                          setDraftQuestions((prev) =>
                            prev.map((item, i) =>
                              i === idx
                                ? {
                                    ...item,
                                    type: e.target.value as "single" | "text",
                                  }
                                : item
                            )
                          )
                        }
                        className="rounded-md border border-border bg-surface px-2 py-1 text-[11px] text-text"
                      >
                        <option value="single">Сонголттой</option>
                        <option value="text">Бичвэр хариулт</option>
                      </select>
                      {draftQuestions.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setDraftQuestions((prev) =>
                              prev.filter((_, i) => i !== idx)
                            )
                          }
                          className="text-rose-500 hover:opacity-80 cursor-pointer"
                          title="Устгах"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <input
                    type="text"
                    required
                    value={dq.prompt}
                    onChange={(e) =>
                      setDraftQuestions((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, prompt: e.target.value } : item
                        )
                      )
                    }
                    placeholder="Асуултын өгүүлбэр..."
                    className="w-full rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-text"
                  />

                  {dq.type === "single" && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={dq.optionsText}
                        onChange={(e) =>
                          setDraftQuestions((prev) =>
                            prev.map((item, i) =>
                              i === idx
                                ? { ...item, optionsText: e.target.value }
                                : item
                            )
                          )
                        }
                        placeholder="Сонголтууд (таслалаар: Тийм, Үгүй)"
                        className="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-text"
                      />
                      <input
                        type="text"
                        value={dq.trapExpectedValue}
                        onChange={(e) =>
                          setDraftQuestions((prev) =>
                            prev.map((item, i) =>
                              i === idx
                                ? { ...item, trapExpectedValue: e.target.value }
                                : item
                            )
                          )
                        }
                        placeholder="Урхи зөв хариулт (сонголтоор)"
                        className="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-text"
                      />
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          <button
            type="submit"
            className="rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-accent-fg hover:bg-accent-hover transition-colors cursor-pointer"
          >
            Нийтлэх
          </button>
        </form>
      )}

      {tab === "create" && (
        <section className="rounded-xl border border-border bg-surface p-5 space-y-3 max-w-2xl">
          <h2 className="text-sm font-bold text-text">
            Одоо байгаа даалгавар ба судалгаанууд ({tasks.length})
          </h2>
          {tasks.length === 0 ? (
            <p className="text-xs text-text-muted">Одоогоор даалгавар алга.</p>
          ) : (
            <div className="space-y-2">
              {tasks.map((t) => {
                const active = t.isActive !== false;
                return (
                  <div
                    key={t.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg bg-surface-2 px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-text truncate">
                        {t.title}
                      </p>
                      <p className="text-[11px] text-text-muted">
                        +{formatPoints(t.rewardPoints)} оноо · Квот:{" "}
                        {t.quotaUsed}/{t.quotaTotal} ·{" "}
                        <span
                          className={
                            active ? "text-emerald-500" : "text-amber-500"
                          }
                        >
                          {active ? "Идэвхтэй" : "Зогсоосон"}
                        </span>
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void toggleTaskActive(t.id)}
                        className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2.5 py-1 text-[11px] font-semibold text-text hover:border-accent cursor-pointer"
                      >
                        {active ? (
                          <>
                            <PauseCircle className="h-3.5 w-3.5 text-amber-500" />
                            Зогсоох
                          </>
                        ) : (
                          <>
                            <PlayCircle className="h-3.5 w-3.5 text-emerald-500" />
                            Сэргээх
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void deleteTask(t.id);
                          setToast(`«${t.title}» устгагдлаа.`);
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-rose-500/40 px-2.5 py-1 text-[11px] font-semibold text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Устгах
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Tab 4: CSV Export, Sponsor Banner, Promo Codes & Advertiser Orders */}
      {tab === "marketing" && (
        <div className="space-y-6">
          {/* 1. Survey Excel/CSV Export */}
          <section className="rounded-xl border border-border bg-surface p-5 space-y-3">
            <h2 className="text-sm font-bold text-text">
              Судалгааны Excel / CSV тайлан татах
            </h2>
            <div className="space-y-2">
              {surveyTasks.map((st) => {
                const approvedCount = submissions.filter(
                  (s) => s.taskId === st.id && s.status === "approved"
                ).length;
                return (
                  <div
                    key={st.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg bg-surface-2 px-3.5 py-2.5 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-text">{st.title}</p>
                      <p className="text-text-muted">
                        Баталгаажсан хариулт: {approvedCount} ширхэг
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const count = downloadSurveyCsv(st, submissions);
                        setToast(
                          `${st.title} — ${count} хариулттай CSV файл татагдлаа.`
                        );
                      }}
                      className="inline-flex items-center gap-1.5 self-start sm:self-center rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-fg hover:bg-accent-hover cursor-pointer shrink-0"
                    >
                      <Download className="h-3.5 w-3.5" />
                      CSV / Excel татах
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          {/* 2. Sponsor Banner Manager */}
          <section className="rounded-xl border border-border bg-surface p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Megaphone className="h-4 w-4 text-accent" />
                <h2 className="text-sm font-bold text-text">
                  Спонсор Баннер удирдах
                </h2>
              </div>
              <label className="flex items-center gap-1.5 text-xs font-medium text-text cursor-pointer">
                <input
                  type="checkbox"
                  checked={bannerDraft.enabled}
                  onChange={(e) =>
                    setBannerDraft((prev) => ({
                      ...prev,
                      enabled: e.target.checked,
                    }))
                  }
                  className="accent-accent"
                />
                Идэвхтэй
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="text"
                value={bannerDraft.badge}
                onChange={(e) =>
                  setBannerDraft((prev) => ({ ...prev, badge: e.target.value }))
                }
                placeholder="Шошго (жишээ: Спонсор)"
                className="rounded-lg border border-border bg-surface-2 px-3 py-2 text-xs text-text"
              />
              <input
                type="text"
                value={bannerDraft.ctaLabel}
                onChange={(e) =>
                  setBannerDraft((prev) => ({
                    ...prev,
                    ctaLabel: e.target.value,
                  }))
                }
                placeholder="Товчны нэр"
                className="rounded-lg border border-border bg-surface-2 px-3 py-2 text-xs text-text"
              />
              <input
                type="text"
                value={bannerDraft.targetUrl}
                onChange={(e) =>
                  setBannerDraft((prev) => ({
                    ...prev,
                    targetUrl: e.target.value,
                  }))
                }
                placeholder="/advertise эсвэл https://..."
                className="rounded-lg border border-border bg-surface-2 px-3 py-2 text-xs text-text"
              />
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={bannerDraft.title}
                onChange={(e) =>
                  setBannerDraft((prev) => ({ ...prev, title: e.target.value }))
                }
                placeholder="Баннер дээр харагдах текст..."
                className="flex-1 rounded-lg border border-border bg-surface-2 px-3 py-2 text-xs text-text"
              />
              <button
                type="button"
                onClick={async () => {
                  const res = await updateSponsorBanner(bannerDraft);
                  setToast(res.message);
                }}
                className="rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-accent-fg hover:bg-accent-hover cursor-pointer shrink-0"
              >
                Хадгалах
              </button>
            </div>
          </section>

          {/* 3. Promo Code Manager */}
          <section className="rounded-xl border border-border bg-surface p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Ticket className="h-4 w-4 text-accent" />
              <h2 className="text-sm font-bold text-text">Промо код үүсгэх</h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <input
                type="text"
                value={promoCodeInput}
                onChange={(e) => setPromoCodeInput(e.target.value)}
                placeholder="Код (жишээ: TIKTOK1000)"
                className="rounded-lg border border-border bg-surface-2 px-3 py-2 text-xs uppercase text-text"
              />
              <input
                type="number"
                min={50}
                step={50}
                value={promoPoints}
                onChange={(e) => setPromoPoints(Number(e.target.value))}
                placeholder="Оноо"
                className="rounded-lg border border-border bg-surface-2 px-3 py-2 text-xs text-text"
              />
              <input
                type="number"
                min={1}
                value={promoMaxUses}
                onChange={(e) => setPromoMaxUses(Number(e.target.value))}
                placeholder="Хүний тоо"
                className="rounded-lg border border-border bg-surface-2 px-3 py-2 text-xs text-text"
              />
              <button
                type="button"
                onClick={async () => {
                  const res = await createPromoCode(
                    promoCodeInput,
                    Number(promoPoints),
                    Number(promoMaxUses)
                  );
                  setToast(res.message);
                  if (res.ok) setPromoCodeInput("");
                }}
                className="rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-accent-fg hover:bg-accent-hover cursor-pointer"
              >
                Код нэмэх
              </button>
            </div>

            <div className="space-y-2 pt-1">
              {promoCodes.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-2 rounded-lg bg-surface-2 px-3.5 py-2 text-xs"
                >
                  <div>
                    <code className="font-bold text-accent">{p.code}</code>
                    <span className="text-text-muted ml-2">
                      +{formatPoints(p.points)} оноо · Ашиглалт: {p.usedCount}/
                      {p.maxUses}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => togglePromoCode(p.id)}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                      p.isActive
                        ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                        : "bg-surface text-text-muted"
                    }`}
                  >
                    {p.isActive ? "Идэвхтэй" : "Зогсоосон"}
                  </button>
                </div>
              ))}
            </div>
          </section>

          {/* 4. Advertiser Orders & Admin Refund Console */}
          <section className="rounded-xl border border-border bg-surface p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-text">
                Захиалга ба Буцаалт удирдах ({advertiserOrders.length})
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowRefundSop((p) => !p)}
                  className="inline-flex items-center gap-1 rounded-lg border border-gold/40 bg-gold/10 px-3 py-1.5 text-[11px] font-bold text-gold hover:bg-gold/15 cursor-pointer"
                >
                  <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {showRefundSop
                      ? "Буцаалтын заавар хаах"
                      : "Админ буцаалт хийх 4 алхамт заавар (QPay + e-Баримт)"}
                  </span>
                </button>
                <Link
                  href="/refund-policy"
                  className="text-[11px] font-semibold text-accent-text hover:underline"
                >
                  Буцаалтын бодлого →
                </Link>
              </div>
            </div>

            {showRefundSop && (
              <div className="rounded-xl border border-gold/40 bg-gold/10 p-4 text-xs space-y-2 leading-relaxed">
                <p className="font-bold text-gold">
                  Админ талаас захиалгын буцаалт гүйцэтгэх албан ёсны дараалал:
                </p>
                <ol className="list-decimal pl-5 space-y-1.5 text-text-muted">
                  <li>
                    <strong className="text-text">Оноогоор буцаах:</strong>{" "}
                    Захиалагч өөрөө <span className="font-mono">/advertise/manage</span>{" "}
                    дээр сонговол систем 100% шууд буцаадаг тул админ оролцоо шаардлагагүй.
                  </li>
                  <li>
                    <strong className="text-text">e-Баримт гаргасан эсэхийг шалгах:</strong>{" "}
                    Хэрэв захиалагч e-Баримт авсан бол бэлэн мөнгө шилжүүлэхийн өмнө эхлээд{" "}
                    <em>«e-Баримт цуцлах (QPay API)»</em> эсвэл{" "}
                    <span className="font-mono">ebarimt.mn</span> дээр анхны баримтыг{" "}
                    <strong>CANCELLED</strong> болгоно. Хэсэгчилсэн буцаалт бол гүйцэтгэсэн
                    дүнгээр шинэ e-Баримт дахин гаргана (ААН баримт бол хүлээн авагч тал{" "}
                    <span className="font-mono">ebarimt.mn</span>-д зөвшөөрсөн байх ёстой).
                    Татварын сар хаагдсан бол мөнгө буцаахгүй, зөвхөн оноо олгоно.
                  </li>
                  <li>
                    <strong className="text-text">QPay Карт vs P2P шилжүүлэг:</strong>{" "}
                    Картаар төлсөн бол <em>«QPay API Буцаах»</em> товч ажиллана. Монголын QPay
                    P2P шилжүүлэг бол банкны хуулгаас{" "}
                    <span className="font-mono">QPay Payment ID / Ref</span> тулган зөвхөн{" "}
                    <strong>анх мөнгө орсон эх IBAN данс</strong> руу шилжүүлнэ
                    (гуравдагч хүний данс руу ХЭЗЭЭ Ч шилжүүлэхгүй).
                  </li>
                  <li>
                    <strong className="text-text">Системд баталгаажуулах:</strong>{" "}
                    Шилжүүлэг хиймэгц доорх <em>«Дансаар буцаасан гэж батлах»</em> товч дээр
                    банкны гүйлгээний дугаар оруулж хаана.
                  </li>
                </ol>
              </div>
            )}

            {advertiserOrders.length === 0 ? (
              <p className="text-xs text-text-muted">Одоогоор захиалга алга.</p>
            ) : (
              <div className="space-y-3">
                {advertiserOrders.map((ord) => {
                  const hasBankRefundReq =
                    ord.refundMode === "bank" && (ord.refundedMnt ?? 0) > 0;
                  const isBankCompleted = ord.refundStatus === "completed";
                  const isPendingBank =
                    hasBankRefundReq && !isBankCompleted;
                  const paymentId = ord.qpayReceipt?.paymentId;
                  const linkedTask = ord.publishedTaskId
                    ? tasks.find((t) => t.id === ord.publishedTaskId)
                    : undefined;
                  const hasQuotaUsed =
                    (linkedTask?.quotaUsed ?? 0) > 0 ||
                    (linkedTask?.pendingCount ?? 0) > 0;
                  const isEbarimtIssued = ord.ebarimtStatus === "issued";
                  const isEbarimtCancelled = ord.ebarimtStatus === "cancelled";
                  const ebarimtIdentifier =
                    ord.ebarimtDdtd || ord.qpayEbarimtId;

                  return (
                    <div
                      key={ord.id}
                      className={`rounded-xl border p-4 text-xs space-y-2.5 ${
                        isPendingBank
                          ? "border-gold/50 bg-gold/5"
                          : "border-border bg-surface-2"
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="font-bold text-text">
                              {ord.orgName} ·{" "}
                              <span className="text-accent-text font-mono">
                                {formatMnt(ord.estimatedPriceMnt)}
                              </span>
                            </p>
                            {isPendingBank && (
                              <span className="rounded-full bg-gold/20 px-2 py-0.5 text-[10px] font-bold text-gold">
                                Банкны буцаалт хүлээгдэж буй
                              </span>
                            )}
                            {isBankCompleted && (ord.refundedMnt ?? 0) > 0 && (
                              <span className="rounded-full bg-good/15 px-2 py-0.5 text-[10px] font-bold text-good">
                                Буцаалт хийгдсэн ({formatMnt(ord.refundedMnt ?? 0)})
                              </span>
                            )}
                            {isEbarimtIssued && (
                              <span className="rounded-full border border-good/40 bg-good/15 px-2 py-0.5 text-[10px] font-bold text-good">
                                e-Баримт олгосон (issued)
                              </span>
                            )}
                            {isEbarimtCancelled && (
                              <span className="rounded-full border border-border bg-surface px-2 py-0.5 text-[10px] font-bold text-text-muted">
                                e-Баримт цуцлагдсан
                              </span>
                            )}
                          </div>
                          <p className="text-text-muted">
                            Төрөл: {ord.packageType} · Хүн: {ord.participantsCount}
                            {linkedTask
                              ? ` (бөглөсөн: ${linkedTask.quotaUsed}/${linkedTask.quotaTotal})`
                              : ""}{" "}
                            · Холбоо: <strong>{ord.contact}</strong>
                            {ord.paymentRef ? ` · Ref: ${ord.paymentRef}` : ""}
                            {paymentId ? ` · QPay ID: ${paymentId}` : ""}
                          </p>
                          {(isEbarimtIssued || isEbarimtCancelled) && (
                            <div className="space-y-1.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="font-mono text-[11px] text-text-muted break-all">
                                  {ord.ebarimtDdtd
                                    ? `ДДТД: ${ord.ebarimtDdtd}`
                                    : ebarimtIdentifier
                                      ? `e-Баримт ID: ${ebarimtIdentifier}`
                                      : "e-Баримт бүртгэлтэй"}
                                  {ord.ebarimtData?.lottery
                                    ? ` · Сугалаа: ${ord.ebarimtData.lottery}`
                                    : ""}
                                  {ord.ebarimtData?.receiver
                                    ? ` · Хүлээн авагч: ${ord.ebarimtData.receiver} (${ord.ebarimtData.receiverType})`
                                    : ""}
                                  {ord.ebarimtNote
                                    ? ` · Тэмдэглэл: ${ord.ebarimtNote}`
                                    : ""}
                                </p>
                                {ord.ebarimtData && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedAdminEbarimtOrderId((prev) =>
                                        prev === ord.id ? null : ord.id
                                      )
                                    }
                                    className="rounded-md border border-border bg-surface px-2 py-0.5 text-[10px] font-semibold text-accent-text hover:border-accent-border cursor-pointer shrink-0"
                                  >
                                    {expandedAdminEbarimtOrderId === ord.id
                                      ? "Баримт хураах"
                                      : "Баримт харах"}
                                  </button>
                                )}
                              </div>
                              {expandedAdminEbarimtOrderId === ord.id &&
                                ord.ebarimtData && (
                                  <EbarimtReceiptCard
                                    receipt={ord.ebarimtData}
                                    ebarimtStatus={ord.ebarimtStatus}
                                    issuedAt={ord.ebarimtIssuedAt}
                                    cancelledAt={ord.ebarimtCancelledAt}
                                    note={ord.ebarimtNote}
                                    paymentRef={ord.paymentRef}
                                    compact
                                  />
                                )}
                            </div>
                          )}
                          {ord.originalPayerBank && (
                            <p className="font-mono text-[11px] text-accent-text">
                              Анх төлсөн данс: {ord.originalPayerBank}
                            </p>
                          )}
                          {ord.refundNote && (
                            <p className="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-[11px] text-text-muted">
                              {ord.refundNote}
                            </p>
                          )}
                          {ord.notes && (
                            <p className="text-text-muted">{ord.notes}</p>
                          )}
                        </div>

                        <div className="shrink-0 self-start sm:self-center flex flex-wrap items-center gap-1.5">
                          {ord.status === "awaiting_payment" ? (
                            <button
                              type="button"
                              onClick={async () => {
                                const res = await activateAdvertiserOrder(ord.id);
                                setToast(res.message);
                              }}
                              className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                            >
                              Төлбөр баталж нийтлэх ({ord.paymentRef})
                            </button>
                          ) : ord.status === "paid_pending_review" ||
                            (ord.status === "new" &&
                              ord.packageType === "banner" &&
                              ord.paymentMethod === "points_instant") ? (
                            <>
                              <span className="rounded-full bg-gold/15 px-2.5 py-0.5 text-[11px] font-semibold text-gold">
                                Төлөгдсөн · Хүлээгдэж буй
                              </span>
                              {!isPendingBank && !isBankCompleted && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const res = await activateAdvertiserOrder(ord.id);
                                    setToast(res.message);
                                  }}
                                  className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                                >
                                  Нийтлэх
                                </button>
                              )}
                            </>
                          ) : ord.status === "refunded" ? (
                            <span className="rounded-full bg-danger/15 px-2.5 py-0.5 text-[11px] font-semibold text-danger">
                              Буцаагдсан
                            </span>
                          ) : ord.status === "live" ||
                            ord.status === "completed" ? (
                            <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                              {ord.status === "completed"
                                ? "Дууссан / Хаагдсан"
                                : "Автоматаар нийтлэгдсэн"}
                            </span>
                          ) : ord.status === "new" ? (
                            <button
                              type="button"
                              onClick={() => markAdvertiserOrderContacted(ord.id)}
                              className="rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-fg hover:bg-accent-hover cursor-pointer"
                            >
                              Холбогдсон
                            </button>
                          ) : (
                            <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                              Холбогдсон
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Admin Refund & e-Barimt Controls */}
                      {(hasBankRefundReq || paymentId || isEbarimtIssued) && (
                        <div className="border-t border-border pt-2.5 flex flex-col sm:flex-row sm:items-center gap-2">
                          {(isPendingBank || isEbarimtIssued) && (
                            <input
                              type="text"
                              aria-label="Тэмдэглэл эсвэл банк шилжүүлгийн баримт №"
                              value={bankRefundNotes[ord.id] ?? ""}
                              onChange={(e) =>
                                setBankRefundNotes((prev) => ({
                                  ...prev,
                                  [ord.id]: e.target.value,
                                }))
                              }
                              placeholder="Банк баримт № эсвэл e-Баримт цуцлалтын тэмдэглэл"
                              className="flex-1 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-text"
                            />
                          )}

                          <div className="flex flex-wrap items-center gap-1.5">
                            {paymentId && isEbarimtIssued && (
                              <button
                                type="button"
                                disabled={refundActionLoadingId === ord.id}
                                onClick={async () => {
                                  const confirmed = window.confirm(
                                    `QPay eBarimt API-аар "${ord.orgName}" (${ord.paymentRef ?? ord.id}) захиалгын e-Баримтыг цуцлах уу?`
                                  );
                                  if (!confirmed) return;
                                  setRefundActionLoadingId(ord.id);
                                  try {
                                    const resp = await fetch(
                                      "/api/qpay/ebarimt/cancel",
                                      {
                                        method: "POST",
                                        headers: {
                                          "Content-Type": "application/json",
                                        },
                                        body: JSON.stringify({
                                          paymentId,
                                          note:
                                            bankRefundNotes[ord.id]?.trim() ||
                                            undefined,
                                        }),
                                      }
                                    );
                                    const data = (await resp
                                      .json()
                                      .catch(() => ({}))) as {
                                      ok?: boolean;
                                      message?: string;
                                      error?: string;
                                    };
                                    if (resp.ok && data.ok) {
                                      await refreshAdminData();
                                      setToast(
                                        data.message ??
                                          "e-Баримт амжилттай цуцлагдлаа."
                                      );
                                    } else {
                                      setToast(
                                        data.error ??
                                          data.message ??
                                          "e-Баримт цуцалж чадсангүй."
                                      );
                                    }
                                  } finally {
                                    setRefundActionLoadingId(null);
                                  }
                                }}
                                className="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-[11px] font-semibold text-text hover:border-gold cursor-pointer disabled:opacity-50"
                              >
                                e-Баримт цуцлах (QPay API)
                              </button>
                            )}

                            {isEbarimtIssued && (
                              <button
                                type="button"
                                disabled={refundActionLoadingId === ord.id}
                                onClick={async () => {
                                  const confirmed = window.confirm(
                                    `Та ebarimt.mn самбараас энэ захиалгын e-Баримтыг (${ebarimtIdentifier ?? ord.id}) гараар цуцалж баталгаажуулсан уу?`
                                  );
                                  if (!confirmed) return;
                                  setRefundActionLoadingId(ord.id);
                                  try {
                                    const res = await markOrderEbarimtCancelled(
                                      ord.id,
                                      bankRefundNotes[ord.id]?.trim() ||
                                        "Гараар цуцлагдсан (ebarimt.mn)"
                                    );
                                    setToast(res.message);
                                  } finally {
                                    setRefundActionLoadingId(null);
                                  }
                                }}
                                className="rounded-lg border border-gold/40 bg-gold/10 px-2.5 py-1.5 text-[11px] font-semibold text-gold hover:bg-gold/15 cursor-pointer disabled:opacity-50"
                              >
                                Гараар цуцалсан (ebarimt.mn)
                              </button>
                            )}

                            {paymentId &&
                              !isBankCompleted &&
                              ord.status !== "refunded" &&
                              !hasQuotaUsed && (
                                <button
                                  type="button"
                                  disabled={
                                    refundActionLoadingId === ord.id ||
                                    isEbarimtIssued
                                  }
                                  title={
                                    isEbarimtIssued
                                      ? "Эхлээд e-Баримтыг цуцална уу"
                                      : "Зөвхөн 0 оролцогчтой бүтэн картын төлбөрт"
                                  }
                                  onClick={async () => {
                                    const confirmed = window.confirm(
                                      `QPay API-аар "${ord.orgName}" (${formatMnt(ord.estimatedPriceMnt)}) захиалгын төлбөрийг 100% БҮТЭН буцаах уу? Энэ үйлдэл буцаагдахгүй.`
                                    );
                                    if (!confirmed) return;
                                    setRefundActionLoadingId(ord.id);
                                    try {
                                      const resp = await fetch("/api/qpay/refund", {
                                        method: "POST",
                                        headers: {
                                          "Content-Type": "application/json",
                                        },
                                        body: JSON.stringify({
                                          paymentId,
                                          note:
                                            bankRefundNotes[ord.id]?.trim() ||
                                            `Order ${ord.paymentRef ?? ord.id} refund`,
                                        }),
                                      });
                                      const data = (await resp
                                        .json()
                                        .catch(() => ({}))) as {
                                        ok?: boolean;
                                        message?: string;
                                        error?: string;
                                      };
                                      setToast(
                                        data.error ??
                                          data.message ??
                                          "QPay буцаалтын хариу ирлээ."
                                      );
                                      if (resp.ok && data.ok) {
                                        await refreshAdminData();
                                      }
                                    } finally {
                                      setRefundActionLoadingId(null);
                                    }
                                  }}
                                  className="rounded-lg border border-accent-border bg-accent-soft px-2.5 py-1.5 text-[11px] font-semibold text-accent-text hover:opacity-90 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                                >
                                  QPay API Буцаах
                                </button>
                              )}

                            {isPendingBank && (
                              <button
                                type="button"
                                disabled={
                                  refundActionLoadingId === ord.id ||
                                  isEbarimtIssued
                                }
                                title={
                                  isEbarimtIssued
                                    ? "Банкны буцаалт батлахаас өмнө эхлээд e-Баримтыг цуцална уу"
                                    : undefined
                                }
                                onClick={async () => {
                                  const confirmed = window.confirm(
                                    `"${ord.orgName}" захиалгын ${formatMnt(ord.refundedMnt ?? 0)} банкны буцаалтыг анхны эх данс руу шилжүүлснийг баталгаажуулах уу?`
                                  );
                                  if (!confirmed) return;
                                  setRefundActionLoadingId(ord.id);
                                  try {
                                    const res = await completeAdvertiserBankRefund(
                                      ord.id,
                                      bankRefundNotes[ord.id]
                                    );
                                    setToast(res.message);
                                  } finally {
                                    setRefundActionLoadingId(null);
                                  }
                                }}
                                className="rounded-lg bg-good px-3 py-1.5 text-[11px] font-bold text-white hover:opacity-90 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                              >
                                Дансаар буцаасан гэж батлах
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Tab: Fraud Radar & Trust Score Recovery */}
      {tab === "fraud" && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-text">
                Сэжигтэй үйлдлийн хяналт (Fraud Radar)
              </h2>
              <p className="text-xs text-text-muted">
                Ижил төхөөрөмжийн давхцал, дараалсан татгалзал, хэт хурдан (&lt;10с) бөглөлт ба бага Trust Score-той хаягууд.
              </p>
            </div>
            <button
              type="button"
              disabled={fraudLoading}
              onClick={() => void loadFraudRadar()}
              className="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-text hover:border-border-strong cursor-pointer disabled:opacity-50"
            >
              {fraudLoading ? "Шинэчилж байна…" : "Шинэчлэх"}
            </button>
          </div>

          {fraudRadar.length === 0 ? (
            <div className="rounded-xl border border-border bg-surface p-6 text-center text-sm text-text-muted">
              Одоогоор сэжигтэй дохио илэрсэн хаяг алга.
            </div>
          ) : (
            <div className="space-y-3">
              {fraudRadar.map((item) => (
                <div
                  key={item.userId}
                  className="rounded-xl border border-border bg-surface p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-text">
                        {item.displayName}
                      </span>
                      {item.username && (
                        <span className="font-mono text-xs text-text-subtle">
                          @{item.username}
                        </span>
                      )}
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                          item.riskLevel === "high"
                            ? "bg-rose-500/15 text-rose-500"
                            : item.riskLevel === "medium"
                              ? "bg-gold/15 text-gold"
                              : "bg-surface-2 text-text-muted"
                        }`}
                      >
                        Эрсдэл {item.riskScore}/100
                      </span>
                      <span className="rounded-full border border-border bg-surface-2 px-2 py-0.5 font-mono text-[10px] font-semibold text-text">
                        Trust: {item.trustScore}/100
                      </span>
                      {item.isBanned && (
                        <span className="rounded-full bg-rose-500/15 px-2 py-0.5 text-[10px] font-semibold text-rose-500">
                          Блоклосон
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {item.reasons.map((reason, idx) => (
                        <span
                          key={idx}
                          className="rounded-md bg-surface-2 px-2 py-0.5 text-[11px] text-text-muted"
                        >
                          {reason}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {item.trustScore < 100 && (
                      <button
                        type="button"
                        onClick={async () => {
                          const resp = await fetch("/api/admin/data", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                              action: "restore_trust_score",
                              payload: { userId: item.userId },
                            }),
                          });
                          if (resp.ok) {
                            setToast(`${item.displayName}-ийн итгэлийн оноо 100 болж сэргэлээ.`);
                            void loadFraudRadar();
                          } else {
                            setToast("Итгэлийн оноо сэргээж чадсангүй.");
                          }
                        }}
                        className="rounded-lg border border-good/40 bg-good/15 px-3 py-1.5 text-xs font-semibold text-good hover:bg-good/20 cursor-pointer"
                      >
                        Trust сэргээх (100)
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        void toggleBanUser(item.userId);
                        window.setTimeout(() => void loadFraudRadar(), 600);
                      }}
                      className="rounded-lg border border-rose-500/40 px-3 py-1.5 text-xs font-semibold text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                    >
                      {item.isBanned ? "Блок гаргах" : "Блоклох"}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

export default AdminDashboardClient;
