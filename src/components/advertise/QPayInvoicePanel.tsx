"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Loader2,
  QrCode,
  RefreshCw,
} from "lucide-react";
import { EbarimtReceiptCard } from "@/components/advertise/EbarimtReceiptCard";
import { launchRewardBurst } from "@/components/studio3d/TactileAction";
import { formatMnt } from "@/lib/config";
import { validateEbarimtReceiver } from "@/lib/ebarimt";
import type { EbarimtReceiptData, QPayPaymentReceipt } from "@/lib/types";

export interface QPayClientBankLink {
  name: string;
  description: string;
  logo: string;
  link: string;
}

export interface QPayClientInvoice {
  invoiceId: string;
  senderInvoiceNo: string;
  amountMnt: number;
  qrImage: string;
  qrText: string;
  shortUrl: string;
  urls: QPayClientBankLink[];
}

interface QPayInvoicePanelProps {
  invoice: QPayClientInvoice;
  onPaid: (receipt?: QPayPaymentReceipt) => Promise<void> | void;
  onEbarimtIssued?: (receipt: EbarimtReceiptData, issuedAt?: string) => void;
}

function isSafeExternalLink(raw: string): boolean {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return false;
  if (
    trimmed.startsWith("javascript:") ||
    trimmed.startsWith("data:") ||
    trimmed.startsWith("vbscript:")
  ) {
    return false;
  }
  return true;
}

/**
 * Wrapper keyed by `invoice.invoiceId` so switching/regenerating invoices cleanly resets
 * all payment & e-Barimt form state without effect-driven setState (P1-8).
 */
export function QPayInvoicePanel(props: QPayInvoicePanelProps) {
  return <QPayInvoicePanelInner key={props.invoice.invoiceId} {...props} />;
}

const MAX_BACKGROUND_POLLS = 20;

function QPayInvoicePanelInner({
  invoice,
  onPaid,
  onEbarimtIssued,
}: QPayInvoicePanelProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const receiverInputId = useId();
  const onPaidRef = useRef(onPaid);
  useEffect(() => {
    onPaidRef.current = onPaid;
  }, [onPaid]);

  const [checking, setChecking] = useState(false);
  const [paidDone, setPaidDone] = useState(false);
  const [copiedRef, setCopiedRef] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState(0);

  // e-Barimt (CITIZEN / COMPANY) state
  const [ebarimtType, setEbarimtType] = useState<"CITIZEN" | "COMPANY">(
    "CITIZEN"
  );
  const [ebarimtReceiver, setEbarimtReceiver] = useState("");
  const [ebarimtLoading, setEbarimtLoading] = useState(false);
  const [ebarimtError, setEbarimtError] = useState<string | null>(null);
  const [ebarimtIssuedAt, setEbarimtIssuedAt] = useState<string | undefined>(
    undefined
  );
  const [ebarimtResult, setEbarimtResult] =
    useState<EbarimtReceiptData | null>(null);

  const qrSrc = invoice.qrImage.startsWith("data:image/")
    ? invoice.qrImage
    : `data:image/png;base64,${invoice.qrImage}`;

  // P2 #19: Gentle polling (starts at 10s, backs off 20s -> 25s -> 30s, max 20 polls) + manual check button
  useEffect(() => {
    if (paidDone) return;
    let cancelled = false;
    let inFlight = false;
    let pollCount = 0;
    let timerId: number | null = null;

    const getNextDelayMs = (count: number) => {
      if (count <= 2) return 20_000;
      if (count <= 6) return 25_000;
      return 30_000;
    };

    const scheduleNext = () => {
      if (cancelled || pollCount >= MAX_BACKGROUND_POLLS) return;
      timerId = window.setTimeout(() => {
        void pollStatus();
      }, getNextDelayMs(pollCount));
    };

    const pollStatus = async () => {
      if (cancelled || inFlight || pollCount >= MAX_BACKGROUND_POLLS) return;
      if (document.visibilityState !== "visible") {
        scheduleNext();
        return;
      }

      inFlight = true;
      pollCount += 1;
      try {
        const resp = await fetch(
          `/api/qpay/status?ref=${encodeURIComponent(invoice.senderInvoiceNo)}`,
          { cache: "no-store" }
        );
        let data: {
          ok?: boolean;
          paid?: boolean;
          orderStatus?: string;
          paymentId?: string;
          receipt?: QPayPaymentReceipt;
        } = {};
        if (resp.ok) {
          data = (await resp.json().catch(() => ({}))) as typeof data;
        }

        // Direct QPay check fallback every other poll in case webhook lags
        if ((!data.ok || !data.paid) && pollCount % 2 === 0) {
          const checkResp = await fetch("/api/qpay/check", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ paymentRef: invoice.senderInvoiceNo }),
          });
          if (checkResp.ok) {
            data = (await checkResp.json().catch(() => ({}))) as typeof data;
          }
        }

        if (cancelled) return;
        if (data.ok && data.paid && !cancelled) {
          setPaidDone(true);
          const isQueued = data.orderStatus === "paid_pending_review";
          setStatusMsg({
            ok: true,
            text: isQueued
              ? "QPay төлбөр баталгаажлаа! Идэвхтэй баннер дуусмагц эсвэл админ баталгаажуулалтаар байршина."
              : "QPay төлбөр автоматаар баталгаажлаа! Захиалга сайт дээр нийтлэгдлээ.",
          });
          launchRewardBurst(panelRef.current, "QPAY БАТАЛГААЖЛАА ✓");
          await onPaidRef.current(
            data.receipt ??
              (data.paymentId ? { paymentId: data.paymentId } : undefined)
          );
          return;
        }
      } catch {
        // Ignore transient network hiccups during background polling
      } finally {
        inFlight = false;
      }
      scheduleNext();
    };

    timerId = window.setTimeout(() => {
      void pollStatus();
    }, 10_000);

    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [invoice.senderInvoiceNo, paidDone]);

  const handleCopyRef = async () => {
    try {
      await navigator.clipboard.writeText(invoice.senderInvoiceNo);
      setCopiedRef(true);
      window.setTimeout(() => setCopiedRef(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleManualCheck = async (e: React.MouseEvent<HTMLButtonElement>) => {
    const btn = e.currentTarget;
    const now = Date.now();
    if (now - lastCheckedAt < 3000) {
      setStatusMsg({
        ok: false,
        text: "Түр хүлээгээд (3 секунд) дахин шалгана уу.",
      });
      return;
    }

    setLastCheckedAt(now);
    setChecking(true);
    setStatusMsg(null);
    try {
      // P1-8: Send only authoritative paymentRef (no unused invoiceId / expectedAmountMnt keys)
      const resp = await fetch("/api/qpay/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          paymentRef: invoice.senderInvoiceNo,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        paid?: boolean;
        orderStatus?: string;
        paymentId?: string;
        receipt?: QPayPaymentReceipt;
        error?: string;
      };

      if (!resp.ok || !data.ok) {
        setStatusMsg({
          ok: false,
          text: data.error ?? "Төлбөр шалгахад алдаа гарлаа.",
        });
        return;
      }

      if (data.paid) {
        setPaidDone(true);
        const isQueued = data.orderStatus === "paid_pending_review";
        setStatusMsg({
          ok: true,
          text: isQueued
            ? "QPay төлбөр баталгаажлаа! Идэвхтэй баннер дуусмагц эсвэл админ баталгаажуулалтаар байршина."
            : "QPay төлбөр баталгаажлаа! Захиалга сайт дээр нийтлэгдлээ.",
        });
        launchRewardBurst(btn, "QPAY БАТАЛГААЖЛАА ✓");
        await onPaidRef.current(
          data.receipt ??
            (data.paymentId ? { paymentId: data.paymentId } : undefined)
        );
      } else {
        setStatusMsg({
          ok: false,
          text: "Төлбөр хараахан бүртгэгдээгүй байна. Банкны аппаараа QR уншуулж төлсний дараа түр хүлээнэ үү.",
        });
      }
    } catch {
      setStatusMsg({
        ok: false,
        text: "Сүлжээний алдаа гарлаа. Дахин оролдоно уу.",
      });
    } finally {
      setChecking(false);
    }
  };

  const handleIssueEbarimt = async () => {
    setEbarimtError(null);
    const check = validateEbarimtReceiver(ebarimtType, ebarimtReceiver);
    if (!check.ok) {
      setEbarimtError(check.error ?? "Хүлээн авагчийн мэдээлэл буруу байна.");
      return;
    }

    setEbarimtLoading(true);
    try {
      // P1-8: Clean payload without unused paymentId / invoiceId keys
      const resp = await fetch("/api/qpay/ebarimt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          paymentRef: invoice.senderInvoiceNo,
          receiverType: check.receiverType,
          receiver: check.normalizedReceiver,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        code?: string;
        error?: string;
        issuedAt?: string;
        ebarimt?: EbarimtReceiptData;
      };
      if (data.ebarimt) {
        setEbarimtResult(data.ebarimt);
        setEbarimtIssuedAt(data.issuedAt);
        onEbarimtIssued?.(data.ebarimt, data.issuedAt);
        if (data.code === "EBARIMT_ALREADY_ISSUED") {
          setEbarimtError(null);
          return;
        }
      }
      if (!resp.ok || !data.ok || !data.ebarimt) {
        setEbarimtError(data.error ?? "И-Баримт үүсгэж чадсангүй.");
      }
    } catch {
      setEbarimtError("Сүлжээний алдаа гарлаа.");
    } finally {
      setEbarimtLoading(false);
    }
  };

  return (
    <div
      ref={panelRef}
      data-testid="qpay_invoice_panel"
      className="ink-card border-accent-border p-4 sm:p-5 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-full border border-border-strong bg-surface-2 text-text">
            <QrCode className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <h3 className="text-sm font-bold text-text">
              QPay Төлбөрийн нэхэмжлэх
            </h3>
            <p className="text-[11px] text-text-muted">
              Төлбөр ормогц систем өөрөө автоматаар баталгаажуулж захиалгыг
              нийтэлнэ.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleCopyRef}
            className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-2 px-3 py-1 font-mono text-[11px] font-bold text-accent-text hover:border-accent-border cursor-pointer"
          >
            <span>{invoice.senderInvoiceNo}</span>
            {copiedRef ? (
              <Check className="h-3 w-3 text-good" aria-hidden="true" />
            ) : (
              <Copy className="h-3 w-3" aria-hidden="true" />
            )}
          </button>
          <span className="rounded-full bg-accent-soft border border-accent-border px-3 py-1 font-mono text-xs font-extrabold tabular-nums text-text">
            {formatMnt(invoice.amountMnt)}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
        {/* Left: Official QPay QR Code */}
        <div className="md:col-span-5 flex flex-col items-center justify-center gap-2.5">
          <div className="rounded-2xl border border-border-strong bg-white p-3 shadow-sm">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={qrSrc}
              alt={`QPay QR код — ${invoice.senderInvoiceNo}`}
              className="h-48 w-48 sm:h-52 sm:w-52 object-contain"
            />
          </div>
          {invoice.shortUrl && isSafeExternalLink(invoice.shortUrl) && (
            <a
              href={invoice.shortUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-semibold text-accent-text hover:underline"
            >
              <span>QPay веб холбоос нээх</span>
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          )}
        </div>

        {/* Right: Bank App Deeplinks + Live Auto-Confirmation Status */}
        <div className="md:col-span-7 space-y-3.5">
          {invoice.urls.length > 0 && (
            <>
              <div className="hidden sm:block rounded-xl border border-border bg-surface-2/70 p-3.5 text-xs text-text-muted leading-relaxed">
                Утасныхаа банкны апп-аар (Хаан, Голомт, ХХБ, Төрийн, Хас гэх
                мэт) зүүн талын{" "}
                <strong className="text-text">QR кодыг уншуулна уу</strong>.
                Төлбөр ормогц автоматаар баталгаажих ба хүсвэл доорх «Гараар
                шалгах» товчоор шууд шалгаарай.
              </div>
              <div className="space-y-2 sm:hidden">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-text-subtle">
                  Банк &amp; Хэтэвч аппаар шууд төлөх ({invoice.urls.length})
                </p>
                <div className="grid grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-1">
                  {invoice.urls
                    .filter((u) => isSafeExternalLink(u.link))
                    .map((u) => (
                      <a
                        key={`${u.name}-${u.description}`}
                        href={u.link}
                        rel="noopener noreferrer"
                        className="flex items-center gap-2 rounded-xl border border-border bg-surface-2/85 px-2.5 py-2 text-[11px] font-semibold text-text hover:border-accent-border hover:bg-accent-soft/60 transition-colors"
                      >
                        {u.logo && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={u.logo}
                            alt=""
                            aria-hidden="true"
                            className="h-5 w-5 rounded-md object-contain shrink-0"
                          />
                        )}
                        <span className="truncate">
                          {u.description || u.name}
                        </span>
                      </a>
                    ))}
                </div>
              </div>
            </>
          )}

          {statusMsg && (
            <div
              role="status"
              aria-live="polite"
              className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
                statusMsg.ok
                  ? "border-good/35 bg-good/10 text-good"
                  : "border-gold/35 bg-gold/10 text-gold"
              }`}
            >
              {statusMsg.text}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
            {paidDone ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-good/35 bg-good/10 px-4 py-2 text-xs font-bold text-good">
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                <span>Төлбөр автоматаар баталгаажлаа ✓</span>
              </span>
            ) : (
              <>
                <span className="inline-flex items-center gap-2 rounded-full border border-accent-border bg-accent-soft px-3.5 py-1.5 text-[11px] font-semibold text-accent-text">
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 rounded-full bg-accent-text animate-pulse"
                  />
                  <span>Төлбөр хүлээж байна · Төлмөгц автоматаар орно</span>
                </span>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={checking}
                    onClick={handleManualCheck}
                    className="ink-btn-secondary min-h-[34px] rounded-full px-3.5 text-[11px] font-semibold gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    {checking ? (
                      <Loader2
                        className="h-3.5 w-3.5 animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <RefreshCw
                        className="h-3 w-3 text-accent-text"
                        aria-hidden="true"
                      />
                    )}
                    <span>Гараар шалгах</span>
                  </button>
                  {process.env.NODE_ENV !== "production" && (
                    <button
                      type="button"
                      onClick={async () => {
                        setPaidDone(true);
                        setStatusMsg({
                          ok: true,
                          text: "Туршилтын горимоор төлбөр хүлээн авсан гэж баталгаажууллаа!",
                        });
                        launchRewardBurst(panelRef.current, "ТЕСТ ТӨЛБӨР ✓");
                        await onPaidRef.current();
                      }}
                      className="inline-flex items-center gap-1 min-h-[34px] rounded-full border border-good/40 bg-good/15 px-3.5 text-[11px] font-bold text-good hover:bg-good/20 cursor-pointer"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Төлбөр авсан болгох (Тест)</span>
                    </button>
                  )}
                </div>
              </>
            )}
          </div>

          {paidDone && (
            <div className="rounded-xl border border-border bg-surface-2 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-text">
                  И-Баримт үүсгэх (Хувь хүн / Байгууллага)
                </p>
                <div className="inline-flex rounded-full border border-border bg-surface p-0.5 gap-0.5">
                  <button
                    type="button"
                    disabled={Boolean(ebarimtResult) || ebarimtLoading}
                    onClick={() => {
                      setEbarimtType("CITIZEN");
                      setEbarimtReceiver("");
                      setEbarimtError(null);
                    }}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                      ebarimtType === "CITIZEN"
                        ? "bg-accent text-accent-fg"
                        : "text-text-muted hover:text-text"
                    }`}
                  >
                    Хувь хүн
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(ebarimtResult) || ebarimtLoading}
                    onClick={() => {
                      setEbarimtType("COMPANY");
                      setEbarimtReceiver("");
                      setEbarimtError(null);
                    }}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                      ebarimtType === "COMPANY"
                        ? "bg-accent text-accent-fg"
                        : "text-text-muted hover:text-text"
                    }`}
                  >
                    Байгууллага
                  </button>
                </div>
              </div>

              {ebarimtResult ? (
                <EbarimtReceiptCard
                  receipt={ebarimtResult}
                  ebarimtStatus="issued"
                  issuedAt={ebarimtIssuedAt}
                  paymentRef={invoice.senderInvoiceNo}
                />
              ) : (
                <div className="flex flex-col sm:flex-row gap-2">
                  <label htmlFor={receiverInputId} className="visually-hidden">
                    {ebarimtType === "COMPANY"
                      ? "Байгууллагын регистрийн дугаар"
                      : "Хувь хүний И-баримт утас эсвэл код"}
                  </label>
                  <input
                    id={receiverInputId}
                    type="text"
                    inputMode={ebarimtType === "CITIZEN" ? "numeric" : "text"}
                    maxLength={11}
                    value={ebarimtReceiver}
                    onChange={(e) => {
                      const raw = e.target.value;
                      if (ebarimtType === "CITIZEN") {
                        setEbarimtReceiver(raw.replace(/\D/g, "").slice(0, 8));
                      } else {
                        setEbarimtReceiver(
                          raw
                            .replace(/[^0-9A-Za-zА-Яа-яӨөҮүЁё]/g, "")
                            .slice(0, 11)
                        );
                      }
                    }}
                    aria-label={
                      ebarimtType === "COMPANY"
                        ? "Байгууллагын регистрийн дугаар"
                        : "Хувь хүний И-баримт утас эсвэл код"
                    }
                    placeholder={
                      ebarimtType === "COMPANY"
                        ? "ААН-ны регистр (7–11 орон эсвэл УБ90123456)"
                        : "8 оронтой утас / Easy код (сонголтоор)"
                    }
                    className="min-h-[36px] flex-1 rounded-xl border border-border bg-surface px-3 text-xs font-mono text-text"
                  />
                  <button
                    type="button"
                    disabled={ebarimtLoading}
                    onClick={() => void handleIssueEbarimt()}
                    className="ink-btn-primary min-h-[36px] rounded-full px-4 text-xs font-semibold cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    {ebarimtLoading ? "Үүсгэж байна…" : "e-Баримт авах"}
                  </button>
                </div>
              )}

              {ebarimtError && (
                <p role="alert" className="text-[11px] font-semibold text-danger">
                  {ebarimtError}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
