"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Clock,
  ExternalLink,
  Info,
  LifeBuoy,
  Lock,
  Search,
  ShieldAlert,
  Users,
  Zap,
} from "lucide-react";
import { useAppStore } from "@/components/AppStoreProvider";
import { TaskProofModal } from "@/components/TaskProofModal";
import {
  SculpturalCard,
  DepthLayer,
} from "@/components/studio3d/SculpturalCard";
import { formatPoints } from "@/lib/config";
import {
  formatTargetAgeLabel,
  formatTargetOccupationLabel,
  matchesTargetAge,
  matchesTargetOccupation,
} from "@/lib/demographics";
import { isTaskClosedOrExpired } from "@/lib/taskStatus";
import type { TaskItem } from "@/lib/types";

type OfferwallTab = "surveys" | "social" | "timewall" | "cpx";

export default function OfferwallsPage() {
  const { user, tasks, submissions, isAuthenticated } = useAppStore();
  const [tab, setTab] = useState<OfferwallTab>("surveys");
  const [searchQuery, setSearchQuery] = useState("");
  const [activeSocialTask, setActiveSocialTask] = useState<TaskItem | null>(
    null
  );
  const [socialNotice, setSocialNotice] = useState<string | null>(null);

  const timewallOid = process.env.NEXT_PUBLIC_TIMEWALL_OID;
  const cpxAppId = process.env.NEXT_PUBLIC_CPX_APP_ID;

  const internalSurveys = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tasks.filter((t) => {
      if (isTaskClosedOrExpired(t)) return false;
      if (t.category !== "survey" && t.category !== "quiz") return false;
      if (q) {
        const hay = `${t.title} ${t.description}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [searchQuery, tasks]);

  const socialTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tasks.filter((t) => {
      if (isTaskClosedOrExpired(t)) return false;
      if (t.category !== "social") return false;
      if (q) {
        const hay = `${t.title} ${t.description}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [searchQuery, tasks]);

  const submissionByTaskId = useMemo(() => {
    const map = new Map<string, string>();
    for (const sub of submissions) {
      if (sub.userId === user.id && !map.has(sub.taskId)) {
        map.set(sub.taskId, sub.status);
      }
    }
    return map;
  }, [submissions, user.id]);

  const isMinor = isAuthenticated && user.ageGroup === "13-17";

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-text">
          Даалгавар ба Судалгаа
        </h1>
        <p className="text-xs sm:text-sm text-text-muted">
          Дотоод судалгаа болон баталгаажсан түншийн даалгавраас оноо цуглуулна уу.
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            aria-pressed={tab === "surveys"}
            onClick={() => setTab("surveys")}
            className={`min-h-[40px] rounded-lg px-4 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              tab === "surveys"
                ? "bg-accent text-accent-fg shadow-[0_2px_12px_var(--accent-glow)]"
                : "border border-border bg-surface text-text-muted hover:text-text hover:border-border-strong"
            }`}
          >
            Дотоод судалгаа ({internalSurveys.length})
          </button>
          <button
            type="button"
            aria-pressed={tab === "social"}
            onClick={() => setTab("social")}
            className={`min-h-[40px] rounded-lg px-4 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              tab === "social"
                ? "bg-accent text-accent-fg shadow-[0_2px_12px_var(--accent-glow)]"
                : "border border-border bg-surface text-text-muted hover:text-text hover:border-border-strong"
            }`}
          >
            Сошиал даалгавар ({socialTasks.length})
          </button>
          {!isMinor && (
            <>
              <button
                type="button"
                aria-pressed={tab === "timewall"}
                onClick={() => setTab("timewall")}
                className={`min-h-[40px] rounded-lg px-4 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  tab === "timewall"
                    ? "bg-accent text-accent-fg shadow-[0_2px_12px_var(--accent-glow)]"
                    : "border border-border bg-surface text-text-muted hover:text-text hover:border-border-strong"
                }`}
              >
                TimeWall · Микро даалгавар
              </button>
              <button
                type="button"
                aria-pressed={tab === "cpx"}
                onClick={() => setTab("cpx")}
                className={`min-h-[40px] rounded-lg px-4 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  tab === "cpx"
                    ? "bg-accent text-accent-fg shadow-[0_2px_12px_var(--accent-glow)]"
                    : "border border-border bg-surface text-text-muted hover:text-text hover:border-border-strong"
                }`}
              >
                CPX Research · Олон улсын судалгаа
              </button>
            </>
          )}
        </div>

        <Link
          href="/advertise"
          className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 min-h-[36px] text-xs font-semibold text-text-muted hover:border-accent-border hover:text-text transition-colors"
        >
          <span>Судалгаа захиалах</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>

      {tab === "surveys" && (
        <div className="space-y-4">
          <div className="flex items-center gap-2.5 rounded-xl border border-accent-border bg-surface px-4 min-h-[46px] focus-within:border-accent-text transition-colors">
            <Search
              className="h-4 w-4 text-text-subtle shrink-0 pointer-events-none"
              aria-hidden="true"
            />
            <label htmlFor="survey_search_input" className="visually-hidden">
              Дотоод судалгаа хайх
            </label>
            <input
              id="survey_search_input"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Дотоод судалгаа хайх…"
              className="w-full bg-transparent text-sm text-text placeholder:text-text-subtle focus:outline-none"
            />
          </div>

          {internalSurveys.length === 0 ? (
            <div className="ink-card p-8 text-center text-xs text-text-muted">
              Одоогоор нээлттэй дотоод судалгаа алга. TimeWall эсвэл CPX
              Research таб руу орж гадны даалгавар гүйцэтгэнэ үү.
            </div>
          ) : (
            <>
              <section className="hidden md:block ink-card overflow-hidden">
                <div className="grid grid-cols-12 items-center border-b border-border px-5 py-3 text-[11px] font-semibold text-text-subtle tabular-nums">
                  <div className="col-span-5">
                    Дотоод судалгаа ({internalSurveys.length})
                  </div>
                  <div className="col-span-2 text-right">Шагнал</div>
                  <div className="col-span-1 text-right">Хугацаа</div>
                  <div className="col-span-2 text-right">Үлдсэн квот</div>
                  <div className="col-span-2 text-right">Үйлдэл</div>
                </div>
                <div className="divide-y divide-border">
                  {internalSurveys.map((task) => {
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
                    const eligible =
                      !isAuthenticated ||
                      (matchesTargetAge(user.ageGroup, task.targetAgeGroup) &&
                        matchesTargetOccupation(
                          user.occupation,
                          task.targetOccupation
                        ));
                    const ageLabel = formatTargetAgeLabel(task.targetAgeGroup);
                    const occLabel = formatTargetOccupationLabel(
                      task.targetOccupation
                    );

                    return (
                      <div
                        key={task.id}
                        className="grid grid-cols-12 items-center gap-3 px-5 py-4 min-h-[72px] hover:bg-surface-2 transition-colors"
                      >
                        <div className="col-span-5 flex items-center gap-3 min-w-0">
                          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-2 text-accent-text">
                            <ClipboardList
                              className="h-4 w-4"
                              aria-hidden="true"
                            />
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-text truncate">
                              {task.title}
                            </p>
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-text-muted mt-0.5">
                              <span>
                                {task.questions?.length ?? 0} асуулт
                              </span>
                              {ageLabel && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{ageLabel}</span>
                                </>
                              )}
                              {occLabel && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{occLabel}</span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="col-span-2 text-right font-mono font-bold tabular-nums text-sm text-accent-text">
                          +{formatPoints(task.rewardPoints)} оноо
                        </div>

                        <div className="col-span-1 text-right text-xs font-medium tabular-nums text-text">
                          ~{task.estimatedMinutes} мин
                        </div>

                        <div className="col-span-2 flex flex-col items-end gap-1">
                          <span className="font-mono text-xs font-medium tabular-nums text-text">
                            {remaining}/{task.quotaTotal}
                          </span>
                          <div className="h-1 w-16 overflow-hidden rounded-full bg-surface-3">
                            <div
                              className="h-full rounded-full bg-accent"
                              style={{ width: `${quotaPct}%` }}
                            />
                          </div>
                        </div>

                        <div className="col-span-2 flex items-center justify-end">
                          {subStatus === "approved" ? (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-good">
                              <CheckCircle2
                                className="h-4 w-4"
                                aria-hidden="true"
                              />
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
                            <span className="text-xs text-text-subtle">
                              Дууссан
                            </span>
                          ) : !eligible ? (
                            <span className="inline-flex items-center gap-1 text-xs text-text-subtle">
                              <Lock className="h-3 w-3" aria-hidden="true" />
                              Зорилтот бүлэг
                            </span>
                          ) : (
                            <Link
                              href={`/survey/${task.id}`}
                              className="ink-btn-primary min-h-[36px] rounded-lg px-4 text-xs font-semibold gap-1"
                            >
                              <Zap className="h-3 w-3" aria-hidden="true" />
                              Бөглөх
                            </Link>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 md:hidden">
                {internalSurveys.map((task) => {
                  const remaining = Math.max(
                    0,
                    task.quotaTotal - task.quotaUsed
                  );
                  const quotaPct = Math.min(
                    100,
                    Math.round((remaining / Math.max(1, task.quotaTotal)) * 100)
                  );
                  const subStatus = submissionByTaskId.get(task.id);
                  const eligible =
                    !isAuthenticated ||
                    (matchesTargetAge(user.ageGroup, task.targetAgeGroup) &&
                      matchesTargetOccupation(
                        user.occupation,
                        task.targetOccupation
                      ));

                  return (
                    <SculpturalCard
                      as="article"
                      key={task.id}
                      className="flex flex-col justify-between p-4"
                    >
                      <DepthLayer depth="float">
                        <div className="flex items-start justify-between gap-2 mb-2.5">
                          <span className="rounded-md border border-border bg-surface-2 px-2.5 py-0.5 text-[11px] font-medium text-text-muted">
                            {task.questions?.length ?? 0} асуулт
                          </span>
                          <span className="font-mono text-sm font-bold tabular-nums text-accent-text shrink-0">
                            +{formatPoints(task.rewardPoints)} оноо
                          </span>
                        </div>

                        <h2 className="text-sm sm:text-base font-bold text-text leading-snug">
                          {task.title}
                        </h2>
                        <p className="mt-1.5 text-xs text-text-muted line-clamp-2 leading-relaxed">
                          {task.description}
                        </p>
                      </DepthLayer>

                      <div className="mt-4 pt-3 border-t border-border space-y-2.5">
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-3">
                          <div
                            className="h-full rounded-full bg-accent"
                            style={{ width: `${quotaPct}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-3 text-xs text-text-muted tabular-nums">
                            <span className="inline-flex items-center gap-1">
                              <Clock
                                className="h-3.5 w-3.5"
                                aria-hidden="true"
                              />
                              ~{task.estimatedMinutes} мин
                            </span>
                            <span className="inline-flex items-center gap-1 font-mono">
                              <Users
                                className="h-3.5 w-3.5"
                                aria-hidden="true"
                              />
                              {remaining}/{task.quotaTotal}
                            </span>
                          </div>

                          {subStatus === "approved" ? (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-good">
                              <CheckCircle2
                                className="h-4 w-4"
                                aria-hidden="true"
                              />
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
                            <span className="text-xs text-text-subtle">
                              Дууссан
                            </span>
                          ) : !eligible ? (
                            <span className="text-xs text-text-subtle">
                              Зорилтот бүлэг
                            </span>
                          ) : (
                            <Link
                              href={`/survey/${task.id}`}
                              className="ink-btn-primary min-h-[36px] rounded-lg px-4 text-xs font-semibold"
                            >
                              Бөглөх
                            </Link>
                          )}
                        </div>
                      </div>
                    </SculpturalCard>
                  );
                })}
              </section>
            </>
          )}
        </div>
      )}

      {(tab === "timewall" || tab === "cpx") && (
        <div className="flex items-start gap-2.5 rounded-xl border border-gold/35 bg-gold/10 p-3.5 text-xs text-gold">
          <ShieldAlert
            className="h-4 w-4 shrink-0 mt-0.5"
            aria-hidden="true"
          />
          <span>
            <strong>Анхаар:</strong> Олон улсын даалгавар биелүүлэх үедээ VPN,
            Proxy эсвэл AdBlocker асаах хориотой. Гадны Offerwall-ийн бүртгэл ба
            лог <strong>1–2 хоног (24–48 цаг)</strong> хүртэл саатаж
            баталгааждаг тул Postback ирмэгц оноо автоматаар орно.
          </span>
        </div>
      )}

      {tab === "social" && (
        <div className="space-y-4">
          {socialNotice && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-xl border border-good/35 bg-good/10 px-4 py-2.5 text-xs font-semibold text-good"
            >
              {socialNotice}
            </div>
          )}
          {socialTasks.length === 0 ? (
            <div className="ink-card p-8 text-center text-xs text-text-muted">
              Одоогоор нээлттэй сошиал даалгавар алга.
            </div>
          ) : (
            <section className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {socialTasks.map((task) => {
                const remaining = Math.max(0, task.quotaTotal - task.quotaUsed);
                const subStatus = submissionByTaskId.get(task.id);
                const isOwnTask =
                  isAuthenticated &&
                  Boolean(task.creatorUserId) &&
                  task.creatorUserId === user.id;
                const eligible =
                  !isAuthenticated ||
                  (matchesTargetAge(user.ageGroup, task.targetAgeGroup) &&
                    matchesTargetOccupation(
                      user.occupation,
                      task.targetOccupation
                    ));
                return (
                  <div
                    key={task.id}
                    className="ink-card p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-sm font-semibold text-text">
                          {task.title}
                        </p>
                        <span className="font-mono text-xs font-bold text-accent-text whitespace-nowrap shrink-0">
                          +{formatPoints(task.rewardPoints)} оноо
                        </span>
                      </div>
                      <p className="text-xs text-text-muted line-clamp-2">
                        {task.description}
                      </p>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-border text-[11px]">
                      <span className="text-text-muted tabular-nums">
                        Үлдсэн: {remaining}/{task.quotaTotal} · ~
                        {task.estimatedMinutes} мин
                      </span>
                      {subStatus === "approved" ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-good">
                          <CheckCircle2
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                          Биелүүлсэн
                        </span>
                      ) : subStatus === "pending" ? (
                        <span className="font-semibold text-gold">
                          Шалгагдаж байна
                        </span>
                      ) : subStatus === "rejected" ? (
                        <span className="font-semibold text-danger">
                          Татгалзсан
                        </span>
                      ) : isOwnTask ? (
                        <span className="text-text-subtle">Өөрийн захиалга</span>
                      ) : remaining === 0 ? (
                        <span className="text-text-subtle">Дууссан</span>
                      ) : !eligible ? (
                        <span className="inline-flex items-center gap-1 text-text-subtle">
                          <Lock className="h-3 w-3" aria-hidden="true" />
                          Зорилтот бүлэг
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setActiveSocialTask(task)}
                          className="ink-btn-primary min-h-[34px] rounded-lg px-3.5 text-xs font-semibold cursor-pointer"
                        >
                          Гүйцэтгэх
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </section>
          )}
        </div>
      )}

      {tab === "timewall" &&
        (isMinor ? (
          <div className="ink-card p-6 text-center space-y-2 text-xs text-text-muted">
            <p className="font-bold text-text">
              18+ насны түншийн даалгавар
            </p>
            <p>
              Таны насны бүлэгт (13–17) гадны Offerwall хаалттай байна. Дотоод
              судалгаанд оролцож оноо цуглуулна уу.
            </p>
          </div>
        ) : !isAuthenticated ? (
          <div className="ink-card p-6 text-center space-y-3">
            <Lock className="mx-auto h-8 w-8 text-accent-text" aria-hidden="true" />
            <p className="text-sm font-bold text-text">
              Даалгавар эхлүүлэхийн тулд нэвтэрнэ үү
            </p>
            <p className="text-xs text-text-muted max-w-md mx-auto leading-relaxed">
              Нэвтрээгүй үед хийсэн даалгаврын оноо таны хэтэвчинд орох
              боломжгүй байдаг.
            </p>
            <Link
              href="/auth"
              className="ink-btn-primary inline-flex min-h-[44px] rounded-lg px-5 py-2 text-xs font-semibold"
            >
              Нэвтрэх / Бүртгүүлэх
            </Link>
          </div>
        ) : timewallOid ? (
          <div className="space-y-3">
            <div className="ink-card flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs">
              <div className="space-y-0.5">
                <p className="font-bold text-text">
                  Ханш:{" "}
                  <span className="font-mono text-accent-text">
                    $1 = 20,000 оноо
                  </span>
                </p>
                <p className="text-text-muted">
                  TimeWall доторх <strong>Withdraw</strong> товч дарж оноогоо
                  CANDYXEN хэтэвч рүү шилжүүлнэ.
                </p>
              </div>
              <a
                href={`https://timewall.io/users/login?oid=${encodeURIComponent(timewallOid)}&uid=${encodeURIComponent(user.id)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="ink-btn-secondary min-h-[34px] rounded-lg px-3 py-1.5 text-xs font-semibold gap-1.5 shrink-0"
              >
                <span>Шинэ цонхоор нээх</span>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </div>
            <div className="ink-card overflow-hidden">
              <iframe
                title="TimeWall Offerwall"
                src={`https://timewall.io/users/login?oid=${encodeURIComponent(timewallOid)}&uid=${encodeURIComponent(user.id)}`}
                className="h-[680px] w-full border-0"
              />
            </div>
          </div>
        ) : (
          <div className="ink-card p-5 space-y-4">
            <div className="flex items-center gap-2 text-sm font-bold text-text">
              <Info className="h-4 w-4 text-accent-text" aria-hidden="true" />
              <span>TimeWall тун удахгүй нээгдэнэ</span>
            </div>
            <p className="text-xs text-text-muted leading-relaxed">
              Энэхүү түншийн даалгаврын хэсэг одоогоор баталгаажуулалтын шатанд
              байна. Одоогоор{" "}
              <button
                type="button"
                onClick={() => setTab("surveys")}
                className="font-semibold text-accent-text underline cursor-pointer"
              >
                Дотоод судалгаа
              </button>{" "}
              хэсгээс оноо цуглуулах боломжтой.
            </p>
          </div>
        ))}

      {tab === "cpx" &&
        (isMinor ? (
          <div className="ink-card p-6 text-center space-y-2 text-xs text-text-muted">
            <p className="font-bold text-text">
              18+ насны түншийн судалгаа
            </p>
            <p>
              Таны насны бүлэгт (13–17) гадны судалгаа хаалттай байна. Дотоод
              судалгаанд оролцож оноо цуглуулна уу.
            </p>
          </div>
        ) : !isAuthenticated ? (
          <div className="ink-card p-6 text-center space-y-3">
            <Lock className="mx-auto h-8 w-8 text-accent-text" aria-hidden="true" />
            <p className="text-sm font-bold text-text">
              Судалгаа эхлүүлэхийн тулд нэвтэрнэ үү
            </p>
            <p className="text-xs text-text-muted max-w-md mx-auto leading-relaxed">
              Нэвтрээгүй үед хийсэн судалгааны оноо таны хэтэвчинд орох
              боломжгүй байдаг.
            </p>
            <Link
              href="/auth"
              className="ink-btn-primary inline-flex min-h-[44px] rounded-lg px-5 py-2 text-xs font-semibold"
            >
              Нэвтрэх / Бүртгүүлэх
            </Link>
          </div>
        ) : cpxAppId ? (
          <div className="ink-card overflow-hidden">
            <iframe
              title="CPX Research Surveys"
              src={`https://offers.cpx-research.com/index.php?app_id=${encodeURIComponent(cpxAppId)}&ext_user_id=${encodeURIComponent(user.id)}`}
              className="h-[680px] w-full border-0"
            />
          </div>
        ) : (
          <div className="ink-card p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold text-text">
              <Info className="h-4 w-4 text-accent-text" aria-hidden="true" />
              <span>CPX Research тун удахгүй нээгдэнэ</span>
            </div>
            <p className="text-xs text-text-muted leading-relaxed">
              Олон улсын судалгааны хэсэг одоогоор шалгалтын шатанд байна.
              Одоогоор{" "}
              <button
                type="button"
                onClick={() => setTab("surveys")}
                className="font-semibold text-accent-text underline cursor-pointer"
              >
                Дотоод судалгаа
              </button>{" "}
              хэсгээс оноо цуглуулах боломжтой.
            </p>
          </div>
        ))}

      <div className="ink-card flex flex-wrap items-center justify-between gap-2 px-4 py-3.5 text-xs">
        <span className="flex items-center gap-2 text-text-muted">
          <LifeBuoy
            className="h-4 w-4 text-accent-text shrink-0"
            aria-hidden="true"
          />
          Даалгавар эсвэл Offerwall хийсэн ч оноо ороогүй юу?
        </span>
        <Link
          href="/faq#support"
          className="inline-flex items-center gap-1 font-bold text-accent-text hover:underline shrink-0"
        >
          <span>Тусламжийн хүсэлт илгээх</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>

      {activeSocialTask && (
        <TaskProofModal
          task={activeSocialTask}
          onClose={() => setActiveSocialTask(null)}
          onSuccess={(msg) => {
            setActiveSocialTask(null);
            setSocialNotice(msg);
          }}
        />
      )}
    </div>
  );
}
