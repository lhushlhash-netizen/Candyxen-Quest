"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Clock,
  ImagePlus,
  LifeBuoy,
  LogIn,
  Mail,
  X,
} from "lucide-react";
import { useAppStore } from "@/components/AppStoreProvider";
import { SUPPORT_EMAIL } from "@/lib/config";
import { compressAndHashImage } from "@/lib/imageCompress";
import { sanitizeSupportImageUrl } from "@/lib/url";
import type {
  OfferwallElapsedWindow,
  SupportTicketCategory,
} from "@/lib/types";

const TICKET_CATEGORY_LABELS: Record<SupportTicketCategory, string> = {
  missing_points: "Оноо ороогүй (Offerwall / Даалгавар)",
  payout: "Шагнал таталтын асуудал",
  other: "Бусад санал / Асуулт",
};

export function SupportTicketPanel() {
  const {
    user,
    tasks,
    submissions,
    supportTickets,
    isAuthenticated,
    createSupportTicket,
  } = useAppStore();

  const [ticketCategory, setTicketCategory] =
    useState<SupportTicketCategory>("missing_points");
  const [relatedTaskValue, setRelatedTaskValue] = useState("");
  const [offerwallElapsed, setOfferwallElapsed] =
    useState<OfferwallElapsedWindow>("under_24h");
  const [offerwallTxId, setOfferwallTxId] = useState("");
  const [ticketProofImage, setTicketProofImage] = useState<string | null>(null);
  const [ticketImageError, setTicketImageError] = useState<string | null>(null);
  const [ticketSubject, setTicketSubject] = useState("");
  const [ticketMessage, setTicketMessage] = useState("");
  const [ticketNotice, setTicketNotice] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [ticketSubmitting, setTicketSubmitting] = useState(false);

  const myTickets = supportTickets.filter((t) => t.userId === user.id);
  const myOpenTicketCount = myTickets.filter(
    (t) => t.status === "open" || t.status === "waiting_offerwall"
  ).length;
  const myFakeStrikes = myTickets.filter((t) => t.isFakeClaim).length;

  const mySubmittedTasks = useMemo(() => {
    const map = new Map<
      string,
      { id: string; title: string; status: string }
    >();
    for (const sub of submissions) {
      if (sub.userId === user.id && !map.has(sub.taskId)) {
        map.set(sub.taskId, {
          id: sub.taskId,
          title: sub.taskTitle,
          status: sub.status,
        });
      }
    }
    return Array.from(map.values());
  }, [submissions, user.id]);

  const otherActiveTasks = useMemo(() => {
    const seen = new Set(mySubmittedTasks.map((t) => t.id));
    return tasks.filter((t) => t.isActive !== false && !seen.has(t.id));
  }, [mySubmittedTasks, tasks]);

  const resolvedRelatedTask = useMemo(() => {
    if (!relatedTaskValue) return null;
    if (relatedTaskValue === "offerwall:timewall") {
      return { id: "offerwall:timewall", title: "TimeWall Offerwall" };
    }
    if (relatedTaskValue === "offerwall:cpx") {
      return { id: "offerwall:cpx", title: "CPX Research (Судалгаа)" };
    }
    if (relatedTaskValue.startsWith("task:")) {
      const taskId = relatedTaskValue.slice(5);
      const fromSub = mySubmittedTasks.find((t) => t.id === taskId);
      if (fromSub) return { id: fromSub.id, title: fromSub.title };
      const fromTask = tasks.find((t) => t.id === taskId);
      if (fromTask) return { id: fromTask.id, title: fromTask.title };
    }
    return null;
  }, [mySubmittedTasks, relatedTaskValue, tasks]);

  const isOfferwallSelected =
    ticketCategory === "missing_points" &&
    relatedTaskValue.startsWith("offerwall:");
  const isOfferwallTooEarly =
    isOfferwallSelected && offerwallElapsed !== "over_48h";

  if (!isAuthenticated) {
    return (
      <section
        id="support"
        className="scroll-mt-24 ink-card p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
      >
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-border-strong bg-surface-2 text-text shrink-0">
            <LifeBuoy className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="space-y-1">
            <h2 className="text-sm sm:text-base font-bold text-text">
              Тусламжийн хүсэлт гаргах
            </h2>
            <p className="text-xs text-text-muted leading-relaxed">
              Оноо ороогүй, шагнал таталт удааширсан эсвэл асуух зүйл байвал
              бүртгэлээрээ нэвтэрч системээр шууд хүсэлт илгээнэ үү (эсвэл{" "}
              <a
                href={`mailto:${SUPPORT_EMAIL}`}
                className="font-mono font-semibold text-accent-text hover:underline"
              >
                {SUPPORT_EMAIL}
              </a>
              ).
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <a
            href={`mailto:${SUPPORT_EMAIL}`}
            className="ink-btn-secondary h-9 rounded-full px-4 text-xs font-semibold gap-1.5"
          >
            <Mail className="h-3.5 w-3.5" aria-hidden="true" />
            И-мэйл бичих
          </a>
          <Link
            href="/auth"
            className="ink-btn-primary h-9 rounded-full px-4 text-xs font-semibold gap-1.5"
          >
            <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
            Нэвтэрч хүсэлт гаргах
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section id="support" className="scroll-mt-24 ink-card p-5 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <LifeBuoy
            className="h-4 w-4 text-accent-text"
            aria-hidden="true"
          />
          <h2 className="text-sm sm:text-base font-bold text-text">
            Тусламж / Хүсэлт гаргах
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono tabular-nums">
          <span className="rounded-full border border-border bg-surface-2 px-2.5 py-0.5 text-text-muted">
            Нээлттэй: {myOpenTicketCount}/3
          </span>
          {myFakeStrikes > 0 && (
            <span className="rounded-full border border-danger/40 bg-danger/10 px-2.5 py-0.5 font-semibold text-danger">
              Хуурамч анхааруулга: {myFakeStrikes}/3
            </span>
          )}
        </div>
      </div>

      <p className="text-xs text-text-muted leading-relaxed">
        Offerwall эсвэл даалгаврын оноо ороогүй, шагнал таталт удааширсан бол
        холбогдох даалгавраа сонгоод нотолгооны хамт илгээнэ үү (24 цагт дээд
        тал нь 3 хүсэлт).
      </p>

      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setTicketSubmitting(true);
          try {
            const res = await createSupportTicket({
              category: ticketCategory,
              subject: ticketSubject,
              message: ticketMessage,
              relatedTaskId:
                ticketCategory === "missing_points"
                  ? resolvedRelatedTask?.id
                  : undefined,
              relatedTaskTitle:
                ticketCategory === "missing_points"
                  ? resolvedRelatedTask?.title
                  : undefined,
              offerwallElapsed: isOfferwallSelected
                ? offerwallElapsed
                : undefined,
              offerwallTxId: isOfferwallSelected ? offerwallTxId : undefined,
              proofImageDataUrl:
                ticketCategory === "missing_points"
                  ? (ticketProofImage ?? undefined)
                  : undefined,
            });
            setTicketNotice({ ok: res.ok, text: res.message });
            if (res.ok) {
              setTicketSubject("");
              setTicketMessage("");
              setRelatedTaskValue("");
              setOfferwallElapsed("under_24h");
              setOfferwallTxId("");
              setTicketProofImage(null);
              setTicketImageError(null);
            }
          } finally {
            setTicketSubmitting(false);
          }
        }}
        className="space-y-3"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label htmlFor="ticket_category" className="visually-hidden">
              Асуудлын ангилал
            </label>
            <select
              id="ticket_category"
              value={ticketCategory}
              onChange={(e) =>
                setTicketCategory(e.target.value as SupportTicketCategory)
              }
              className="min-h-[42px] w-full rounded-xl border border-border bg-surface-2 px-3 py-2 text-xs text-text"
            >
              {(
                Object.keys(TICKET_CATEGORY_LABELS) as SupportTicketCategory[]
              ).map((k) => (
                <option key={k} value={k}>
                  {TICKET_CATEGORY_LABELS[k]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="ticket_subject" className="visually-hidden">
              Гарчиг
            </label>
            <input
              id="ticket_subject"
              type="text"
              required
              minLength={4}
              maxLength={120}
              value={ticketSubject}
              onChange={(e) => setTicketSubject(e.target.value)}
              placeholder="Товч гарчиг"
              className="min-h-[42px] w-full rounded-xl border border-border bg-surface-2 px-3.5 py-2 text-xs text-text"
            />
          </div>
        </div>

        {ticketCategory === "missing_points" && (
          <div className="space-y-2.5">
            <div>
              <label
                htmlFor="ticket_related_task"
                className="block text-[11px] font-semibold text-text-muted mb-1"
              >
                Аль даалгавар / Offerwall дээр оноо ороогүй вэ? (Заавал)
              </label>
              <select
                id="ticket_related_task"
                required
                value={relatedTaskValue}
                onChange={(e) => setRelatedTaskValue(e.target.value)}
                className="min-h-[42px] w-full rounded-xl border border-border bg-surface-2 px-3 py-2 text-xs text-text"
              >
                <option value="">
                  — Оролдсон даалгавар эсвэл Offerwall сонгох —
                </option>
                {mySubmittedTasks.length > 0 && (
                  <optgroup label="Миний оролдсон даалгаврууд">
                    {mySubmittedTasks.map((t) => (
                      <option key={t.id} value={`task:${t.id}`}>
                        {t.title} (
                        {t.status === "approved"
                          ? "Зөвшөөрсөн"
                          : t.status === "rejected"
                            ? "Татгалзсан"
                            : "Шалгагдаж буй"}
                        )
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label="Гадны Offerwall сүлжээ">
                  <option value="offerwall:timewall">TimeWall Offerwall</option>
                  <option value="offerwall:cpx">
                    CPX Research (Судалгаа)
                  </option>
                </optgroup>
                {otherActiveTasks.length > 0 && (
                  <optgroup label="Бусад нээлттэй даалгавар">
                    {otherActiveTasks.map((t) => (
                      <option key={t.id} value={`task:${t.id}`}>
                        {t.title}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </div>

            {isOfferwallSelected && (
              <div className="space-y-2.5 rounded-xl border border-gold/35 bg-gold/10 p-3.5 text-xs">
                <div className="space-y-1.5">
                  <p className="font-bold text-text flex items-center gap-1.5">
                    <Clock
                      className="h-3.5 w-3.5 text-gold shrink-0"
                      aria-hidden="true"
                    />
                    <span>Энэ даалгаврыг хэзээ биелүүлсэн бэ?</span>
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { key: "under_24h", label: "0–24 цаг" },
                        { key: "24_48h", label: "24–48 цаг (1–2 хоног)" },
                        { key: "over_48h", label: "48 цагаас дээш" },
                      ] as { key: OfferwallElapsedWindow; label: string }[]
                    ).map((w) => (
                      <button
                        key={w.key}
                        type="button"
                        onClick={() => setOfferwallElapsed(w.key)}
                        className={`min-h-[32px] rounded-full border px-3 text-[11px] font-semibold transition-colors cursor-pointer ${
                          offerwallElapsed === w.key
                            ? "border-accent-border bg-accent text-accent-fg"
                            : "border-border bg-surface text-text-muted hover:text-text"
                        }`}
                      >
                        {w.label}
                      </button>
                    ))}
                  </div>
                </div>

                {isOfferwallTooEarly ? (
                  <div className="flex items-start gap-2 text-gold">
                    <AlertTriangle
                      className="h-4 w-4 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <span>
                      Гадны Offerwall (TimeWall / CPX)-ийн бүртгэл ба лог нь{" "}
                      <strong>1–2 хоног (24–48 цаг)</strong> хүртэл саатаж
                      ирдэг. 48 цаг болоогүй тул түр хүлээгээрэй — баталгаажсан
                      Postback ирмэгц оноо автоматаар орно.
                    </span>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <p className="text-text-muted leading-relaxed">
                      48 цаг хэтэрсэн ч оноо ороогүй бол Offerwall доторх
                      гүйлгээний дугаар болон баталгааны зургаа хавсаргаж
                      илгээнэ үү. (Админ гараар нэмэхгүй, Offerwall-ийн логтой
                      тулгаж шалгана.)
                    </p>
                    <div>
                      <label
                        htmlFor="ticket_offerwall_tx_id"
                        className="block text-[11px] font-semibold text-text-muted mb-1"
                      >
                        Offerwall гүйлгээ / Click ID (байгаа бол)
                      </label>
                      <input
                        id="ticket_offerwall_tx_id"
                        type="text"
                        maxLength={80}
                        value={offerwallTxId}
                        onChange={(e) => setOfferwallTxId(e.target.value)}
                        placeholder="Offerwall гүйлгээний дугаар"
                        className="min-h-[38px] w-full rounded-xl border border-border bg-surface px-3 py-1.5 font-mono text-xs text-text"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-border-strong bg-surface-2 px-3.5 py-2.5">
              <div className="space-y-0.5">
                <p className="text-xs font-semibold text-text">
                  Баталгааны зураг (Screenshot хавсаргах)
                </p>
                <p className="text-[11px] text-text-muted">
                  Даалгавар дуусгасан (Completed) хэсгийн зургаа оруулбал илүү
                  хурдан шалгана.
                </p>
              </div>
              <label className="ink-btn-secondary min-h-[34px] rounded-full px-3.5 text-xs font-semibold gap-1.5 cursor-pointer shrink-0">
                <ImagePlus
                  className="h-3.5 w-3.5 text-accent-text"
                  aria-hidden="true"
                />
                <span>{ticketProofImage ? "Зураг солих" : "Зураг сонгох"}</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="sr-only"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    setTicketImageError(null);
                    try {
                      const { dataUrl } = await compressAndHashImage(file);
                      setTicketProofImage(dataUrl);
                    } catch (err) {
                      setTicketImageError(
                        err instanceof Error
                          ? err.message
                          : "Зураг оруулж чадсангүй."
                      );
                    }
                  }}
                />
              </label>
            </div>

            {ticketImageError && (
              <p className="text-xs font-semibold text-danger">
                {ticketImageError}
              </p>
            )}

            {ticketProofImage && (
              <div className="relative inline-flex items-start gap-2 rounded-xl border border-border bg-surface-2 p-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={ticketProofImage}
                  alt="Баталгааны зураг"
                  className="h-20 w-auto rounded-lg object-cover"
                />
                <button
                  type="button"
                  onClick={() => setTicketProofImage(null)}
                  aria-label="Зураг устгах"
                  className="rounded-full border border-border bg-surface p-1 text-text-muted hover:text-text cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        )}

        <div>
          <label htmlFor="ticket_message" className="visually-hidden">
            Дэлгэрэнгүй тайлбар
          </label>
          <textarea
            id="ticket_message"
            rows={2}
            required
            minLength={8}
            maxLength={1000}
            value={ticketMessage}
            onChange={(e) => setTicketMessage(e.target.value)}
            placeholder="Хэзээ ямар даалгавар/таталт хийсэн дэлгэрэнгүй мэдээллээ бичнэ үү…"
            className="w-full rounded-xl border border-border bg-surface-2 px-3.5 py-2.5 text-xs text-text"
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          {ticketNotice ? (
            <p
              role="status"
              aria-live="polite"
              className={`text-xs font-semibold ${
                ticketNotice.ok ? "text-good" : "text-danger"
              }`}
            >
              {ticketNotice.text}
            </p>
          ) : (
            <span />
          )}
          <button
            type="submit"
            disabled={ticketSubmitting || isOfferwallTooEarly}
            className="ink-btn-primary min-h-[40px] rounded-full px-5 py-2 text-xs font-semibold disabled:opacity-50 cursor-pointer shrink-0"
          >
            {ticketSubmitting
              ? "Илгээж байна…"
              : isOfferwallTooEarly
                ? "48 цаг хүлээсний дараа илгээх боломжтой"
                : "Хүсэлт илгээх"}
          </button>
        </div>
      </form>

      {myTickets.length > 0 && (
        <div className="space-y-2 pt-3 border-t border-border">
          {myTickets.map((tk) => {
            const safeImg = tk.proofImageDataUrl
              ? sanitizeSupportImageUrl(tk.proofImageDataUrl)
              : null;
            return (
              <div
                key={tk.id}
                className="rounded-xl border border-border bg-surface-2 p-3.5 text-xs space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="font-bold text-text">{tk.subject}</span>
                    {tk.relatedTaskTitle && (
                      <span className="rounded-full border border-border bg-surface px-2.5 py-0.5 text-[10px] font-medium text-text-muted">
                        {tk.relatedTaskTitle}
                      </span>
                    )}
                    {tk.offerwallTxId && (
                      <span className="rounded-full border border-border bg-surface px-2 py-0.5 font-mono text-[10px] text-text-muted">
                        ID: {tk.offerwallTxId}
                      </span>
                    )}
                    {tk.isFakeClaim && (
                      <span className="rounded-full border border-danger/35 bg-danger/10 px-2.5 py-0.5 text-[10px] font-bold text-danger">
                        Хуурамч анхааруулга
                      </span>
                    )}
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold shrink-0 ${
                      tk.status === "resolved"
                        ? "bg-good/15 text-good"
                        : tk.status === "rejected"
                          ? "bg-danger/15 text-danger"
                          : tk.status === "waiting_offerwall"
                            ? "border border-border-strong bg-surface-2 text-text"
                            : "bg-gold/15 text-gold"
                    }`}
                  >
                    {tk.status === "resolved"
                      ? "Шийдвэрлэсэн"
                      : tk.status === "rejected"
                        ? "Татгалзсан"
                        : tk.status === "waiting_offerwall"
                          ? "Offerwall хүлээлт (48ц)"
                          : "Шалгагдаж буй"}
                  </span>
                </div>
                <p className="text-text-muted">{tk.message}</p>
                {safeImg && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={safeImg}
                    alt="Хавсаргасан баталгаа"
                    className="h-24 w-auto rounded-lg border border-border object-cover"
                  />
                )}
                {tk.adminReply && (
                  <p
                    className={`rounded-lg border px-3 py-2 text-text ${
                      tk.status === "rejected"
                        ? "border-danger/35 bg-danger/10"
                        : "border-accent-border bg-accent-soft"
                    }`}
                  >
                    <strong
                      className={
                        tk.status === "rejected"
                          ? "text-danger"
                          : "text-accent-text"
                      }
                    >
                      Админы хариу:
                    </strong>{" "}
                    {tk.adminReply}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
