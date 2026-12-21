"use client";

import React, { useId, useState } from "react";
import { Loader2, Receipt, RefreshCw, XCircle } from "lucide-react";
import { EbarimtReceiptCard } from "@/components/advertise/EbarimtReceiptCard";
import { validateEbarimtReceiver } from "@/lib/ebarimt";
import type { AdvertiserOrder, EbarimtReceiptData } from "@/lib/types";

interface OrderEbarimtPanelProps {
  order: AdvertiserOrder;
  onIssued?: (receipt: EbarimtReceiptData, issuedAt?: string) => void;
}

export function OrderEbarimtPanel({ order, onIssued }: OrderEbarimtPanelProps) {
  const inputId = useId();
  const [receiverType, setReceiverType] = useState<"CITIZEN" | "COMPANY">(
    "CITIZEN"
  );
  const [receiver, setReceiver] = useState("");
  const [issuing, setIssuing] = useState(false);
  const [loadingReceipt, setLoadingReceipt] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);

  const [localStatus, setLocalStatus] = useState<
    "none" | "issued" | "cancelled" | null
  >(null);
  const [localReceipt, setLocalReceipt] = useState<EbarimtReceiptData | null>(
    null
  );
  const [localIssuedAt, setLocalIssuedAt] = useState<string | undefined>(
    undefined
  );
  const [localCancelledAt, setLocalCancelledAt] = useState<string | undefined>(
    undefined
  );
  const [localNote, setLocalNote] = useState<string | undefined>(undefined);

  const effectiveStatus =
    order.ebarimtStatus === "cancelled"
      ? "cancelled"
      : (localStatus ?? order.ebarimtStatus ?? "none");
  const effectiveReceipt = localReceipt ?? order.ebarimtData ?? null;
  const effectiveIssuedAt = localIssuedAt ?? order.ebarimtIssuedAt;
  const effectiveCancelledAt = order.ebarimtCancelledAt ?? localCancelledAt;
  const effectiveNote =
    order.ebarimtStatus === "cancelled"
      ? (order.ebarimtNote ?? localNote)
      : (localNote ?? order.ebarimtNote);
  const effectiveDdtd =
    effectiveReceipt?.ddtd || order.ebarimtDdtd || order.qpayEbarimtId;

  const isPaidEligible =
    (order.status === "live" ||
      order.status === "completed" ||
      order.status === "paid_pending_review") &&
    order.refundStatus !== "requested" &&
    order.refundStatus !== "processing" &&
    order.refundStatus !== "completed";

  const hasQPayOrigin = Boolean(
    order.paymentMethod === "invoice_auto" ||
      order.qpayReceipt?.paymentId ||
      order.ebarimtStatus === "issued" ||
      order.ebarimtStatus === "cancelled"
  );

  if (!hasQPayOrigin || order.status === "awaiting_payment") {
    return null;
  }

  const handleLoadPersisted = async () => {
    setLoadingReceipt(true);
    setError(null);
    try {
      const qs = order.id
        ? `orderId=${encodeURIComponent(order.id)}`
        : order.paymentRef
          ? `paymentRef=${encodeURIComponent(order.paymentRef)}`
          : "";
      if (!qs) return;
      const resp = await fetch(`/api/qpay/ebarimt?${qs}`, {
        cache: "no-store",
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        ebarimtStatus?: "none" | "issued" | "cancelled";
        ebarimt?: EbarimtReceiptData | null;
        issuedAt?: string;
        cancelledAt?: string;
        note?: string;
      };
      if (!resp.ok || !data.ok) {
        setError(data.error ?? "e-Баримтын мэдээлэл татаж чадсангүй.");
        return;
      }
      if (data.ebarimtStatus) setLocalStatus(data.ebarimtStatus);
      if (data.ebarimt) setLocalReceipt(data.ebarimt);
      if (data.issuedAt) setLocalIssuedAt(data.issuedAt);
      if (data.cancelledAt) setLocalCancelledAt(data.cancelledAt);
      if (data.note) setLocalNote(data.note);
      setExpanded(true);
    } catch {
      setError("Сүлжээний алдаа гарлаа. Дахин оролдоно уу.");
    } finally {
      setLoadingReceipt(false);
    }
  };

  const handleIssue = async () => {
    setError(null);
    const check = validateEbarimtReceiver(receiverType, receiver);
    if (!check.ok) {
      setError(check.error ?? "Хүлээн авагчийн мэдээлэл буруу байна.");
      return;
    }

    setIssuing(true);
    try {
      const resp = await fetch("/api/qpay/ebarimt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: order.id,
          paymentRef: order.paymentRef,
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
        setLocalReceipt(data.ebarimt);
        setLocalStatus("issued");
        setLocalIssuedAt(data.issuedAt);
        setExpanded(true);
        if (resp.ok && data.ok) {
          onIssued?.(data.ebarimt, data.issuedAt);
        } else if (data.code === "EBARIMT_ALREADY_ISSUED") {
          onIssued?.(data.ebarimt, data.issuedAt);
          setError(null);
          return;
        }
      }

      if (!resp.ok || !data.ok) {
        setError(data.error ?? "e-Баримт үүсгэж чадсангүй.");
      }
    } catch {
      setError("Сүлжээний алдаа гарлаа. Дахин оролдоно уу.");
    } finally {
      setIssuing(false);
    }
  };

  return (
    <div
      data-testid="order_ebarimt_panel"
      className="rounded-xl border border-border bg-surface-2/70 p-3.5 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Receipt className="h-4 w-4 text-accent-text shrink-0" aria-hidden="true" />
          <p className="text-xs font-bold text-text">
            Цахим төлбөрийн баримт (e-Баримт 3.0)
          </p>
          {effectiveStatus === "issued" && (
            <span className="rounded-full bg-good/15 px-2 py-0.5 text-[10px] font-bold text-good">
              Олгогдсон
            </span>
          )}
          {effectiveStatus === "cancelled" && (
            <span className="rounded-full border border-border bg-surface px-2 py-0.5 text-[10px] font-bold text-text-muted">
              Цуцлагдсан
            </span>
          )}
        </div>

        {effectiveStatus === "issued" && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={loadingReceipt}
              onClick={() => {
                if (effectiveReceipt?.qrData && !expanded) {
                  setExpanded(true);
                } else if (expanded) {
                  setExpanded(false);
                } else {
                  void handleLoadPersisted();
                }
              }}
              className="inline-flex items-center gap-1 rounded-full border border-border bg-surface px-3 py-1 text-[11px] font-semibold text-accent-text hover:border-accent-border cursor-pointer disabled:opacity-50"
            >
              {loadingReceipt ? (
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
              )}
              <span>{expanded ? "Хураах" : "QR & Баримт харах"}</span>
            </button>
          </div>
        )}
      </div>

      {effectiveStatus === "issued" && (
        <>
          {(!expanded || !effectiveReceipt) && effectiveDdtd && (
            <p className="font-mono text-[11px] text-text-muted break-all">
              ДДТД / ID: <strong className="text-text">{effectiveDdtd}</strong>
              {effectiveReceipt?.lottery
                ? ` · Сугалаа: ${effectiveReceipt.lottery}`
                : ""}
            </p>
          )}
          {expanded && effectiveReceipt && (
            <EbarimtReceiptCard
              receipt={effectiveReceipt}
              ebarimtStatus="issued"
              issuedAt={effectiveIssuedAt}
              note={effectiveNote}
              paymentRef={order.paymentRef}
            />
          )}
        </>
      )}

      {effectiveStatus === "cancelled" && (
        <div className="rounded-lg border border-border bg-surface p-3 text-xs space-y-1">
          <p className="font-semibold text-text-muted flex items-center gap-1.5">
            <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              Энэ захиалгын e-Баримт цуцлагдсан (CANCELLED) төлөвт орсон байна.
            </span>
          </p>
          {effectiveDdtd && (
            <p className="font-mono text-[11px] text-text-subtle break-all">
              Түүхэн ДДТД / ID: {effectiveDdtd}
            </p>
          )}
          {effectiveCancelledAt && (
            <p className="text-[11px] text-text-subtle">
              Цуцалсан огноо:{" "}
              {new Date(effectiveCancelledAt).toLocaleString("mn-MN")}
            </p>
          )}
          {effectiveNote && (
            <p className="text-[11px] text-text-muted">
              Тэмдэглэл: {effectiveNote}
            </p>
          )}
        </div>
      )}

      {effectiveStatus === "none" && isPaidEligible && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-text-muted">
              QPay төлбөр баталгаажсан тул Хувь хүн эсвэл Байгууллагын e-Баримт
              хэзээ ч үүсгэх боломжтой.
            </p>
            <div className="inline-flex rounded-full border border-border bg-surface p-0.5 gap-0.5">
              <button
                type="button"
                disabled={issuing}
                onClick={() => {
                  setReceiverType("CITIZEN");
                  setReceiver("");
                  setError(null);
                }}
                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold cursor-pointer disabled:opacity-50 ${
                  receiverType === "CITIZEN"
                    ? "bg-accent text-accent-fg"
                    : "text-text-muted hover:text-text"
                }`}
              >
                Хувь хүн
              </button>
              <button
                type="button"
                disabled={issuing}
                onClick={() => {
                  setReceiverType("COMPANY");
                  setReceiver("");
                  setError(null);
                }}
                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold cursor-pointer disabled:opacity-50 ${
                  receiverType === "COMPANY"
                    ? "bg-accent text-accent-fg"
                    : "text-text-muted hover:text-text"
                }`}
              >
                Байгууллага
              </button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <label htmlFor={inputId} className="visually-hidden">
              {receiverType === "COMPANY"
                ? "Байгууллагын регистрийн дугаар"
                : "Хувь хүний И-баримт утас эсвэл код"}
            </label>
            <input
              id={inputId}
              type="text"
              inputMode={receiverType === "CITIZEN" ? "numeric" : "text"}
              maxLength={11}
              value={receiver}
              onChange={(e) => {
                const raw = e.target.value;
                if (receiverType === "CITIZEN") {
                  setReceiver(raw.replace(/\D/g, "").slice(0, 8));
                } else {
                  // Allow 7-11 digits OR 2 Cyrillic/Latin letters + 8 digits (sole proprietor)
                  setReceiver(
                    raw.replace(/[^0-9A-Za-zА-Яа-яӨөҮүЁё]/g, "").slice(0, 11)
                  );
                }
              }}
              aria-label={
                receiverType === "COMPANY"
                  ? "Байгууллагын регистрийн дугаар"
                  : "Хувь хүний И-баримт утас эсвэл код"
              }
              placeholder={
                receiverType === "COMPANY"
                  ? "ААН-ны регистр (7–11 орон эсвэл УБ90123456)"
                  : "8 оронтой утас / Easy код (сонголтоор)"
              }
              className="min-h-[36px] flex-1 rounded-xl border border-border bg-surface px-3 text-xs font-mono text-text"
            />
            <button
              type="button"
              disabled={issuing}
              onClick={() => void handleIssue()}
              className="ink-btn-primary min-h-[36px] rounded-full px-4 text-xs font-semibold cursor-pointer disabled:opacity-50 shrink-0"
            >
              {issuing ? "Үүсгэж байна…" : "e-Баримт авах"}
            </button>
          </div>
        </div>
      )}

      {effectiveStatus === "none" && !isPaidEligible && (
        <p className="text-[11px] text-text-muted">
          Буцаалт хүссэн эсвэл буцаагдсан захиалгад шинэ e-Баримт үүсгэх
          боломжгүй.
        </p>
      )}

      {error && (
        <p role="alert" className="text-[11px] font-semibold text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
