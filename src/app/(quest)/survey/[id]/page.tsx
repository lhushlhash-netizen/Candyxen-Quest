"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  Lock,
  ShieldCheck,
} from "lucide-react";
import { useAppStore } from "@/components/AppStoreProvider";
import { launchRewardBurst } from "@/components/studio3d/TactileAction";
import { formatPoints } from "@/lib/config";
import { matchesTargetAge, matchesTargetOccupation } from "@/lib/demographics";
import { getDeviceFingerprint } from "@/lib/deviceFingerprint";
import { isTaskClosedOrExpired } from "@/lib/taskStatus";
import { sanitizeImageDataUrl } from "@/lib/url";

interface SurveyAiAuditSummary {
  overallQualityScore: number;
  relevanceScore: number;
  consistencyScore: number;
  authenticityScore: number;
  safetyScore: number;
  riskLevel: "low" | "medium" | "high";
  flags: string[];
  feedbackMn: string;
}

const READING_LOCK_SECONDS = 4;
const SURVEY_NOTICE_SEEN_KEY = "candyxen_survey_notice_seen_v1";

function shuffleOptions(list: string[]): string[] {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function getElapsedSecondsSince(startedMs: number): number {
  const now = Date.now();
  return Math.max(1, Math.round((now - (startedMs || now)) / 1000));
}

function isTrapQuestion(q: { id?: string; trapExpectedValue?: string }): boolean {
  return (
    Boolean(q.trapExpectedValue) ||
    String(q.id ?? "").toLowerCase().startsWith("trap_")
  );
}

export default function SurveyPage() {
  const params = useParams<{ id: string }>();
  const { user, tasks, submissions, isAuthenticated, isHydrated, completeSurvey } =
    useAppStore();
  const task = tasks.find((t) => t.id === params.id);
  const questions = task?.questions ?? [];

  const [stepIndex, setStepIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [shuffledMap, setShuffledMap] = useState<Record<string, string[]>>({});
  const [lockSeconds, setLockSeconds] = useState(READING_LOCK_SECONDS);
  const [honeypot, setHoneypot] = useState("");
  const [tabSwitchCount, setTabSwitchCount] = useState(0);
  const [pasteAttempts, setPasteAttempts] = useState(0);

  const startedAtRef = useRef<number>(0);
  const questionStartedAtRef = useRef<number>(0);
  const questionTimingsRef = useRef<number[]>([]);
  const optionIndicesRef = useRef<Record<string, number>>({});

  const [submitting, setSubmitting] = useState(false);
  const [showInitialNotice, setShowInitialNotice] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sessionBlockState, setSessionBlockState] = useState<{
    taskId: string;
    code?: string;
    message: string;
    retryable?: boolean;
  } | null>(null);
  const [sessionRetryNonce, setSessionRetryNonce] = useState(0);
  const sessionBlockError =
    sessionBlockState && task?.id && sessionBlockState.taskId === task.id
      ? sessionBlockState
      : null;

  const alreadySubmitted = Boolean(
    isAuthenticated &&
      task?.id &&
      submissions.some((s) => s.taskId === task.id && s.userId === user.id)
  );
  const demographicBlocked = Boolean(
    task &&
      (!matchesTargetAge(user.ageGroup, task.targetAgeGroup) ||
        !matchesTargetOccupation(user.occupation, task.targetOccupation))
  );
  const taskClosedOrExpired = Boolean(task && isTaskClosedOrExpired(task));
  const trustBlocked = user.trustScore < 60;
  const [warningStrikes, setWarningStrikes] = useState(0);
  const [activeWarning, setActiveWarning] = useState<{
    stepIdx: number;
    reason: string;
  } | null>(null);
  const [result, setResult] = useState<{
    ok: boolean;
    message: string;
    pointsEarned: number;
    qualityScore?: number;
    aiAudit?: SurveyAiAuditSummary;
  } | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => {
      try {
        const seen = window.localStorage.getItem(SURVEY_NOTICE_SEEN_KEY) === "1";
        setShowInitialNotice(!seen);
      } catch {
        setShowInitialNotice(true);
      }
    }, 0);
    return () => window.clearTimeout(t);
  }, []);

  const acknowledgeNotice = () => {
    setShowInitialNotice(false);
    try {
      window.localStorage.setItem(SURVEY_NOTICE_SEEN_KEY, "1");
    } catch {
      // Ignore storage failures in restricted contexts
    }
  };

  useEffect(() => {
    const now = Date.now();
    startedAtRef.current = now;
    questionStartedAtRef.current = now;

    if (questions.length > 0) {
      const nextMap: Record<string, string[]> = {};
      for (const q of questions) {
        if (q.options && q.options.length > 0) {
          nextMap[q.id] = shuffleOptions(q.options);
        }
      }
      const t = window.setTimeout(() => {
        setShuffledMap(nextMap);
      }, 0);
      return () => window.clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task?.id]);

  useEffect(() => {
    if (!isHydrated || !isAuthenticated || !task?.id) return;
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        task.id
      )
    ) {
      return;
    }
    if (task.creatorUserId && task.creatorUserId === user.id) return;
    if (
      alreadySubmitted ||
      demographicBlocked ||
      taskClosedOrExpired ||
      trustBlocked
    ) {
      return;
    }

    let active = true;
    void fetch("/api/survey/session", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ taskId: task.id }),
    })
      .then(async (resp) => {
        if (!active) return;
        if (!resp.ok) {
          const data = (await resp.json().catch(() => ({}))) as {
            code?: string;
            error?: string;
          };
          const retryable = resp.status >= 500 || resp.status === 429;
          setSessionBlockState({
            taskId: task.id,
            code: data.code,
            message:
              data.error ??
              (resp.status === 401
                ? "Нэвтрэлт шалгаж чадсангүй. Дахин нэвтэрнэ үү."
                : "Судалгааны сесс эхлүүлж чадсангүй. Дахин оролдоно уу."),
            retryable,
          });
        } else {
          setSessionBlockState((prev) =>
            prev?.taskId === task.id ? null : prev
          );
        }
      })
      .catch(() => {
        if (!active) return;
        setSessionBlockState({
          taskId: task.id,
          message: "Сүлжээний алдаа гарлаа. Судалгааны сесс эхлүүлэхийн тулд дахин оролдоно уу.",
          retryable: true,
        });
      });

    return () => {
      active = false;
    };
  }, [
    task?.id,
    task?.creatorUserId,
    isAuthenticated,
    isHydrated,
    user.id,
    alreadySubmitted,
    demographicBlocked,
    taskClosedOrExpired,
    trustBlocked,
    sessionRetryNonce,
  ]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) {
        setTabSwitchCount((c) => c + 1);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  useEffect(() => {
    questionStartedAtRef.current = Date.now();
    const resetTimer = window.setTimeout(() => {
      setLockSeconds(READING_LOCK_SECONDS);
      setErrorMsg(null);
      setActiveWarning(null);
    }, 0);
    const timer = window.setInterval(() => {
      setLockSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => {
      window.clearTimeout(resetTimer);
      window.clearInterval(timer);
    };
  }, [stepIndex]);

  if (!isHydrated) {
    return (
      <div className="ink-card mx-auto max-w-lg p-6 text-center space-y-3">
        <p className="text-sm font-semibold text-text-muted">
          Судалгааг ачаалж байна…
        </p>
      </div>
    );
  }

  if (!task || questions.length === 0) {
    return (
      <div className="ink-card mx-auto max-w-lg p-6 text-center space-y-4">
        <p className="text-sm font-semibold text-text-muted">
          Судалгаа олдсонгүй.
        </p>
        <Link
          href="/"
          className="ink-btn-primary min-h-[42px] rounded-lg px-5 py-2 text-xs font-semibold gap-1.5"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Буцах
        </Link>
      </div>
    );
  }

  if (isHydrated && !isAuthenticated && !result) {
    return (
      <div className="ink-card mx-auto max-w-lg p-6 text-center space-y-4">
        <Lock className="mx-auto h-10 w-10 text-accent-text" aria-hidden="true" />
        <h1 className="font-display text-lg font-extrabold text-text">
          Судалгаанд оролцохын тулд нэвтэрнэ үү
        </h1>
        <p className="text-sm text-text-muted leading-relaxed">
          Хариулт болон оноог таны хэтэвчинд найдвартай бүртгэхийн тулд эхлээд
          бүртгэлдээ нэвтэрч орно уу.
        </p>
        <div className="flex justify-center gap-2">
          <Link
            href="/auth"
            className="ink-btn-primary min-h-[44px] rounded-lg px-5 py-2 text-xs font-bold"
          >
            Нэвтрэх / Бүртгүүлэх
          </Link>
          <Link
            href="/"
            className="ink-btn-secondary min-h-[44px] rounded-lg px-4 py-2 text-xs font-semibold"
          >
            Буцах
          </Link>
        </div>
      </div>
    );
  }

  if (
    isAuthenticated &&
    task.creatorUserId &&
    task.creatorUserId === user.id &&
    !result
  ) {
    return (
      <div className="ink-card mx-auto max-w-lg border-gold/40 p-6 text-center space-y-4">
        <Lock className="mx-auto h-10 w-10 text-gold" aria-hidden="true" />
        <h1 className="font-display text-lg font-extrabold text-text">
          Өөрийн захиалсан судалгаа
        </h1>
        <p className="text-sm text-text-muted leading-relaxed">
          Өөрийн захиалсан судалгаа эсвэл даалгаврыг өөрөө бөглөх боломжгүй.
          Захиалагчийн самбараас явцаа хянана уу.
        </p>
        <div className="flex justify-center gap-2">
          <Link
            href="/advertise/manage"
            className="ink-btn-primary min-h-[42px] rounded-lg px-4 py-2 text-xs font-bold"
          >
            Захиалагчийн самбар
          </Link>
          <Link
            href="/"
            className="ink-btn-secondary min-h-[42px] rounded-lg px-4 py-2 text-xs font-semibold"
          >
            Буцах
          </Link>
        </div>
      </div>
    );
  }

  if (alreadySubmitted && !result) {
    return (
      <div className="ink-card mx-auto max-w-lg border-good/40 p-6 text-center space-y-4">
        <CheckCircle2 className="mx-auto h-10 w-10 text-good" aria-hidden="true" />
        <h1 className="font-display text-lg font-extrabold text-text">
          Та энэ судалгааг аль хэдийн бөглөсөн байна
        </h1>
        <p className="text-sm text-text-muted leading-relaxed">
          Нэг судалгаанд гишүүн бүр нэг удаа оролцох боломжтой. Бусад нээлттэй
          судалгаанд оролцож оноо цуглуулна уу.
        </p>
        <Link
          href="/"
          className="ink-btn-primary min-h-[44px] gap-1.5 rounded-lg px-5 py-2 text-xs font-bold"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Нүүр рүү буцах
        </Link>
      </div>
    );
  }

  if (demographicBlocked && !result) {
    return (
      <div className="ink-card mx-auto max-w-lg border-gold/40 p-6 text-center space-y-4">
        <Lock className="mx-auto h-10 w-10 text-gold" aria-hidden="true" />
        <h1 className="font-display text-lg font-extrabold text-text">
          Зорилтот бүлгийн судалгаа
        </h1>
        <p className="text-sm text-text-muted leading-relaxed">
          Энэ судалгаа нь тодорхой нас эсвэл ажил/сургалтын ангиллын гишүүдэд
          зориулагдсан байна. Профайл хэсгээс мэдээллээ шалгана уу.
        </p>
        <div className="flex justify-center gap-2">
          <Link
            href="/profile"
            className="ink-btn-primary min-h-[42px] rounded-lg px-4 py-2 text-xs font-bold"
          >
            Профайл шалгах
          </Link>
          <Link
            href="/"
            className="ink-btn-secondary min-h-[42px] rounded-lg px-4 py-2 text-xs font-semibold"
          >
            Буцах
          </Link>
        </div>
      </div>
    );
  }

  if (taskClosedOrExpired && !result) {
    return (
      <div className="ink-card mx-auto max-w-lg border-border-strong p-6 text-center space-y-4">
        <Lock className="mx-auto h-10 w-10 text-text-muted" aria-hidden="true" />
        <h1 className="font-display text-lg font-extrabold text-text">
          Энэ судалгаа хаагдсан байна
        </h1>
        <p className="text-sm text-text-muted leading-relaxed">
          Судалгааны хугацаа дууссан эсвэл оролцогчийн тоо бүрэн бүрдсэн тул
          шинэ хариулт хүлээн авахгүй байна.
        </p>
        <Link
          href="/"
          className="ink-btn-primary min-h-[42px] gap-1.5 rounded-lg px-4 py-2 text-xs font-bold"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Нүүр рүү буцах
        </Link>
      </div>
    );
  }

  if (trustBlocked && !result) {
    return (
      <div className="ink-card mx-auto max-w-lg border-danger/40 p-6 text-center space-y-4">
        <Lock className="mx-auto h-10 w-10 text-danger" aria-hidden="true" />
        <h1 className="font-display text-lg font-extrabold text-text">
          Судалгааны эрх түр хязгаарлагдсан
        </h1>
        <p className="text-sm text-text-muted leading-relaxed">
          Чанарын хяналтын систем түр хязгаарлалт хийсэн тул судалгаа бөглөх
          боломжгүй байна. Энгийн даалгавруудыг үнэн зөв гүйцэтгэснээр эрхээ
          сэргээнэ үү.
        </p>
        <Link
          href="/"
          className="ink-btn-primary min-h-[42px] gap-1.5 rounded-lg px-4 py-2 text-xs font-bold"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Нүүр рүү буцах
        </Link>
      </div>
    );
  }

  if (sessionBlockError && !result) {
    const needsOnboarding =
      sessionBlockError.code === "ONBOARDING_REQUIRED" ||
      sessionBlockError.message.toLowerCase().includes("бүртгэлийн мэдээллээ");
    return (
      <div className="ink-card mx-auto max-w-lg border-danger/40 p-6 text-center space-y-4">
        <Lock className="mx-auto h-10 w-10 text-danger" aria-hidden="true" />
        <h1 className="font-display text-lg font-extrabold text-text">
          {needsOnboarding
            ? "Бүртгэлийн мэдээллээ гүйцээнэ үү"
            : sessionBlockError.retryable
              ? "Судалгааны сесс эхлүүлж чадсангүй"
              : "Судалгаанд оролцох боломжгүй"}
        </h1>
        <p className="text-sm text-text-muted leading-relaxed">
          {sessionBlockError.message}
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          {needsOnboarding && (
            <Link
              href="/auth?mode=onboarding"
              className="ink-btn-primary min-h-[42px] gap-1.5 rounded-lg px-4 py-2 text-xs font-bold"
            >
              Бүртгэл гүйцээх
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          )}
          {!needsOnboarding && sessionBlockError.retryable && (
            <button
              type="button"
              onClick={() => {
                setSessionBlockState(null);
                setSessionRetryNonce((n) => n + 1);
              }}
              className="ink-btn-primary min-h-[42px] gap-1.5 rounded-lg px-4 py-2 text-xs font-bold cursor-pointer"
            >
              Дахин оролдох
            </button>
          )}
          <Link
            href="/"
            className={`${needsOnboarding || sessionBlockError.retryable ? "ink-btn-secondary" : "ink-btn-primary"} min-h-[42px] gap-1.5 rounded-lg px-4 py-2 text-xs font-bold`}
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Нүүр рүү буцах
          </Link>
        </div>
      </div>
    );
  }

  if (result) {
    return (
      <div className="ink-card mx-auto max-w-lg p-6 sm:p-7 text-center space-y-4">
        {result.ok ? (
          <CheckCircle2
            className="mx-auto h-12 w-12 text-good"
            aria-hidden="true"
          />
        ) : (
          <AlertTriangle
            className="mx-auto h-12 w-12 text-danger"
            aria-hidden="true"
          />
        )}
        <h1 className="font-display text-lg sm:text-xl font-extrabold text-text">
          {result.ok ? "Баяр хүргэе!" : "Судалгаа хүчингүй боллоо"}
        </h1>
        <p className="text-sm text-text-muted leading-relaxed">
          {result.message}
        </p>
        {typeof result.qualityScore === "number" && (
          <p className="text-xs font-medium text-text-muted tabular-nums">
            Чанарын үнэлгээ:{" "}
            <strong className="font-mono text-text">
              {result.qualityScore}/100
            </strong>
          </p>
        )}
        {result.aiAudit && (
          <div className="rounded-xl border border-border bg-surface-2 p-3.5 text-left space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-text">
                <ShieldCheck className="h-3.5 w-3.5 text-accent-text" aria-hidden="true" />
                Серверийн чанарын шалгалт
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                  result.aiAudit.riskLevel === "low"
                    ? "bg-good/15 text-good"
                    : result.aiAudit.riskLevel === "medium"
                      ? "bg-gold/15 text-gold"
                      : "bg-danger/15 text-danger"
                }`}
              >
                {result.aiAudit.riskLevel === "low"
                  ? "Баталгаажсан"
                  : result.aiAudit.riskLevel === "medium"
                    ? "Дунд эрсдэл"
                    : "Өндөр эрсдэл"}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] tabular-nums">
              <div className="rounded-lg border border-border bg-surface/70 px-2.5 py-1.5">
                <p className="text-text-subtle">Уялдаа</p>
                <p className="font-mono font-bold text-text">
                  {result.aiAudit.relevanceScore}/100
                </p>
              </div>
              <div className="rounded-lg border border-border bg-surface/70 px-2.5 py-1.5">
                <p className="text-text-subtle">Нэгдмэл байдал</p>
                <p className="font-mono font-bold text-text">
                  {result.aiAudit.consistencyScore}/100
                </p>
              </div>
              <div className="rounded-lg border border-border bg-surface/70 px-2.5 py-1.5">
                <p className="text-text-subtle">Бодит байдал</p>
                <p className="font-mono font-bold text-text">
                  {result.aiAudit.authenticityScore}/100
                </p>
              </div>
              <div className="rounded-lg border border-border bg-surface/70 px-2.5 py-1.5">
                <p className="text-text-subtle">Аюулгүй байдал</p>
                <p className="font-mono font-bold text-text">
                  {result.aiAudit.safetyScore}/100
                </p>
              </div>
            </div>
          </div>
        )}
        {result.pointsEarned > 0 && (
          <div className="inline-block rounded-lg border border-accent-border bg-accent-soft px-4 py-1.5 font-mono text-sm font-extrabold tabular-nums text-accent-text">
            +{formatPoints(result.pointsEarned)} оноо
          </div>
        )}
        <div className="pt-2">
          <Link
            href="/"
            className="ink-btn-primary min-h-[44px] gap-1.5 rounded-lg px-5 py-2.5 text-xs font-bold"
          >
            Судалгаанууд руу буцах
          </Link>
        </div>
      </div>
    );
  }

  const currentQuestion = questions[stepIndex];
  const displayedOptions =
    shuffledMap[currentQuestion.id] ?? currentQuestion.options ?? [];
  const currentAnswer = answers[currentQuestion.id] ?? "";
  const isLast = stepIndex === questions.length - 1;
  const progressPct = Math.round(((stepIndex + 1) / questions.length) * 100);

  const runServerAudit = async (
    finalAnswers: Record<string, string>,
    strikesOverride?: number
  ) => {
    setSubmitting(true);
    try {
      const totalDurationSec = getElapsedSecondsSince(startedAtRef.current);
      const deviceHash = await getDeviceFingerprint();

      const nonTrapIndices = questions
        .filter((q) => q.type === "single" && !isTrapQuestion(q))
        .map((q) => optionIndicesRef.current[q.id])
        .filter((idx): idx is number => typeof idx === "number");

      const resp = await fetch("/api/verify-survey", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          taskId: task.id,
          taskTitle: task.title,
          questions: questions.map((q) => ({
            id: q.id,
            prompt: q.prompt,
            type: q.type,
            options: q.options,
            trapExpectedValue: q.trapExpectedValue,
            correctAnswer: q.correctAnswer,
            correctAnswers: q.correctAnswers,
          })),
          answers: finalAnswers,
          optionIndices: nonTrapIndices,
          questionTimingsSec: questionTimingsRef.current,
          totalDurationSec,
          tabSwitchCount,
          pasteAttempts,
          warningStrikes: strikesOverride ?? warningStrikes,
          honeypot,
          deviceHash,
        }),
      });

      const audit = (await resp.json().catch(() => ({}))) as {
        passed?: boolean;
        qualityScore?: number;
        fraudFlags?: string[];
        trustPenalty?: number;
        reason?: string;
        error?: string;
        serverCredited?: boolean;
        pointsEarned?: number;
        aiAudit?: SurveyAiAuditSummary;
      };

      // Preserve user answers and allow retry on transient HTTP 401/429/5xx or recoverable 400 errors
      const isRecoverable400 =
        resp.status === 400 &&
        Array.isArray(audit.fraudFlags) &&
        (audit.fraudFlags.includes("Сесс олдсонгүй") ||
          audit.fraudFlags.includes("Буруу эсвэл дутуу хариулт"));
      if (
        resp.status === 401 ||
        resp.status === 429 ||
        resp.status >= 500 ||
        isRecoverable400
      ) {
        if (
          resp.status === 400 &&
          audit.fraudFlags?.includes("Сесс олдсонгүй")
        ) {
          setSessionRetryNonce((n) => n + 1);
        }
        setErrorMsg(
          audit.reason ||
            audit.error ||
            (resp.status === 429
              ? "Хэт олон хүсэлт илгээлээ. Түр хүлээгээд дахин илгээнэ үү."
              : resp.status === 401
                ? "Нэвтрэх хугацаа дууссан байна. Дахин нэвтрээд илгээнэ үү."
                : "Серверийн шалгалт түр завгүй байна. Хариултууд хадгалагдсан тул дахин илгээнэ үү.")
        );
        return;
      }

      const res = await completeSurvey(task.id, {
        passed: Boolean(audit.passed),
        durationSec: totalDurationSec,
        qualityScore: Number(audit.qualityScore ?? 0),
        fraudFlags: audit.fraudFlags ?? [],
        trustPenalty: audit.trustPenalty ?? 0,
        reason: audit.reason ?? audit.error ?? "Судалгааны шалгалт дууслаа.",
        deviceHash,
        answers: finalAnswers,
        serverCredited: audit.serverCredited,
        pointsEarned: audit.pointsEarned,
      });

      setResult({
        ...res,
        qualityScore: audit.qualityScore,
        aiAudit: audit.aiAudit,
      });
      if (res.ok && res.pointsEarned > 0) {
        launchRewardBurst(null, `+${formatPoints(res.pointsEarned)} ОНОО`);
      }
    } catch {
      setErrorMsg("Серверийн шалгалт хийхэд алдаа гарлаа. Дахин оролдоно уу.");
    } finally {
      setSubmitting(false);
    }
  };

  const advanceOrSubmit = async (nextStrikes: number) => {
    if (stepIndex === 0 && showInitialNotice) {
      acknowledgeNotice();
    }
    if (nextStrikes >= 3) {
      await runServerAudit(answers, nextStrikes);
      return;
    }
    if (!isLast) {
      setStepIndex((prev) => prev + 1);
      return;
    }
    await runServerAudit(answers, nextStrikes);
  };

  const handleNext = async () => {
    setErrorMsg(null);
    if (!currentAnswer.trim()) {
      setErrorMsg("Хариултаа сонгох буюу бичнэ үү.");
      return;
    }

    const qSec = getElapsedSecondsSince(questionStartedAtRef.current);
    questionTimingsRef.current[stepIndex] = qSec;

    if (
      currentQuestion.trapExpectedValue &&
      currentAnswer !== currentQuestion.trapExpectedValue
    ) {
      setActiveWarning({
        stepIdx: stepIndex,
        reason:
          "Анхаарал шалгах хяналтын асуултад өөр хариулт сонгосон байна. Асуултыг дахин уншаад зөв хариултыг сонгоно уу.",
      });
      return;
    }

    if (currentQuestion.type === "single" && !isTrapQuestion(currentQuestion)) {
      const answeredNonTrapIndices = questions
        .slice(0, stepIndex + 1)
        .filter((q) => q.type === "single" && !isTrapQuestion(q))
        .map((q) => optionIndicesRef.current[q.id])
        .filter((idx): idx is number => typeof idx === "number");

      const recentTimings = questionTimingsRef.current.slice(
        Math.max(0, stepIndex - 3),
        stepIndex + 1
      );
      const avgRecentSec =
        recentTimings.length > 0
          ? recentTimings.reduce((a, b) => a + b, 0) / recentTimings.length
          : qSec;

      if (
        answeredNonTrapIndices.length >= 4 &&
        new Set(answeredNonTrapIndices.slice(-4)).size === 1 &&
        avgRecentSec <= READING_LOCK_SECONDS + 1
      ) {
        setActiveWarning({
          stepIdx: stepIndex,
          reason:
            "Дараалсан хэд хэдэн асуултад маш хурдан ижил байрлал сонгогдлоо. Хэрэв та санамсаргүй дарсан бол хариултаа нягтална уу.",
        });
        return;
      }
    }

    if (currentQuestion.type === "text") {
      setSubmitting(true);
      try {
        const resp = await fetch("/api/verify-text", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            question: currentQuestion.prompt,
            answer: currentAnswer,
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          valid?: boolean;
          reason?: string;
          error?: string;
        };
        if (resp.status === 401 || resp.status === 429 || resp.status >= 500) {
          setErrorMsg(
            data.reason ||
              data.error ||
              "Бичвэрийн шалгалт түр завгүй байна. Түр хүлээгээд дахин дарна уу."
          );
          setSubmitting(false);
          return;
        }
        if (!resp.ok || !data.valid) {
          setActiveWarning({
            stepIdx: stepIndex,
            reason:
              data.reason ||
              data.error ||
              "Таны бичсэн хариулт энэ асуултын утгатай уялдахгүй эсвэл хэт товч байна.",
          });
          setSubmitting(false);
          return;
        }
      } catch {
        setErrorMsg("Шалгалт хийхэд алдаа гарлаа. Дахин оролдоно уу.");
        setSubmitting(false);
        return;
      }
      setSubmitting(false);
    }

    await advanceOrSubmit(warningStrikes);
  };

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href="/"
          className="inline-flex min-h-[36px] items-center gap-1.5 text-xs font-semibold text-text-muted hover:text-text"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Бүх судалгаа руу буцах
        </Link>
        {!showInitialNotice && (
          <button
            type="button"
            onClick={() => setShowInitialNotice(true)}
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1 text-[11px] font-semibold text-text-muted hover:border-gold/50 hover:text-gold transition-colors cursor-pointer"
          >
            <AlertTriangle className="h-3 w-3 text-gold" aria-hidden="true" />
            <span>Анхаарах зүйл</span>
          </button>
        )}
      </div>

      <div className="ink-card p-5 sm:p-6 space-y-5 relative">
        <div
          aria-hidden="true"
          className="absolute -left-[9999px] top-0 h-0 w-0 overflow-hidden opacity-0"
        >
          <label htmlFor="website_trap">Website</label>
          <input
            id="website_trap"
            name="website"
            type="text"
            tabIndex={-1}
            autoComplete="off"
            value={honeypot}
            onChange={(e) => setHoneypot(e.target.value)}
          />
        </div>

        <div>
          <div className="flex items-center justify-between text-xs font-semibold text-text-muted mb-2 tabular-nums">
            <span>
              Асуулт {stepIndex + 1} / {questions.length} ({progressPct}%)
            </span>
            <span className="rounded-md border border-accent-border bg-accent-soft px-2.5 py-0.5 font-mono font-extrabold text-accent-text">
              +{formatPoints(task.rewardPoints)} оноо
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-surface-2">
            <div
              className="h-full rounded-full bg-accent transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        {stepIndex === 0 && showInitialNotice && (
          <div
            role="note"
            className="flex items-start justify-between gap-3 rounded-xl border border-gold/50 border-l-4 border-l-gold bg-gold/10 px-4 py-3 shadow-[0_0_20px_rgba(245,158,11,0.08)]"
          >
            <div className="flex items-start gap-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-gold/45 bg-gold/20 text-gold mt-0.5">
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
              <div className="space-y-1 text-xs leading-relaxed">
                <p className="font-extrabold uppercase tracking-[0.06em] text-gold">
                  Анхаарах зүйл
                </p>
                {task.instructions && (
                  <p className="font-semibold text-text">{task.instructions}</p>
                )}
                <p className="inline-flex items-start gap-1.5 text-[11px] text-text-muted">
                  <ShieldCheck
                    className="h-3.5 w-3.5 text-gold shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <span>
                    Автомат AI + 7 давхар аюулгүй байдал, чанарын хяналт
                    идэвхтэй: Хугацаа, хариултын уялдаа болон бодит байдал, урхи
                    асуулт, төхөөрөмжийг сервер дээр давхар шалгана.
                  </span>
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={acknowledgeNotice}
              className="shrink-0 rounded-lg border border-gold/40 bg-surface px-2.5 py-1 text-[11px] font-bold text-gold hover:bg-gold/15 transition-colors cursor-pointer"
            >
              Ойлголоо
            </button>
          </div>
        )}

        <h1 className="text-base sm:text-lg font-bold text-text leading-relaxed">
          {currentQuestion.prompt}
        </h1>

        {sanitizeImageDataUrl(currentQuestion.imageUrl) && (
          <div className="overflow-hidden rounded-xl border border-border bg-surface-2 p-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={sanitizeImageDataUrl(currentQuestion.imageUrl)}
              alt={`Асуулт ${stepIndex + 1}-ийн хавсралт зураг`}
              className="mx-auto max-h-64 w-auto rounded-lg object-contain"
            />
          </div>
        )}

        {currentQuestion.type === "single" && displayedOptions.length > 0 ? (
          <div
            className="space-y-2.5"
            role="radiogroup"
            aria-label={currentQuestion.prompt}
          >
            {displayedOptions.map((opt, idx) => {
              const selected = currentAnswer === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => {
                    optionIndicesRef.current[currentQuestion.id] = idx;
                    setActiveWarning(null);
                    setErrorMsg(null);
                    setAnswers((prev) => ({
                      ...prev,
                      [currentQuestion.id]: opt,
                    }));
                  }}
                  className={`flex min-h-[48px] w-full items-center gap-3 rounded-xl border px-4 py-3 text-left text-sm font-medium transition-colors cursor-pointer ${
                    selected
                      ? "border-border-strong bg-surface-2 text-text font-semibold"
                      : "border-border bg-surface-2 text-text hover:border-border-strong"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                      selected
                        ? "border-accent bg-accent"
                        : "border-border-strong bg-surface"
                    }`}
                  >
                    {selected && (
                      <span className="h-1.5 w-1.5 rounded-full bg-accent-fg" />
                    )}
                  </span>
                  <span>{opt}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="space-y-2">
            <label htmlFor="survey_open_answer" className="visually-hidden">
              {currentQuestion.prompt}
            </label>
            <textarea
              id="survey_open_answer"
              rows={4}
              value={currentAnswer}
              onPaste={(e) => {
                e.preventDefault();
                setPasteAttempts((c) => c + 1);
                setErrorMsg("Хуулж буулгах боломжгүй — өөрийн үгээр бичнэ үү.");
              }}
              onChange={(e) => {
                setActiveWarning(null);
                setErrorMsg(null);
                setAnswers((prev) => ({
                  ...prev,
                  [currentQuestion.id]: e.target.value,
                }));
              }}
              placeholder="Өөрийн үзэл бодлоо дор хаяж 4 үгтэй бүтэн өгүүлбэрээр бичнэ үү…"
              className="w-full rounded-xl border border-border bg-surface-2 px-3.5 py-3 text-sm text-text"
            />
            <p className="text-[11px] font-medium tabular-nums text-text-muted">
              Бичвэрийн урт: {currentAnswer.trim().length} тэмдэгт (хамгийн
              багадаа 20)
            </p>
          </div>
        )}

        {activeWarning && activeWarning.stepIdx === stepIndex && (
          <div
            role="alert"
            className="rounded-xl border border-gold/55 bg-gold/12 p-4 space-y-2.5 text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-extrabold text-gold">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                AI · Чанарын анхааруулга ({Math.min(2, warningStrikes + 1)}/2)
              </span>
              <span className="font-mono text-[10px] text-text-muted">
                {warningStrikes >= 2
                  ? "Сүүлийн боломж!"
                  : `Үлдсэн анхааруулга: ${Math.max(0, 2 - warningStrikes)}`}
              </span>
            </div>
            <p className="text-text leading-relaxed font-medium">
              {activeWarning.reason}
            </p>
            <p className="text-[11px] text-text-muted">
              Хариултаа засахгүйгээр 2 удаа анхааруулга үл хэрэгсэж
              үргэлжлүүлбэл энэ судалгааны оноо хүчингүй болно.
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => setActiveWarning(null)}
                className="ink-btn-primary min-h-[36px] rounded-lg px-3.5 py-1.5 text-xs font-semibold cursor-pointer"
              >
                Хариултаа засах
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={async () => {
                  const nextStrikes = warningStrikes + 1;
                  setWarningStrikes(nextStrikes);
                  setActiveWarning(null);
                  await advanceOrSubmit(nextStrikes);
                }}
                className="ink-btn-secondary min-h-[36px] rounded-lg px-3.5 py-1.5 text-xs font-semibold text-gold border-gold/40 cursor-pointer"
              >
                {warningStrikes >= 2
                  ? "Үл хэрэгсэн дуусгах (Оноо хүчингүй)"
                  : "Алгасаад үргэлжлүүлэх"}
              </button>
            </div>
          </div>
        )}

        {errorMsg && (
          <p
            role="alert"
            className="rounded-xl border border-danger/35 bg-danger/10 px-3.5 py-2.5 text-xs font-medium text-danger"
          >
            {errorMsg}
          </p>
        )}

        <div className="flex justify-end pt-1">
          <button
            type="button"
            disabled={lockSeconds > 0 || submitting}
            onClick={handleNext}
            className="ink-btn-primary min-h-[44px] gap-2 rounded-lg px-5 py-2.5 text-sm font-bold disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            {lockSeconds > 0 ? (
              <>
                <Clock className="h-4 w-4 tabular-nums" aria-hidden="true" />
                <span className="tabular-nums">
                  Уншиж байна ({lockSeconds}с)
                </span>
              </>
            ) : submitting ? (
              <span>Шалгаж байна…</span>
            ) : isLast ? (
              <span>Дуусгаж оноо авах</span>
            ) : (
              <>
                <span>Дараах асуулт</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
