"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  BarChart3,
  CalendarClock,
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  ExternalLink,
  FileJson,
  Lock,
  Megaphone,
  PauseCircle,
  PlayCircle,
  QrCode,
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
  Users,
  XCircle,
} from "lucide-react";
import { useAppStore } from "@/components/AppStoreProvider";
import { OrderEbarimtPanel } from "@/components/advertise/OrderEbarimtPanel";
import {
  QPayInvoicePanel,
  type QPayClientInvoice,
} from "@/components/advertise/QPayInvoicePanel";
import {
  SculpturalCard,
  DepthLayer,
} from "@/components/studio3d/SculpturalCard";
import { formatMnt } from "@/lib/config";
import {
  AGE_GROUP_LABELS,
  OCCUPATION_LABELS,
  parseTargetAges,
  parseTargetOccupations,
  toggleTargetAge,
  toggleTargetOccupation,
} from "@/lib/demographics";
import {
  inspectCampaignSafety,
  type AnonymizedSurveyReport,
} from "@/lib/privacyGuard";
import { isTaskClosedOrExpired, isTaskExpired } from "@/lib/taskStatus";
import type {
  AgeGroup,
  OccupationType,
  SurveyQuestion,
  TaskItem,
} from "@/lib/types";

type StatusFilter = "all" | "active" | "paused" | "closed" | "awaiting_payment";
type DerivedOrderStatus = Exclude<StatusFilter, "all"> | "pending_inquiry";
type CampaignCardTab = "monitor" | "schedule" | "edit" | "results";

function toDatetimeLocalValue(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function addDaysDatetimeLocal(days: number): string {
  const d = new Date(Date.now() + days * 86_400_000);
  return toDatetimeLocalValue(d.toISOString());
}

function formatMnDateTime(iso: string | null | undefined): string {
  if (!iso) return "Хугацаагүй";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Хугацаагүй";
  return d.toLocaleString("mn-MN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function AdvertiseManagePage() {
  const {
    user,
    tasks,
    submissions,
    advertiserOrders,
    isAuthenticated,
    isHydrated,
    toggleMyCampaignActive,
    updateMyCampaign,
    closeMyCampaign,
    confirmLocalOrderPaid,
    recordOrderEbarimtIssued,
    refundUnfilledCampaign,
    getAdvertiserSurveyReport,
    downloadMyCampaignCsv,
  } = useAppStore();

  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(
    null
  );

  // Per-campaign UI state
  const [activeCardTabs, setActiveCardTabs] = useState<
    Record<string, CampaignCardTab>
  >({});
  const [reportsByTaskId, setReportsByTaskId] = useState<
    Record<string, AnonymizedSurveyReport | null>
  >({});
  const [summariesByTaskId, setSummariesByTaskId] = useState<
    Record<
      string,
      {
        headline: string;
        keyFindings: string[];
        openTextThemes: string[];
        recommendations: string[];
      }
    >
  >({});
  const [summaryLoadingId, setSummaryLoadingId] = useState<string | null>(null);

  // Schedule state per task
  const [scheduleDrafts, setScheduleDrafts] = useState<Record<string, string>>(
    {}
  );

  // Edit drafts per task
  const [editDrafts, setEditDrafts] = useState<
    Record<
      string,
      {
        title: string;
        description: string;
        instructions: string;
        targetAgeGroup: string;
        targetOccupation: string;
        questions: SurveyQuestion[];
      }
    >
  >({});
  const [savingTaskId, setSavingTaskId] = useState<string | null>(null);

  // Refund state per order
  const [refundModes, setRefundModes] = useState<
    Record<string, "points" | "bank">
  >({});
  const [refundBanks, setRefundBanks] = useState<Record<string, string>>({});
  const [refundLoadingOrderId, setRefundLoadingOrderId] = useState<
    string | null
  >(null);

  // QPay QR state
  const [qpayInvoice, setQpayInvoice] = useState<QPayClientInvoice | null>(
    null
  );
  const [qpayLoading, setQpayLoading] = useState(false);

  const myOrders = useMemo(
    () =>
      isAuthenticated
        ? advertiserOrders.filter((o) => o.creatorUserId === user.id)
        : [],
    [advertiserOrders, isAuthenticated, user.id]
  );

  const myTasks = useMemo(
    () =>
      isAuthenticated ? tasks.filter((t) => t.creatorUserId === user.id) : [],
    [isAuthenticated, tasks, user.id]
  );

  const kpis = useMemo(() => {
    let activeCount = 0;
    let closedCount = 0;
    let totalUsed = 0;
    let totalQuota = 0;
    for (const t of myTasks) {
      totalUsed += t.quotaUsed;
      totalQuota += t.quotaTotal;
      if (isTaskClosedOrExpired(t)) {
        closedCount += 1;
      } else {
        activeCount += 1;
      }
    }
    const totalSpentMnt = myOrders.reduce(
      (sum, o) => sum + o.estimatedPriceMnt,
      0
    );
    const totalRefundedMnt = myOrders.reduce(
      (sum, o) => sum + (o.refundedMnt ?? 0),
      0
    );
    const fillPct =
      totalQuota > 0 ? Math.round((totalUsed / totalQuota) * 100) : 0;

    return {
      totalCampaigns: myOrders.length,
      activeCount,
      closedCount,
      totalUsed,
      totalQuota,
      fillPct,
      totalSpentMnt,
      totalRefundedMnt,
    };
  }, [myOrders, myTasks]);

  const enrichedOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return myOrders
      .map((ord) => {
        const linkedTask = ord.publishedTaskId
          ? tasks.find((t) => t.id === ord.publishedTaskId)
          : undefined;
        let derivedStatus: DerivedOrderStatus = "active";
        if (ord.status === "awaiting_payment") {
          derivedStatus = "awaiting_payment";
        } else if (ord.status === "completed" || ord.status === "refunded") {
          derivedStatus = "closed";
        } else if (
          ord.paymentMethod === "inquiry" &&
          (ord.status === "new" || ord.status === "contacted")
        ) {
          derivedStatus = "pending_inquiry";
        } else if (
          ord.status === "paid_pending_review" ||
          (ord.status === "new" &&
            ord.packageType === "banner" &&
            ord.paymentMethod === "points_instant")
        ) {
          derivedStatus = "paused";
        } else if (linkedTask) {
          if (linkedTask.quotaUsed >= linkedTask.quotaTotal || isTaskExpired(linkedTask)) {
            derivedStatus = "closed";
          } else if (linkedTask.isActive === false) {
            derivedStatus = "paused";
          } else {
            derivedStatus = "active";
          }
        }
        return { ord, linkedTask, derivedStatus };
      })
      .filter(({ ord, derivedStatus }) => {
        if (statusFilter !== "all" && derivedStatus !== statusFilter) {
          return false;
        }
        if (q) {
          const hay =
            `${ord.campaignTitle ?? ""} ${ord.orgName} ${ord.paymentRef ?? ""}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
  }, [myOrders, searchQuery, statusFilter, tasks]);

  // Load reports whenever a card enters the "results" tab
  useEffect(() => {
    let active = true;
    for (const [key, tabName] of Object.entries(activeCardTabs)) {
      if (tabName !== "results") continue;
      if (reportsByTaskId[key] !== undefined) continue;
      void getAdvertiserSurveyReport(key).then((rep) => {
        if (!active) return;
        setReportsByTaskId((prev) => ({ ...prev, [key]: rep }));
      });
    }
    return () => {
      active = false;
    };
  }, [activeCardTabs, getAdvertiserSurveyReport, reportsByTaskId]);

  const openEditForTask = (task: TaskItem) => {
    setEditDrafts((prev) => ({
      ...prev,
      [task.id]: {
        title: task.title,
        description: task.description,
        instructions: task.instructions,
        targetAgeGroup: task.targetAgeGroup ?? "all",
        targetOccupation: task.targetOccupation ?? "all",
        questions: task.questions
          ? task.questions.map((q) => ({
              ...q,
              options: q.options ? [...q.options] : undefined,
            }))
          : [],
      },
    }));
  };

  const openScheduleForTask = (task: TaskItem) => {
    setScheduleDrafts((prev) => ({
      ...prev,
      [task.id]: prev[task.id] ?? toDatetimeLocalValue(task.closesAt),
    }));
  };

  const handleSelectCardTab = (
    orderId: string,
    linkedTask: TaskItem | undefined,
    tabName: CampaignCardTab
  ) => {
    const key = linkedTask?.id ?? orderId;
    setActiveCardTabs((prev) => ({ ...prev, [key]: tabName }));
    if (linkedTask && tabName === "edit" && !editDrafts[linkedTask.id]) {
      openEditForTask(linkedTask);
    }
    if (linkedTask && tabName === "schedule") {
      openScheduleForTask(linkedTask);
    }
  };

  const openQPayForOrder = async (opts: { paymentRef: string }) => {
    setQpayLoading(true);
    try {
      const resp = await fetch("/api/qpay/invoice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paymentRef: opts.paymentRef }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        invoice?: QPayClientInvoice;
        error?: string;
      };
      if (resp.ok && data.ok && data.invoice) {
        setQpayInvoice(data.invoice);
      } else {
        setNotice({
          ok: false,
          text: data.error ?? "QPay QR үүсгэж чадсангүй.",
        });
      }
    } finally {
      setQpayLoading(false);
    }
  };

  const handleSaveSchedule = async (task: TaskItem, overrideLocalVal?: string) => {
    if (savingTaskId === task.id) return;
    const rawVal =
      overrideLocalVal !== undefined
        ? overrideLocalVal
        : (scheduleDrafts[task.id] ?? "");
    let closesAtIso: string | null = null;
    if (rawVal.trim()) {
      const parsedDate = new Date(rawVal);
      if (Number.isNaN(parsedDate.getTime())) {
        setNotice({
          ok: false,
          text: "Хаах огноо/цагийн формат буруу байна.",
        });
        return;
      }
      closesAtIso = parsedDate.toISOString();
    }
    setSavingTaskId(task.id);
    try {
      const res = await updateMyCampaign({
        taskId: task.id,
        title: task.title,
        description: task.description,
        instructions: task.instructions,
        targetAgeGroup: task.targetAgeGroup ?? "all",
        targetOccupation: task.targetOccupation ?? "all",
        closesAt: closesAtIso,
      });
      setNotice({ ok: res.ok, text: res.message });
    } catch {
      setNotice({
        ok: false,
        text: "Хугацааны өөрчлөлтийг хадгалж чадсангүй. Дахин оролдоно уу.",
      });
    } finally {
      setSavingTaskId(null);
    }
  };

  const handleSaveEdit = async (task: TaskItem) => {
    const draft = editDrafts[task.id];
    if (!draft || savingTaskId === task.id) return;
    setSavingTaskId(task.id);
    setNotice(null);

    try {
      try {
        const auditResp = await fetch("/api/verify-campaign", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: draft.title,
            description: draft.description,
            notes: draft.instructions,
            questions:
              task.category === "survey" ? draft.questions : undefined,
          }),
        });
        const auditData = (await auditResp.json().catch(() => null)) as {
          status?: "safe" | "caution" | "blocked";
          issues?: string[];
          suggestionMn?: string;
        } | null;

        if (auditData?.status === "blocked") {
          setNotice({
            ok: false,
            text:
              auditData.suggestionMn ||
              auditData.issues?.[0] ||
              "Агуулга нь нууцлал эсвэл аюулгүй байдлын шаардлагад нийцэхгүй байна.",
          });
          return;
        }
      } catch {
        // Server /api/campaigns/update still enforces mandatory moderation
      }

      const canEditQs = task.category === "survey" && task.quotaUsed === 0;
      const res = await updateMyCampaign({
        taskId: task.id,
        title: draft.title,
        description: draft.description,
        instructions: draft.instructions,
        targetAgeGroup: draft.targetAgeGroup,
        targetOccupation: draft.targetOccupation,
        closesAt: task.closesAt ?? null,
        questions: canEditQs ? draft.questions : undefined,
      });
      setNotice({ ok: res.ok, text: res.message });
    } catch {
      setNotice({
        ok: false,
        text: "Өөрчлөлтийг хадгалж чадсангүй. Дахин оролдоно уу.",
      });
    } finally {
      setSavingTaskId(null);
    }
  };

  const handleDownloadJson = async (task: TaskItem) => {
    const rep =
      reportsByTaskId[task.id] ?? (await getAdvertiserSurveyReport(task.id));
    if (!rep) {
      setNotice({ ok: false, text: "Тайлан татахад алдаа гарлаа." });
      return;
    }
    if (rep.lockedByKAnonymity) {
      setNotice({
        ok: false,
        text: `k-Anonymity нууцлал: дор хаяж ${rep.minRequired} баталгаажсан хариултын дараа JSON татна (одоо: ${rep.totalApproved}).`,
      });
      return;
    }
    const payload = {
      exportedAt: new Date().toISOString(),
      taskId: task.id,
      title: task.title,
      totalApproved: rep.totalApproved,
      questions: rep.questions,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `candyxen-report-${task.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setNotice({
      ok: true,
      text: `${rep.totalApproved} баталгаажсан хариултын JSON тайлан татагдлаа.`,
    });
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-8">
      {/* Header + Studio Mode Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-accent-text">
            Захиалагчийн удирдлагын систем
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-text mt-0.5">
            Судалгаа &amp; Даалгавар удирдах
          </h1>
          <p className="text-xs sm:text-sm text-text-muted mt-1">
            Кампанит ажлын явцыг хянах, хаах хугацаа тохируулах, асуулт
            засварлах болон үр дүнг CSV / JSON форматаар татаж авах самбар.
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-border bg-surface-2 p-1 gap-1 self-start shrink-0">
          <Link
            href="/advertise"
            className="inline-flex items-center gap-1.5 rounded-lg px-3.5 min-h-[38px] text-xs font-semibold text-text-muted hover:text-text transition-colors"
          >
            <Megaphone className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Шинэ захиалга</span>
          </Link>
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3.5 min-h-[38px] text-xs font-semibold text-accent-fg shadow-xs">
            <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Судалгаа удирдах</span>
          </span>
        </div>
      </div>

      {notice && (
        <div
          role="status"
          aria-live="polite"
          className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-xs font-semibold ${
            notice.ok
              ? "border-good/35 bg-good/12 text-good"
              : "border-danger/35 bg-danger/12 text-danger"
          }`}
        >
          {notice.ok ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
          ) : (
            <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {!isHydrated ? (
        <div className="ink-card p-6 text-center text-xs text-text-muted">
          Ачаалж байна...
        </div>
      ) : !isAuthenticated ? (
        <div className="ink-card flex flex-wrap items-center justify-between gap-3 p-6 text-xs">
          <div className="space-y-1 max-w-xl">
            <p className="font-bold text-sm text-text flex items-center gap-1.5">
              <Lock className="h-4 w-4 text-accent-text" aria-hidden="true" />
              Захиалагчийн самбар руу нэвтрэх
            </p>
            <p className="text-text-muted leading-relaxed">
              Өөрийн гаргасан судалгаа, даалгаврыг хянах, хугацааг нь өөрчлөх,
              засварлах болон тайлан татахын тулд бүртгэлдээ нэвтэрнэ үү.
            </p>
          </div>
          <Link
            href="/auth"
            className="ink-btn-primary min-h-[40px] rounded-full px-5 py-2 font-semibold"
          >
            Нэвтрэх / Бүртгүүлэх
          </Link>
        </div>
      ) : (
        <>
          {/* 4 KPI Summary Bento Cards */}
          <section
            aria-label="Захиалгын нэгдсэн үзүүлэлт"
            className="grid grid-cols-2 lg:grid-cols-4 gap-3"
          >
            <SculpturalCard className="p-4">
              <DepthLayer depth="float" className="space-y-1">
                <p className="text-[11px] font-semibold text-text-muted flex items-center gap-1.5">
                  <Activity className="h-3.5 w-3.5 text-accent-text" aria-hidden="true" />
                  Нийт кампанит ажил
                </p>
                <p className="font-mono text-2xl font-extrabold tabular-nums text-text">
                  {kpis.totalCampaigns}
                </p>
                <p className="text-[11px] text-text-subtle tabular-nums">
                  {kpis.activeCount} идэвхтэй · {kpis.closedCount} хаагдсан
                </p>
              </DepthLayer>
            </SculpturalCard>

            <SculpturalCard className="p-4">
              <DepthLayer depth="float" className="space-y-1">
                <p className="text-[11px] font-semibold text-text-muted flex items-center gap-1.5">
                  <Users className="h-3.5 w-3.5 text-good" aria-hidden="true" />
                  Цугларсан хариулт
                </p>
                <p className="font-mono text-2xl font-extrabold tabular-nums text-text">
                  {kpis.totalUsed}
                  <span className="text-sm font-semibold text-text-muted">
                    /{kpis.totalQuota}
                  </span>
                </p>
                <p className="text-[11px] text-text-subtle">Нийт оролцогч</p>
              </DepthLayer>
            </SculpturalCard>

            <SculpturalCard className="p-4">
              <DepthLayer depth="float" className="space-y-1">
                <p className="text-[11px] font-semibold text-text-muted flex items-center gap-1.5">
                  <BarChart3 className="h-3.5 w-3.5 text-accent-text" aria-hidden="true" />
                  Дундаж дүүргэлт
                </p>
                <p className="font-mono text-2xl font-extrabold tabular-nums text-accent-text">
                  {kpis.fillPct}%
                </p>
                <p className="text-[11px] text-text-subtle">Квотын биелэлт</p>
              </DepthLayer>
            </SculpturalCard>

            <SculpturalCard className="p-4">
              <DepthLayer depth="float" className="space-y-1">
                <p className="text-[11px] font-semibold text-text-muted flex items-center gap-1.5">
                  <RotateCcw className="h-3.5 w-3.5 text-gold" aria-hidden="true" />
                  Нийт төсөв
                </p>
                <p className="font-mono text-xl sm:text-2xl font-extrabold tabular-nums text-text">
                  {formatMnt(kpis.totalSpentMnt)}
                </p>
                <p className="text-[11px] text-good tabular-nums">
                  {kpis.totalRefundedMnt > 0
                    ? `Буцаалт: ${formatMnt(kpis.totalRefundedMnt)}`
                    : "Үлдсэн квот 100% буцаалттай"}
                </p>
              </DepthLayer>
            </SculpturalCard>
          </section>

          {/* Filter Pills & Search */}
          <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { key: "all", label: "Бүгд" },
                  { key: "active", label: "Идэвхтэй" },
                  { key: "paused", label: "Түр зогссон" },
                  { key: "closed", label: "Хаагдсан" },
                  { key: "awaiting_payment", label: "Төлбөр хүлээгдэж буй" },
                ] as const
              ).map((pill) => {
                const active = statusFilter === pill.key;
                return (
                  <button
                    key={pill.key}
                    type="button"
                    onClick={() => setStatusFilter(pill.key)}
                    className={`min-h-[34px] rounded-full border px-3.5 text-xs font-semibold transition-colors cursor-pointer ${
                      active
                        ? "border-accent-border bg-accent text-accent-fg"
                        : "border-border bg-surface text-text-muted hover:text-text"
                    }`}
                  >
                    {pill.label}
                  </button>
                );
              })}
            </div>

            <div className="relative flex items-center sm:w-64">
              <Search
                className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-text-subtle"
                aria-hidden="true"
              />
              <label htmlFor="manage_search_input" className="visually-hidden">
                Судалгаа хайх
              </label>
              <input
                id="manage_search_input"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Нэр эсвэл кодоор хайх..."
                className="h-9 w-full rounded-full border border-border bg-surface pl-9 pr-3 text-xs text-text placeholder:text-text-subtle focus:border-accent focus:outline-none"
              />
            </div>
          </section>

          {/* Campaign Cards */}
          {enrichedOrders.length === 0 ? (
            <div className="ink-card p-8 text-center space-y-3">
              <p className="text-sm font-semibold text-text">
                {myOrders.length === 0
                  ? "Та одоогоор судалгаа болон даалгавар захиалаагүй байна."
                  : "Шүүлтүүрт тохирох захиалга олдсонгүй."}
              </p>
              <Link
                href="/advertise"
                className="ink-btn-primary inline-flex min-h-[40px] rounded-full px-5 text-xs font-semibold"
              >
                Шинэ захиалга үүсгэх →
              </Link>
            </div>
          ) : (
            <div className="space-y-4">
              {enrichedOrders.map(({ ord, linkedTask, derivedStatus }) => {
                const stateKey = linkedTask?.id ?? ord.id;
                const currentTab: CampaignCardTab =
                  activeCardTabs[stateKey] ?? "monitor";
                const report = linkedTask
                  ? reportsByTaskId[linkedTask.id]
                  : null;
                const editDraft = linkedTask
                  ? editDrafts[linkedTask.id]
                  : undefined;

                const taskSubs = linkedTask
                  ? submissions.filter((s) => s.taskId === linkedTask.id)
                  : [];
                const approvedCount =
                  linkedTask?.approvedCount !== undefined
                    ? linkedTask.approvedCount
                    : taskSubs.filter((s) => s.status === "approved").length;
                const pendingCount =
                  linkedTask?.pendingCount !== undefined
                    ? linkedTask.pendingCount
                    : taskSubs.filter((s) => s.status === "pending").length;
                const rejectedCount =
                  linkedTask?.rejectedCount !== undefined
                    ? linkedTask.rejectedCount
                    : taskSubs.filter((s) => s.status === "rejected").length;

                const remainingSlots = linkedTask
                  ? Math.max(
                      0,
                      linkedTask.quotaTotal -
                        linkedTask.quotaUsed -
                        pendingCount
                    )
                  : 0;
                const refundEstimateMnt =
                  linkedTask && remainingSlots > 0
                    ? Math.floor(
                        (remainingSlots / Math.max(1, linkedTask.quotaTotal)) *
                          ord.estimatedPriceMnt
                      )
                    : 0;
                const activeRefundMode =
                  ord.paymentMethod === "points_instant"
                    ? "points"
                    : (refundModes[ord.id] ?? "points");
                const activeBankDetail =
                  ord.originalPayerBank ?? refundBanks[ord.id] ?? "";
                const safetyReport = inspectCampaignSafety({
                  title: linkedTask?.title || ord.campaignTitle || "",
                  description:
                    linkedTask?.description || ord.campaignDescription || "",
                  instructions: linkedTask?.instructions,
                  questions: linkedTask?.questions ?? ord.questions,
                });

                return (
                  <article
                    key={ord.id}
                    className="ink-card p-5 space-y-4"
                  >
                    {!safetyReport.ok && (
                      <div
                        role="alert"
                        className="flex items-start gap-2.5 rounded-xl border border-danger/45 bg-danger/12 px-4 py-3 text-xs text-danger"
                      >
                        <ShieldAlert
                          className="h-4 w-4 shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                        <div className="space-y-1">
                          <p className="font-bold">
                            Аюулгүй байдлын зөрчил илэрлээ ({safetyReport.issues.join(", ")})
                          </p>
                          <p className="text-danger/90 leading-relaxed">
                            {safetyReport.reason}
                          </p>
                        </div>
                      </div>
                    )}
                    {/* Top Row */}
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded-md px-2.5 py-0.5 text-[11px] font-semibold ${
                              ord.status === "refunded"
                                ? "bg-danger/15 text-danger"
                                : ord.status === "paid_pending_review" ||
                                    (ord.status === "new" &&
                                      ord.packageType === "banner" &&
                                      ord.paymentMethod === "points_instant")
                                  ? "bg-gold/15 text-gold"
                                  : ord.paymentMethod === "inquiry" &&
                                      (ord.status === "new" ||
                                        ord.status === "contacted")
                                    ? "bg-surface-2 text-text-muted"
                                    : derivedStatus === "active"
                                      ? "bg-good/15 text-good"
                                      : derivedStatus === "paused"
                                        ? "bg-gold/15 text-gold"
                                        : derivedStatus === "awaiting_payment"
                                          ? "bg-gold/15 text-gold"
                                          : "bg-surface-2 text-text-muted"
                            }`}
                          >
                            {ord.status === "refunded"
                              ? "Буцаагдсан"
                              : ord.status === "paid_pending_review" ||
                                  (ord.status === "new" &&
                                    ord.packageType === "banner" &&
                                    ord.paymentMethod === "points_instant")
                                ? "Төлөгдсөн · Байршуулалт хүлээгдэж буй"
                                : ord.paymentMethod === "inquiry" &&
                                    ord.status === "new"
                                  ? "Хүсэлт илгээгдсэн"
                                  : ord.paymentMethod === "inquiry" &&
                                      ord.status === "contacted"
                                    ? "Холбогдсон"
                                    : derivedStatus === "active"
                                      ? "Идэвхтэй"
                                      : derivedStatus === "paused"
                                        ? "Түр зогссон"
                                        : derivedStatus === "awaiting_payment"
                                          ? `Төлбөр хүлээгдэж буй · ${ord.paymentRef}`
                                          : "Хаагдсан"}
                          </span>

                          <span className="rounded-md border border-border bg-surface-2 px-2 py-0.5 text-[11px] text-text-muted">
                            {ord.packageType === "survey"
                              ? "Судалгаа"
                              : ord.packageType === "social"
                                ? "Сошиал даалгавар"
                                : "Спонсор баннер"}
                          </span>

                          {linkedTask && (
                            <span className="inline-flex items-center gap-1 text-[11px] text-text-muted">
                              <Clock className="h-3 w-3" aria-hidden="true" />
                              Хаах: {formatMnDateTime(linkedTask.closesAt)}
                            </span>
                          )}
                        </div>

                        <h2 className="text-base font-bold text-text break-words">
                          {linkedTask?.title || ord.campaignTitle || ord.orgName}
                        </h2>
                        <p className="text-xs text-text-muted tabular-nums">
                          Байгууллага: <strong className="text-text">{ord.orgName}</strong> ·
                          Өртөг: {formatMnt(ord.estimatedPriceMnt)}
                        </p>
                      </div>

                      {/* Quick Action Controls */}
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {ord.status === "awaiting_payment" && ord.paymentRef && (
                          <>
                            <button
                              type="button"
                              disabled={qpayLoading}
                              onClick={() =>
                                void openQPayForOrder({
                                  paymentRef: ord.paymentRef!,
                                })
                              }
                              className="ink-btn-primary min-h-[36px] rounded-full px-4 text-xs font-semibold gap-1.5 cursor-pointer"
                            >
                              <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>QPay QR төлөх</span>
                            </button>
                            {process.env.NODE_ENV !== "production" && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const actRes = await confirmLocalOrderPaid(ord.id);
                                  setNotice({
                                    ok: actRes.ok,
                                    text: actRes.message,
                                  });
                                }}
                                className="inline-flex items-center gap-1.5 min-h-[36px] rounded-full border border-good/40 bg-good/15 px-3.5 text-xs font-semibold text-good hover:bg-good/20 cursor-pointer"
                              >
                                <CheckCircle2
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                                <span>Төлбөр авсан болгох (Тест)</span>
                              </button>
                            )}
                          </>
                        )}

                        {linkedTask && derivedStatus !== "closed" && (
                          <>
                            <button
                              type="button"
                              onClick={async () => {
                                const res = await toggleMyCampaignActive(
                                  linkedTask.id
                                );
                                setNotice({ ok: res.ok, text: res.message });
                              }}
                              className="ink-btn-secondary min-h-[36px] gap-1.5 rounded-lg px-3 text-xs font-semibold cursor-pointer"
                            >
                              {linkedTask.isActive === false ? (
                                <>
                                  <PlayCircle
                                    className="h-3.5 w-3.5 text-good"
                                    aria-hidden="true"
                                  />
                                  Сэргээх
                                </>
                              ) : (
                                <>
                                  <PauseCircle
                                    className="h-3.5 w-3.5 text-gold"
                                    aria-hidden="true"
                                  />
                                  Түр зогсоох
                                </>
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={async () => {
                                const res = await closeMyCampaign(linkedTask.id);
                                setNotice({ ok: res.ok, text: res.message });
                              }}
                              className="inline-flex items-center min-h-[36px] gap-1.5 rounded-lg border border-danger/35 bg-danger/10 px-3 text-xs font-semibold text-danger hover:bg-danger/15 cursor-pointer"
                            >
                              <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                              Шууд хаах
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {ord.status === "awaiting_payment" &&
                      qpayInvoice &&
                      qpayInvoice.senderInvoiceNo === ord.paymentRef && (
                        <QPayInvoicePanel
                          invoice={qpayInvoice}
                          onPaid={async (receipt) => {
                            const actRes = await confirmLocalOrderPaid(
                              ord.id,
                              receipt
                            );
                            setNotice({ ok: actRes.ok, text: actRes.message });
                          }}
                          onEbarimtIssued={(receipt, issuedAt) => {
                            recordOrderEbarimtIssued(ord.id, receipt, issuedAt);
                          }}
                        />
                      )}

                    {/* Persistent e-Barimt 3.0 Panel for all QPay-paid orders (surveys, social & sponsor banners) */}
                    <OrderEbarimtPanel
                      order={ord}
                      onIssued={(receipt, issuedAt) => {
                        recordOrderEbarimtIssued(ord.id, receipt, issuedAt);
                        setNotice({
                          ok: true,
                          text: "e-Баримт 3.0 амжилттай бүртгэгдэж хадгалагдлаа.",
                        });
                      }}
                    />

                    {/* Inner Card Tabs */}
                    {linkedTask && (
                      <>
                        <div
                          role="tablist"
                          aria-label="Захиалгын удирдлага"
                          className="flex flex-wrap gap-1.5 border-b border-border pb-3"
                        >
                          {(
                            [
                              {
                                key: "monitor",
                                label: "Хянах",
                                icon: Activity,
                              },
                              {
                                key: "schedule",
                                label: "Хугацаа & Буцаалт",
                                icon: CalendarClock,
                              },
                              {
                                key: "edit",
                                label: "Засварлах",
                                icon: Edit3,
                              },
                              ...(linkedTask.category === "survey"
                                ? [
                                    {
                                      key: "results" as const,
                                      label: "Үр дүн & Татах",
                                      icon: Download,
                                    },
                                  ]
                                : []),
                            ] as const
                          ).map((t) => {
                            const Icon = t.icon;
                            const isActive = currentTab === t.key;
                            return (
                              <button
                                key={t.key}
                                type="button"
                                role="tab"
                                aria-selected={isActive}
                                onClick={() =>
                                  handleSelectCardTab(
                                    ord.id,
                                    linkedTask,
                                    t.key
                                  )
                                }
                                className={`inline-flex items-center gap-1.5 min-h-[34px] rounded-lg border px-3 text-xs font-semibold transition-colors cursor-pointer ${
                                  isActive
                                    ? "border-border-strong bg-surface-2 text-text"
                                    : "border-border bg-surface-2 text-text-muted hover:text-text"
                                }`}
                              >
                                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>{t.label}</span>
                              </button>
                            );
                          })}
                        </div>

                        {/* TAB 1: MONITOR */}
                        {currentTab === "monitor" && (
                          <div className="space-y-3">
                            <div className="space-y-1.5">
                              <div className="flex flex-wrap justify-between gap-2 text-xs text-text-muted">
                                <span className="font-mono tabular-nums">
                                  Дүүргэлт: {linkedTask.quotaUsed} /{" "}
                                  {linkedTask.quotaTotal} оролцогч
                                </span>
                                <Link
                                  href={
                                    linkedTask.category === "survey"
                                      ? `/survey/${linkedTask.id}`
                                      : "/offerwalls"
                                  }
                                  className="inline-flex items-center gap-1 text-accent-text hover:underline"
                                >
                                  Хэрэглэгчийн харагдац үзэх
                                  <ExternalLink
                                    className="h-3 w-3"
                                    aria-hidden="true"
                                  />
                                </Link>
                              </div>
                              <div className="h-2.5 w-full rounded-full bg-surface-2 overflow-hidden">
                                <div
                                  className="h-full bg-accent transition-all"
                                  style={{
                                    width: `${Math.min(
                                      100,
                                      Math.round(
                                        (linkedTask.quotaUsed /
                                          Math.max(1, linkedTask.quotaTotal)) *
                                          100
                                      )
                                    )}%`,
                                  }}
                                />
                              </div>
                            </div>

                            <div className="grid grid-cols-3 gap-2 text-xs tabular-nums">
                              <div className="rounded-xl border border-border bg-surface-2 p-2.5">
                                <p className="text-[11px] text-text-muted">
                                  Баталгаажсан
                                </p>
                                <p className="font-mono font-bold text-good mt-0.5">
                                  {Math.max(linkedTask.quotaUsed, approvedCount)}
                                </p>
                              </div>
                              <div className="rounded-xl border border-border bg-surface-2 p-2.5">
                                <p className="text-[11px] text-text-muted">
                                  Хянагдаж буй
                                </p>
                                <p className="font-mono font-bold text-gold mt-0.5">
                                  {pendingCount}
                                </p>
                              </div>
                              <div className="rounded-xl border border-border bg-surface-2 p-2.5">
                                <p className="text-[11px] text-text-muted">
                                  Цуцлагдсан
                                </p>
                                <p className="font-mono font-bold text-danger mt-0.5">
                                  {rejectedCount}
                                </p>
                              </div>
                            </div>

                            {ord.refundNote && (
                              <div className="rounded-xl border border-good/30 bg-good/10 px-3.5 py-2.5 text-xs text-good font-semibold">
                                {ord.refundNote}
                              </div>
                            )}
                          </div>
                        )}

                        {/* TAB 2: SCHEDULE & REFUND */}
                        {currentTab === "schedule" && (
                          <div className="space-y-4">
                            <div className="rounded-xl border border-border bg-surface-2 p-4 space-y-3">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="text-xs font-bold text-text">
                                  Хаах огноо, цаг тохируулах
                                </p>
                                <span className="text-[11px] text-text-muted">
                                  Одоо: {formatMnDateTime(linkedTask.closesAt)}
                                </span>
                              </div>

                              <div className="flex flex-wrap gap-1.5">
                                {[3, 7, 14].map((d) => (
                                  <button
                                    key={d}
                                    type="button"
                                    onClick={() => {
                                      const val = addDaysDatetimeLocal(d);
                                      setScheduleDrafts((prev) => ({
                                        ...prev,
                                        [linkedTask.id]: val,
                                      }));
                                    }}
                                    className="rounded-lg border border-border bg-surface px-2.5 py-1 text-[11px] font-semibold text-text-muted hover:text-text cursor-pointer"
                                  >
                                    +{d} хоног
                                  </button>
                                ))}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setScheduleDrafts((prev) => ({
                                      ...prev,
                                      [linkedTask.id]: "",
                                    }));
                                  }}
                                  className="rounded-lg border border-border bg-surface px-2.5 py-1 text-[11px] font-semibold text-text-muted hover:text-text cursor-pointer"
                                >
                                  Хугацаагүй болгох
                                </button>
                              </div>

                              <div className="flex flex-wrap gap-2">
                                <input
                                  type="datetime-local"
                                  aria-label="Хаах огноо ба цаг"
                                  value={
                                    scheduleDrafts[linkedTask.id] ??
                                    toDatetimeLocalValue(linkedTask.closesAt)
                                  }
                                  onChange={(e) =>
                                    setScheduleDrafts((prev) => ({
                                      ...prev,
                                      [linkedTask.id]: e.target.value,
                                    }))
                                  }
                                  className="ink-input font-mono text-xs flex-1 min-w-[200px]"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleSaveSchedule(linkedTask)
                                  }
                                  className="ink-btn-primary min-h-[40px] rounded-xl px-4 text-xs font-semibold cursor-pointer"
                                >
                                  Хаах цаг хадгалах
                                </button>
                              </div>
                            </div>

                            {ord.status === "refunded" ||
                            ord.refundStatus === "requested" ||
                            ord.refundStatus === "pending_bank" ||
                            ord.refundStatus === "processing" ||
                            ord.refundStatus === "completed" ? (
                              <div className="rounded-xl border border-good/30 bg-good/10 px-4 py-3 text-xs text-good font-semibold">
                                {ord.refundNote ||
                                  (ord.refundStatus === "requested"
                                    ? "Банкны буцаалтын хүсэлт илгээгдсэн байна."
                                    : "Буцаалт хийгдсэн байна.")}
                              </div>
                            ) : remainingSlots > 0 &&
                              (ord.status === "live" ||
                                ord.status === "completed") ? (
                              <div className="rounded-xl border border-border bg-surface-2 p-4 space-y-3">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <p className="text-xs font-bold text-text">
                                    Үлдсэн квотын 100% буцаалт
                                  </p>
                                  <span className="font-mono text-xs tabular-nums text-accent-text font-bold">
                                    {remainingSlots} үлдсэн (~
                                    {formatMnt(refundEstimateMnt)})
                                  </span>
                                </div>

                                <div className="flex flex-wrap gap-2">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setRefundModes((prev) => ({
                                        ...prev,
                                        [ord.id]: "points",
                                      }))
                                    }
                                    className={`rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                                      activeRefundMode === "points"
                                        ? "border-border-strong bg-surface-2 text-text"
                                        : "border-border bg-surface text-text-muted"
                                    }`}
                                  >
                                    Оноогоор шууд буцаах
                                  </button>
                                  {ord.paymentMethod !== "points_instant" && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setRefundModes((prev) => ({
                                          ...prev,
                                          [ord.id]: "bank",
                                        }))
                                      }
                                      className={`rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                                        activeRefundMode === "bank"
                                          ? "border-border-strong bg-surface-2 text-text"
                                          : "border-border bg-surface text-text-muted"
                                      }`}
                                    >
                                      Банкны дансаар буцаах
                                    </button>
                                  )}
                                </div>

                                {activeRefundMode === "bank" && (
                                  <div className="space-y-2.5">
                                    <div className="rounded-lg border border-gold/30 bg-gold/10 px-3 py-2 text-[11px] text-text leading-relaxed space-y-1">
                                      <p className="font-semibold text-gold">
                                        Зөвхөн анх төлсөн данс руу буцаана · e-Баримтын журам
                                      </p>
                                      <p className="text-text-muted">
                                        Гуравдагч этгээдийн эсвэл өөр данс руу шилжүүлэхгүй.
                                        QPay P2P төлбөр нь банкны нууцлалын дагуу шилжүүлэгчийн
                                        дансны дугаарыг API-аар илгээдэггүй тул санхүүгийн хэлтэс
                                        QPay гүйлгээний баримтыг орлогын хуулгатай тулгасны дараа
                                        зөвхөн анхны эх данс руу буцаана. Хэрэв{" "}
                                        <strong className="text-text">e-Баримт</strong> хэвлүүлсэн
                                        бол анхны баримтыг цуцалж (ААН бол хүлээн авагч тал{" "}
                                        <span className="font-mono">ebarimt.mn</span> дээр
                                        зөвшөөрнө), гүйцэтгэсэн дүнгээр шинэ баримт олгосны дараа
                                        үлдэгдлийг буцаана.{" "}
                                        <Link
                                          href="/refund-policy"
                                          className="font-semibold text-accent-text hover:underline"
                                        >
                                          Буцаалтын бодлого →
                                        </Link>
                                      </p>
                                      {(ord.paymentRef ||
                                        ord.qpayReceipt?.paymentId ||
                                        ord.qpayReceipt?.paymentWallet ||
                                        ord.qpayReceipt?.bankTransactionNo) && (
                                        <p className="font-mono text-[10px] text-accent-text pt-0.5">
                                          {[
                                            ord.paymentRef
                                              ? `Код: ${ord.paymentRef}`
                                              : null,
                                            ord.qpayReceipt?.paymentId
                                              ? `QPay ID: ${ord.qpayReceipt.paymentId}`
                                              : null,
                                            ord.qpayReceipt?.paymentWallet
                                              ? `Апп: ${ord.qpayReceipt.paymentWallet}`
                                              : null,
                                            ord.qpayReceipt?.bankTransactionNo
                                              ? `Банк гүйлгээ №: ${ord.qpayReceipt.bankTransactionNo}`
                                              : null,
                                          ]
                                            .filter(Boolean)
                                            .join(" · ")}
                                        </p>
                                      )}
                                    </div>

                                    <input
                                      type="text"
                                      value={activeBankDetail}
                                      disabled={Boolean(ord.originalPayerBank)}
                                      onChange={(e) =>
                                        setRefundBanks((prev) => ({
                                          ...prev,
                                          [ord.id]: e.target.value,
                                        }))
                                      }
                                      placeholder="Анх төлсөн IBAN дансны дугаар, эзэмшигчийн нэр (MN...)"
                                      className="ink-input text-xs disabled:opacity-75"
                                    />
                                    {ord.originalPayerBank && (
                                      <p className="text-[10px] text-good">
                                        Анх төлбөр хийсэн эх дансаар түгжигдсэн байна.
                                      </p>
                                    )}
                                  </div>
                                )}

                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <p className="text-[11px] text-text-muted">
                                    Ашиглагдаагүй {remainingSlots} оролцогчийн
                                    үнийн дүнг бүрэн буцаана.
                                  </p>
                                  <button
                                    type="button"
                                    disabled={refundLoadingOrderId === ord.id}
                                    onClick={async () => {
                                      setRefundLoadingOrderId(ord.id);
                                      const res = await refundUnfilledCampaign({
                                        orderId: ord.id,
                                        refundMode: activeRefundMode,
                                        bankDetails:
                                          activeBankDetail.trim() || undefined,
                                      });
                                      setRefundLoadingOrderId(null);
                                      setNotice({
                                        ok: res.ok,
                                        text: res.message,
                                      });
                                    }}
                                    className="ink-btn-primary min-h-[38px] rounded-lg px-4 text-xs font-semibold cursor-pointer disabled:opacity-50"
                                  >
                                    {refundLoadingOrderId === ord.id
                                      ? "Боловсруулж байна..."
                                      : "Баталгаажуулж буцаах"}
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <p className="text-xs text-text-muted">
                                Квот 100% дүүрсэн тул буцаах үлдэгдэлгүй байна.
                              </p>
                            )}
                          </div>
                        )}

                        {/* TAB 3: EDIT */}
                        {currentTab === "edit" && editDraft && (
                          <div className="space-y-4">
                            {linkedTask.quotaUsed > 0 && (
                              <div className="flex items-start gap-2 rounded-xl border border-gold/35 bg-gold/10 px-3.5 py-2.5 text-xs text-gold">
                                <Lock
                                  className="h-4 w-4 shrink-0 mt-0.5"
                                  aria-hidden="true"
                                />
                                <span>
                                  Энэ судалгаанд аль хэдийн{" "}
                                  <strong>{linkedTask.quotaUsed}</strong>{" "}
                                  оролцогч хариулт илгээсэн тул өгөгдлийн
                                  үнэн зөвийг хамгаалах үүднээс асуултуудыг
                                  засварлах боломжгүй (зөвхөн гарчиг, тайлбар
                                  болон зорилтот бүлгийг шинэчилж болно).
                                </span>
                              </div>
                            )}

                            <div className="grid grid-cols-1 gap-3">
                              <div>
                                <label className="block text-xs font-semibold text-text mb-1">
                                  Гарчиг
                                </label>
                                <input
                                  type="text"
                                  value={editDraft.title}
                                  onChange={(e) =>
                                    setEditDrafts((prev) => ({
                                      ...prev,
                                      [linkedTask.id]: {
                                        ...prev[linkedTask.id],
                                        title: e.target.value,
                                      },
                                    }))
                                  }
                                  className="ink-input text-xs"
                                />
                              </div>

                              <div>
                                <label className="block text-xs font-semibold text-text mb-1">
                                  Тайлбар
                                </label>
                                <textarea
                                  rows={2}
                                  value={editDraft.description}
                                  onChange={(e) =>
                                    setEditDrafts((prev) => ({
                                      ...prev,
                                      [linkedTask.id]: {
                                        ...prev[linkedTask.id],
                                        description: e.target.value,
                                      },
                                    }))
                                  }
                                  className="w-full rounded-xl border border-border bg-surface-2 px-3 py-2 text-xs text-text focus:border-accent focus:outline-none"
                                />
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div className="space-y-1.5">
                                  <span className="block text-xs font-semibold text-text">
                                    Зорилтот нас (Олон сонголт)
                                  </span>
                                  <div className="flex flex-wrap gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setEditDrafts((prev) => ({
                                          ...prev,
                                          [linkedTask.id]: {
                                            ...prev[linkedTask.id],
                                            targetAgeGroup: "all",
                                          },
                                        }))
                                      }
                                      className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                                        parseTargetAges(editDraft.targetAgeGroup)
                                          .length === 0
                                          ? "border-accent-border bg-accent text-accent-fg"
                                          : "border-border bg-surface-2 text-text-muted"
                                      }`}
                                    >
                                      Бүх насны хэрэглэгч
                                    </button>
                                    {(
                                      Object.keys(
                                        AGE_GROUP_LABELS
                                      ) as AgeGroup[]
                                    ).map((k) => {
                                      const active = parseTargetAges(
                                        editDraft.targetAgeGroup
                                      ).includes(k);
                                      return (
                                        <button
                                          key={k}
                                          type="button"
                                          onClick={() =>
                                            setEditDrafts((prev) => ({
                                              ...prev,
                                              [linkedTask.id]: {
                                                ...prev[linkedTask.id],
                                                targetAgeGroup: toggleTargetAge(
                                                  prev[linkedTask.id]
                                                    .targetAgeGroup,
                                                  k
                                                ),
                                              },
                                            }))
                                          }
                                          className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                                            active
                                              ? "border-accent-border bg-accent text-accent-fg"
                                              : "border-border bg-surface-2 text-text-muted"
                                          }`}
                                        >
                                          {AGE_GROUP_LABELS[k]}
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>

                                <div className="space-y-1.5">
                                  <span className="block text-xs font-semibold text-text">
                                    Зорилтот ангилал (Олон сонголт)
                                  </span>
                                  <div className="flex flex-wrap gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setEditDrafts((prev) => ({
                                          ...prev,
                                          [linkedTask.id]: {
                                            ...prev[linkedTask.id],
                                            targetOccupation: "all",
                                          },
                                        }))
                                      }
                                      className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                                        parseTargetOccupations(
                                          editDraft.targetOccupation
                                        ).length === 0
                                          ? "border-accent-border bg-accent text-accent-fg"
                                          : "border-border bg-surface-2 text-text-muted"
                                      }`}
                                    >
                                      Бүх ангилал
                                    </button>
                                    {(
                                      Object.keys(
                                        OCCUPATION_LABELS
                                      ) as OccupationType[]
                                    ).map((k) => {
                                      const active = parseTargetOccupations(
                                        editDraft.targetOccupation
                                      ).includes(k);
                                      return (
                                        <button
                                          key={k}
                                          type="button"
                                          onClick={() =>
                                            setEditDrafts((prev) => ({
                                              ...prev,
                                              [linkedTask.id]: {
                                                ...prev[linkedTask.id],
                                                targetOccupation:
                                                  toggleTargetOccupation(
                                                    prev[linkedTask.id]
                                                      .targetOccupation,
                                                    k
                                                  ),
                                              },
                                            }))
                                          }
                                          className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                                            active
                                              ? "border-accent-border bg-accent text-accent-fg"
                                              : "border-border bg-surface-2 text-text-muted"
                                          }`}
                                        >
                                          {OCCUPATION_LABELS[k]}
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                              </div>

                              {linkedTask.category === "survey" &&
                                editDraft.questions.length > 0 && (
                                  <div className="space-y-2.5 pt-1">
                                    <p className="text-xs font-bold text-text">
                                      Асуултууд ({editDraft.questions.length})
                                    </p>
                                    {editDraft.questions.map((q, qIdx) => (
                                      <div
                                        key={q.id}
                                        className="rounded-xl border border-border bg-surface-2 p-3 space-y-2"
                                      >
                                        <p className="text-[11px] font-semibold text-text-muted">
                                          Асуулт #{qIdx + 1} (
                                          {q.type === "single"
                                            ? "Сонголт"
                                            : "Бичих"}
                                          )
                                        </p>
                                        <input
                                          type="text"
                                          disabled={linkedTask.quotaUsed > 0}
                                          value={q.prompt}
                                          onChange={(e) => {
                                            const val = e.target.value;
                                            setEditDrafts((prev) => {
                                              const curr = prev[linkedTask.id];
                                              return {
                                                ...prev,
                                                [linkedTask.id]: {
                                                  ...curr,
                                                  questions: curr.questions.map(
                                                    (item, i) =>
                                                      i === qIdx
                                                        ? {
                                                            ...item,
                                                            prompt: val,
                                                          }
                                                        : item
                                                  ),
                                                },
                                              };
                                            });
                                          }}
                                          className="ink-input text-xs disabled:opacity-60 disabled:cursor-not-allowed"
                                        />
                                        {q.type === "single" &&
                                          q.options &&
                                          q.options.length > 0 && (
                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                              {q.options.map((opt, oIdx) => (
                                                <input
                                                  key={oIdx}
                                                  type="text"
                                                  disabled={linkedTask.quotaUsed > 0}
                                                  value={opt}
                                                  onChange={(e) => {
                                                    const oval = e.target.value;
                                                    setEditDrafts((prev) => {
                                                      const curr =
                                                        prev[linkedTask.id];
                                                      return {
                                                        ...prev,
                                                        [linkedTask.id]: {
                                                          ...curr,
                                                          questions:
                                                            curr.questions.map(
                                                              (item, i) =>
                                                                i === qIdx
                                                                  ? {
                                                                      ...item,
                                                                      options: (
                                                                        item.options ??
                                                                        []
                                                                      ).map(
                                                                        (
                                                                          o,
                                                                          oi
                                                                        ) =>
                                                                          oi ===
                                                                          oIdx
                                                                            ? oval
                                                                            : o
                                                                      ),
                                                                    }
                                                                  : item
                                                            ),
                                                        },
                                                      };
                                                    });
                                                  }}
                                                  className="ink-input text-[11px] disabled:opacity-60 disabled:cursor-not-allowed"
                                                />
                                              ))}
                                            </div>
                                          )}
                                      </div>
                                    ))}
                                  </div>
                                )}
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                              <span className="inline-flex items-center gap-1 text-[11px] text-text-muted">
                                <Sparkles
                                  className="h-3.5 w-3.5 text-accent-text"
                                  aria-hidden="true"
                                />
                                Агуулгын шалгалтын шүүлтүүртэй
                              </span>
                              <button
                                type="button"
                                disabled={savingTaskId === linkedTask.id}
                                onClick={() => void handleSaveEdit(linkedTask)}
                                className="ink-btn-primary min-h-[40px] rounded-xl px-5 text-xs font-semibold cursor-pointer disabled:opacity-50"
                              >
                                {savingTaskId === linkedTask.id
                                  ? "Шалгаж хадгалж байна..."
                                  : "Өөрчлөлт хадгалах"}
                              </button>
                            </div>
                          </div>
                        )}

                        {/* TAB 4: RESULTS & EXPORT */}
                        {currentTab === "results" &&
                          linkedTask.category === "survey" && (
                            <div className="space-y-4">
                              {!report ? (
                                <p className="text-xs text-text-muted">
                                  Тайлан ачаалж байна...
                                </p>
                              ) : report.lockedByKAnonymity ? (
                                <div className="flex items-start gap-2.5 rounded-xl border border-gold/35 bg-gold/10 p-4 text-xs">
                                  <Lock
                                    className="h-4 w-4 text-gold shrink-0 mt-0.5"
                                    aria-hidden="true"
                                  />
                                  <div className="space-y-1">
                                    <p className="font-bold text-text">
                                      Нууцлалын түгжээ (k-Anonymity):{" "}
                                      {report.totalApproved} /{" "}
                                      {report.minRequired} баталгаажсан хариулт
                                    </p>
                                    <p className="text-text-muted leading-relaxed">
                                      Хариулагчийн хэн болохыг нууцлахын тулд
                                      дор хаяж{" "}
                                      <strong>{report.minRequired}</strong>{" "}
                                      бодит хариулт цугларсны дараа нэгдсэн
                                      график болон CSV / JSON тайлан нээгдэнэ.
                                    </p>
                                  </div>
                                </div>
                              ) : (
                                <>
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <p className="text-xs font-bold text-text">
                                      Баталгаажсан нийт хариулт:{" "}
                                      <span className="font-mono tabular-nums text-good">
                                        {report.totalApproved}
                                      </span>
                                    </p>
                                    <div className="flex flex-wrap gap-2">
                                      <button
                                        type="button"
                                        disabled={summaryLoadingId === linkedTask.id}
                                        onClick={async () => {
                                          setSummaryLoadingId(linkedTask.id);
                                          try {
                                            const resp = await fetch(
                                              "/api/campaigns/summary",
                                              {
                                                method: "POST",
                                                headers: {
                                                  "Content-Type":
                                                    "application/json",
                                                },
                                                body: JSON.stringify({
                                                  taskId: linkedTask.id,
                                                }),
                                              }
                                            );
                                            const json = (await resp
                                              .json()
                                              .catch(() => ({}))) as {
                                              ok?: boolean;
                                              error?: string;
                                              summary?: {
                                                headline: string;
                                                keyFindings: string[];
                                                openTextThemes: string[];
                                                recommendations: string[];
                                              };
                                            };
                                            if (
                                              !resp.ok ||
                                              !json.ok ||
                                              !json.summary
                                            ) {
                                              setNotice({
                                                ok: false,
                                                text:
                                                  json.error ??
                                                  "Нэгдсэн дүгнэлт үүсгэж чадсангүй.",
                                              });
                                            } else {
                                              setSummariesByTaskId((prev) => ({
                                                ...prev,
                                                [linkedTask.id]: json.summary!,
                                              }));
                                            }
                                          } catch {
                                            setNotice({
                                              ok: false,
                                              text: "Сервертэй холбогдож чадсангүй.",
                                            });
                                          } finally {
                                            setSummaryLoadingId(null);
                                          }
                                        }}
                                        className="ink-btn-secondary min-h-[36px] gap-1.5 rounded-lg px-3.5 text-xs font-semibold cursor-pointer disabled:opacity-50"
                                      >
                                        <Sparkles
                                          className="h-3.5 w-3.5 text-accent-text"
                                          aria-hidden="true"
                                        />
                                        {summaryLoadingId === linkedTask.id
                                          ? "Бэлтгэж байна…"
                                          : "Нэгдсэн дүгнэлт"}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={async () => {
                                          const res =
                                            await downloadMyCampaignCsv(
                                              linkedTask.id
                                            );
                                          setNotice({
                                            ok: res.ok,
                                            text: res.message,
                                          });
                                        }}
                                        className="ink-btn-primary min-h-[36px] gap-1.5 rounded-lg px-3.5 text-xs font-semibold cursor-pointer"
                                      >
                                        <Download
                                          className="h-3.5 w-3.5"
                                          aria-hidden="true"
                                        />
                                        CSV тайлан татах
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void handleDownloadJson(linkedTask)
                                        }
                                        className="ink-btn-secondary min-h-[36px] gap-1.5 rounded-lg px-3.5 text-xs font-semibold cursor-pointer"
                                      >
                                        <FileJson
                                          className="h-3.5 w-3.5 text-accent-text"
                                          aria-hidden="true"
                                        />
                                        JSON тайлан татах
                                      </button>
                                    </div>
                                  </div>

                                  {summariesByTaskId[linkedTask.id] && (
                                    <div className="rounded-xl border border-accent-border bg-accent-soft p-4 space-y-3 text-xs">
                                      <div className="flex items-center gap-1.5 font-bold text-accent-text">
                                        <Sparkles
                                          className="h-4 w-4 shrink-0"
                                          aria-hidden="true"
                                        />
                                        <span>
                                          {summariesByTaskId[linkedTask.id].headline}
                                        </span>
                                      </div>
                                      {summariesByTaskId[linkedTask.id].keyFindings
                                        .length > 0 && (
                                        <div className="space-y-1">
                                          <p className="font-semibold text-text">
                                            Гол үр дүн:
                                          </p>
                                          <ul className="list-disc pl-4 space-y-0.5 text-text-muted">
                                            {summariesByTaskId[
                                              linkedTask.id
                                            ].keyFindings.map((f, i) => (
                                              <li key={i}>{f}</li>
                                            ))}
                                          </ul>
                                        </div>
                                      )}
                                      {summariesByTaskId[linkedTask.id]
                                        .openTextThemes.length > 0 && (
                                        <div className="space-y-1">
                                          <p className="font-semibold text-text">
                                            Нээлттэй хариултын чиг хандлага:
                                          </p>
                                          <ul className="list-disc pl-4 space-y-0.5 text-text-muted">
                                            {summariesByTaskId[
                                              linkedTask.id
                                            ].openTextThemes.map((f, i) => (
                                              <li key={i}>{f}</li>
                                            ))}
                                          </ul>
                                        </div>
                                      )}
                                      {summariesByTaskId[linkedTask.id]
                                        .recommendations.length > 0 && (
                                        <div className="space-y-1">
                                          <p className="font-semibold text-text">
                                            Санал зөвлөмж:
                                          </p>
                                          <ul className="list-disc pl-4 space-y-0.5 text-text-muted">
                                            {summariesByTaskId[
                                              linkedTask.id
                                            ].recommendations.map((f, i) => (
                                              <li key={i}>{f}</li>
                                            ))}
                                          </ul>
                                        </div>
                                      )}
                                    </div>
                                  )}

                                  <div className="space-y-3">
                                    {report.questions.map((rq, idx) => (
                                      <div
                                        key={rq.questionId}
                                        className="rounded-xl border border-border bg-surface-2 p-3.5 space-y-2"
                                      >
                                        <p className="text-xs font-bold text-text">
                                          {idx + 1}. {rq.prompt}
                                        </p>
                                        {rq.type === "single" ? (
                                          <div className="space-y-1.5">
                                            {(rq.optionCounts ?? []).map(
                                              (oc) => (
                                                <div
                                                  key={oc.option}
                                                  className="space-y-1 text-[11px]"
                                                >
                                                  <div className="flex justify-between gap-2 text-text-muted">
                                                    <span>{oc.option}</span>
                                                    <span className="font-mono font-bold tabular-nums text-text">
                                                      {oc.count} ({oc.percent}%)
                                                    </span>
                                                  </div>
                                                  <div className="h-2 w-full rounded-full bg-surface overflow-hidden">
                                                    <div
                                                      className="h-full bg-accent transition-all"
                                                      style={{
                                                        width: `${oc.percent}%`,
                                                      }}
                                                    />
                                                  </div>
                                                </div>
                                              )
                                            )}
                                          </div>
                                        ) : (
                                          <ul className="space-y-1 text-[11px] text-text-muted list-disc pl-4">
                                            {(rq.redactedTextAnswers ?? []).map(
                                              (ans, ai) => (
                                                <li key={ai}>{ans}</li>
                                              )
                                            )}
                                          </ul>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                </>
                              )}
                            </div>
                          )}
                      </>
                    )}

                    {/* Paid Banner Refund Panel (banners have no linkedTask) */}
                    {!linkedTask && ord.packageType === "banner" && (
                      <>
                        {ord.status === "refunded" ||
                        ord.refundStatus === "requested" ||
                        ord.refundStatus === "pending_bank" ||
                        ord.refundStatus === "processing" ||
                        ord.refundStatus === "completed" ? (
                          <div className="rounded-xl border border-good/30 bg-good/10 px-4 py-3 text-xs text-good font-semibold">
                            {ord.refundNote ||
                              (ord.refundStatus === "requested"
                                ? "Банкны буцаалтын хүсэлт илгээгдсэн байна."
                                : "Буцаалт хийгдсэн байна.")}
                          </div>
                        ) : (ord.status === "live" ||
                            ord.status === "paid_pending_review" ||
                            (ord.status === "new" &&
                              ord.paymentMethod === "points_instant")) &&
                          !ord.refundedMnt ? (
                          <div className="rounded-xl border border-border bg-surface-2 p-4 space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="text-xs font-bold text-text">
                                Спонсор баннер цуцлах &amp; буцаалт
                              </p>
                              <span className="font-mono text-xs tabular-nums text-accent-text font-bold">
                                {ord.status === "live"
                                  ? "Үлдсэн хугацаагаар тооцно"
                                  : `100% (~${formatMnt(ord.estimatedPriceMnt)})`}
                              </span>
                            </div>

                            <p className="text-[11px] text-text-muted leading-relaxed">
                              {ord.status === "live"
                                ? "Идэвхтэй байршиж буй баннерыг цуцалбал үлдсэн хугацаанд ногдох дүнг автоматаар тооцож буцаана."
                                : "Баннер хараахан байршаагүй байгаа тул төлсөн дүнг 100% буцаан авах боломжтой."}
                            </p>

                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  setRefundModes((prev) => ({
                                    ...prev,
                                    [ord.id]: "points",
                                  }))
                                }
                                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                                  activeRefundMode === "points"
                                    ? "border-border-strong bg-surface-2 text-text"
                                    : "border-border bg-surface text-text-muted"
                                }`}
                              >
                                Оноогоор шууд буцаах
                              </button>
                              {ord.paymentMethod !== "points_instant" && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setRefundModes((prev) => ({
                                      ...prev,
                                      [ord.id]: "bank",
                                    }))
                                  }
                                  className={`rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                                    activeRefundMode === "bank"
                                      ? "border-border-strong bg-surface-2 text-text"
                                      : "border-border bg-surface text-text-muted"
                                  }`}
                                >
                                  Банкны дансаар буцаах
                                </button>
                              )}
                            </div>

                            {activeRefundMode === "bank" && (
                              <div className="space-y-2">
                                <input
                                  type="text"
                                  value={activeBankDetail}
                                  disabled={Boolean(ord.originalPayerBank)}
                                  onChange={(e) =>
                                    setRefundBanks((prev) => ({
                                      ...prev,
                                      [ord.id]: e.target.value,
                                    }))
                                  }
                                  placeholder="Анх төлсөн IBAN дансны дугаар, эзэмшигчийн нэр (MN...)"
                                  className="ink-input text-xs disabled:opacity-75"
                                />
                                {ord.originalPayerBank && (
                                  <p className="text-[10px] text-good">
                                    Анх төлбөр хийсэн эх дансаар түгжигдсэн байна.
                                  </p>
                                )}
                              </div>
                            )}

                            <div className="flex justify-end">
                              <button
                                type="button"
                                disabled={refundLoadingOrderId === ord.id}
                                onClick={async () => {
                                  setRefundLoadingOrderId(ord.id);
                                  const res = await refundUnfilledCampaign({
                                    orderId: ord.id,
                                    refundMode: activeRefundMode,
                                    bankDetails:
                                      activeBankDetail.trim() || undefined,
                                  });
                                  setRefundLoadingOrderId(null);
                                  setNotice({
                                    ok: res.ok,
                                    text: res.message,
                                  });
                                }}
                                className="ink-btn-primary min-h-[38px] rounded-lg px-4 text-xs font-semibold cursor-pointer disabled:opacity-50"
                              >
                                {refundLoadingOrderId === ord.id
                                  ? "Боловсруулж байна..."
                                  : "Баннер цуцалж буцаах"}
                              </button>
                            </div>
                          </div>
                        ) : null}
                      </>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
