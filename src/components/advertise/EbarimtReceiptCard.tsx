"use client";

import React, { useEffect, useState } from "react";
import QRCode from "qrcode";
import {
  Check,
  CheckCircle2,
  Copy,
  Printer,
  Receipt,
  XCircle,
} from "lucide-react";
import { formatMnt, SITE_NAME } from "@/lib/config";
import type { EbarimtReceiptData } from "@/lib/types";

interface EbarimtReceiptCardProps {
  receipt: EbarimtReceiptData;
  ebarimtStatus?: "none" | "issued" | "cancelled";
  issuedAt?: string;
  cancelledAt?: string;
  note?: string;
  paymentRef?: string;
  compact?: boolean;
}

function formatMnTimestamp(iso?: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("mn-MN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function EbarimtReceiptCard({
  receipt,
  ebarimtStatus = "issued",
  issuedAt,
  cancelledAt,
  note,
  paymentRef,
  compact = false,
}: EbarimtReceiptCardProps) {
  const [qrState, setQrState] = useState<{
    source: string;
    dataUrl: string;
  } | null>(null);
  const [copiedField, setCopiedField] = useState<"ddtd" | "lottery" | null>(
    null
  );

  const qrSource = receipt.qrData?.trim() || "";
  const qrDataUrl =
    qrSource && qrState?.source === qrSource ? qrState.dataUrl : null;

  useEffect(() => {
    if (!qrSource) return;
    let active = true;
    void QRCode.toDataURL(qrSource, {
      width: 240,
      margin: 1,
      errorCorrectionLevel: "M",
    })
      .then((url) => {
        if (active) {
          setQrState({ source: qrSource, dataUrl: url });
        }
      })
      .catch(() => {
        // Ignore local QR rendering error; DDTD & lottery remain visible
      });
    return () => {
      active = false;
    };
  }, [qrSource]);

  const isCancelled = ebarimtStatus === "cancelled";
  const ddtdValue = receipt.ddtd || receipt.id;
  const issuedLabel = formatMnTimestamp(issuedAt || receipt.barimtStatusDate);
  const cancelledLabel = formatMnTimestamp(cancelledAt);

  const handleCopy = async (value: string, field: "ddtd" | "lottery") => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      window.setTimeout(() => setCopiedField(null), 1800);
    } catch {
      // Ignore clipboard permission failure
    }
  };

  const handlePrint = () => {
    if (typeof window === "undefined") return;
    const printWin = window.open("", "_blank", "width=460,height=720");
    if (!printWin) {
      window.print();
      return;
    }

    const qrImgHtml =
      qrDataUrl && !isCancelled
        ? `<div style="text-align:center;margin:16px 0;"><img src="${qrDataUrl}" alt="e-Barimt QR" style="width:200px;height:200px;display:inline-block;" /></div>`
        : "";
    const rows = [
      ["Төлөв", isCancelled ? "ЦУЦЛАГДСАН (CANCELLED)" : receipt.barimtStatus],
      ...(paymentRef ? [["Лавлах код", paymentRef]] : []),
      ["ДДТД", ddtdValue],
      ...(receipt.lottery ? [["Сугалаа", receipt.lottery]] : []),
      [
        "Төрөл",
        receipt.receiverType === "COMPANY"
          ? "Байгууллага (B2B)"
          : "Хувь хүн (B2C)",
      ],
      ...(receipt.receiver ? [["Хүлээн авагч", receipt.receiver]] : []),
      ["Нийт дүн", formatMnt(receipt.amount)],
      ["НӨАТ", formatMnt(receipt.vatAmount)],
      ["НХАТ (Хотын татвар)", formatMnt(receipt.cityTaxAmount)],
      ...(issuedLabel ? [["Олгосон огноо", issuedLabel]] : []),
      ...(isCancelled && cancelledLabel
        ? [["Цуцалсан огноо", cancelledLabel]]
        : []),
    ];

    const tableRows = rows
      .map(
        ([k, v]) =>
          `<tr><td style="padding:6px 0;color:#52525b;font-size:12px;">${escapeHtml(k)}</td><td style="padding:6px 0;text-align:right;font-family:monospace;font-size:12px;font-weight:700;word-break:break-all;">${escapeHtml(v)}</td></tr>`
      )
      .join("");

    printWin.document.write(`<!DOCTYPE html>
<html lang="mn">
  <head>
    <meta charset="utf-8" />
    <title>e-Баримт 3.0 — ${escapeHtml(paymentRef || ddtdValue)}</title>
  </head>
  <body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:380px;margin:20px auto;padding:16px;color:#111;">
    <div style="border:1px solid #d4d4d8;border-radius:12px;padding:18px;">
      <div style="text-align:center;border-bottom:1px dashed #d4d4d8;padding-bottom:12px;">
        <div style="font-size:11px;font-weight:700;letter-spacing:0.08em;color:#52525b;">${escapeHtml(SITE_NAME)} QUEST</div>
        <h1 style="margin:6px 0 0;font-size:18px;">Цахим төлбөрийн баримт (eBarimt 3.0)</h1>
      </div>
      ${qrImgHtml}
      <table style="width:100%;border-collapse:collapse;margin-top:8px;">
        ${tableRows}
      </table>
      ${note ? `<p style="margin-top:12px;font-size:11px;color:#52525b;border-top:1px dashed #d4d4d8;padding-top:10px;">Тэмдэглэл: ${escapeHtml(note)}</p>` : ""}
    </div>
  </body>
</html>`);
    printWin.document.close();
    printWin.focus();
    window.setTimeout(() => {
      try {
        printWin.print();
      } catch {
        // Ignore cross-window print errors
      }
    }, 150);
  };

  return (
    <div
      data-testid="ebarimt_receipt_card"
      className={`rounded-xl border p-3.5 space-y-3 ${
        isCancelled
          ? "border-border bg-surface-2/80"
          : "border-good/35 bg-good/8"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2.5">
        <div className="flex items-center gap-2 min-w-0">
          {isCancelled ? (
            <XCircle
              className="h-4 w-4 text-text-muted shrink-0"
              aria-hidden="true"
            />
          ) : (
            <CheckCircle2
              className="h-4 w-4 text-good shrink-0"
              aria-hidden="true"
            />
          )}
          <div className="min-w-0">
            <p
              className={`text-xs font-bold ${
                isCancelled ? "text-text-muted" : "text-good"
              }`}
            >
              {isCancelled
                ? "e-Баримт цуцлагдсан (CANCELLED)"
                : `e-Баримт 3.0 бүртгэгдлээ (${receipt.barimtStatus})`}
            </p>
            <p className="text-[11px] text-text-muted">
              {receipt.receiverType === "COMPANY"
                ? `Байгууллага (B2B)${receipt.receiver ? ` · РД: ${receipt.receiver}` : ""}`
                : `Хувь хүн (B2C)${receipt.receiver ? ` · ${receipt.receiver}` : ""}`}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handlePrint}
          className="inline-flex items-center gap-1 rounded-full border border-border bg-surface px-3 py-1 text-[11px] font-semibold text-text hover:border-accent-border cursor-pointer shrink-0"
        >
          <Printer className="h-3 w-3 text-accent-text" aria-hidden="true" />
          <span>Хэвлэх</span>
        </button>
      </div>

      <div
        className={`grid grid-cols-1 ${
          qrDataUrl && !compact && !isCancelled ? "sm:grid-cols-12" : ""
        } gap-3.5 items-center`}
      >
        {qrDataUrl && !isCancelled && (
          <div
            className={`${
              compact ? "flex justify-center" : "sm:col-span-4 flex justify-center"
            }`}
          >
            <div className="rounded-xl border border-border-strong bg-white p-2 shadow-xs">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={qrDataUrl}
                alt={`e-Баримт QR код — ${ddtdValue}`}
                className={compact ? "h-32 w-32 object-contain" : "h-36 w-36 object-contain"}
              />
            </div>
          </div>
        )}

        <div
          className={`${
            qrDataUrl && !compact && !isCancelled ? "sm:col-span-8" : ""
          } space-y-2 text-xs`}
        >
          {ddtdValue && (
            <div className="rounded-lg border border-border bg-surface px-3 py-2 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-text-subtle">
                  ДДТД (Баримтын дугаар)
                </p>
                <p className="font-mono text-[11px] font-bold text-text break-all">
                  {ddtdValue}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleCopy(ddtdValue, "ddtd")}
                aria-label="ДДТД хуулах"
                className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface-2 px-2 py-1 text-[11px] font-semibold text-accent-text hover:border-accent-border cursor-pointer shrink-0"
              >
                {copiedField === "ddtd" ? (
                  <>
                    <Check className="h-3 w-3 text-good" aria-hidden="true" />
                    <span>Хуулсан</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" aria-hidden="true" />
                    <span>Хуулах</span>
                  </>
                )}
              </button>
            </div>
          )}

          {receipt.lottery && (
            <div className="rounded-lg border border-border bg-surface px-3 py-2 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-text-subtle">
                  Сугалааны дугаар
                </p>
                <p className="font-mono text-sm font-extrabold text-accent-text tracking-wider">
                  {receipt.lottery}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleCopy(receipt.lottery!, "lottery")}
                aria-label="Сугалааны дугаар хуулах"
                className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface-2 px-2 py-1 text-[11px] font-semibold text-accent-text hover:border-accent-border cursor-pointer shrink-0"
              >
                {copiedField === "lottery" ? (
                  <Check className="h-3 w-3 text-good" aria-hidden="true" />
                ) : (
                  <Copy className="h-3 w-3" aria-hidden="true" />
                )}
                <span>{copiedField === "lottery" ? "Хуулсан" : "Хуулах"}</span>
              </button>
            </div>
          )}

          <div className="grid grid-cols-3 gap-2 font-mono tabular-nums">
            <div className="rounded-lg border border-border bg-surface px-2.5 py-1.5">
              <p className="text-[10px] font-sans text-text-subtle">Нийт дүн</p>
              <p className="text-xs font-bold text-text">
                {formatMnt(receipt.amount)}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-surface px-2.5 py-1.5">
              <p className="text-[10px] font-sans text-text-subtle">НӨАТ</p>
              <p className="text-xs font-bold text-text">
                {formatMnt(receipt.vatAmount)}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-surface px-2.5 py-1.5">
              <p className="text-[10px] font-sans text-text-subtle">НХАТ</p>
              <p className="text-xs font-bold text-text">
                {formatMnt(receipt.cityTaxAmount)}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-text-muted pt-0.5">
            <span className="inline-flex items-center gap-1">
              <Receipt className="h-3 w-3 text-accent-text" aria-hidden="true" />
              <span>ID: {receipt.id}</span>
            </span>
            {issuedLabel && <span>Олгосон: {issuedLabel}</span>}
            {isCancelled && cancelledLabel && (
              <span>Цуцалсан: {cancelledLabel}</span>
            )}
          </div>

          {note && (
            <p className="text-[11px] text-text-muted border-t border-border/60 pt-1.5">
              Тэмдэглэл: {note}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
