"use client";

import React, { useState } from "react";
import { AlertTriangle, ExternalLink, ImagePlus, X } from "lucide-react";
import { useAppStore } from "./AppStoreProvider";
import { StudioModal } from "./overlay/StudioModal";
import { launchRewardBurst } from "./studio3d/TactileAction";
import { formatPoints } from "@/lib/config";
import { compressAndHashImage } from "@/lib/imageCompress";
import { sanitizeHttpUrl } from "@/lib/url";
import type { TaskItem } from "@/lib/types";

interface TaskProofModalProps {
  task: TaskItem;
  onClose: () => void;
  onSuccess: (message: string) => void;
}

export function TaskProofModal({
  task,
  onClose,
  onSuccess,
}: TaskProofModalProps) {
  const { submitTaskProof, completeAutoVerifiedTask, isLiveSupabase } =
    useAppStore();
  const [proofText, setProofText] = useState("");
  const [proofImage, setProofImage] = useState<string | undefined>(undefined);
  const [proofImageHash, setProofImageHash] = useState<string | undefined>(
    undefined
  );
  const [compressing, setCompressing] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [telegramUnconfigured, setTelegramUnconfigured] = useState(false);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCompressing(true);
    setModalError(null);
    try {
      const { dataUrl, sha256 } = await compressAndHashImage(file);
      setProofImage(dataUrl);
      setProofImageHash(sha256);
    } catch (err) {
      setModalError(
        err instanceof Error ? err.message : "Зураг ачаалахад алдаа гарлаа."
      );
    } finally {
      setCompressing(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (verifying || compressing) return;
    setModalError(null);

    if (task.verificationMode === "telegram") {
      setVerifying(true);
      try {
        const resp = await fetch("/api/verify-telegram", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            taskId: task.id,
            channel: task.telegramChannel ?? "",
            telegramUserId: proofText.trim(),
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          verified?: boolean;
          unconfigured?: boolean;
          reason?: string;
          error?: string;
          serverCredited?: boolean;
          pointsEarned?: number;
        };

        if (resp.ok && data.verified) {
          const res = await completeAutoVerifiedTask(
            task.id,
            `Telegram ID: ${proofText.trim()}`,
            data.reason ?? "Telegram Bot-оор автоматаар баталгаажлаа",
            {
              serverCredited: data.serverCredited,
              pointsEarned: data.pointsEarned,
            }
          );
          if (res.ok) {
            onSuccess(res.message);
            launchRewardBurst(
              null,
              `+${formatPoints(task.rewardPoints)} ОНОО`
            );
            onClose();
            return;
          }
          setModalError(res.message);
          return;
        }

        if (data.unconfigured) {
          setTelegramUnconfigured(true);
        }
        setModalError(
          data.reason ??
            data.error ??
            "Telegram гишүүнчлэлийг шалгаж чадсангүй."
        );
      } catch {
        setModalError("Telegram шалгалт хийхэд алдаа гарлаа.");
      } finally {
        setVerifying(false);
      }
      return;
    }

    if (task.requireScreenshot && !proofImage) {
      setModalError("Энэ даалгаварт дэлгэцийн зураг заавал оруулна уу.");
      return;
    }

    setVerifying(true);
    try {
      let aiMeta:
        | {
            proofImageHash?: string;
            aiVerified?: boolean;
            aiVerificationNote?: string;
          }
        | undefined = proofImageHash ? { proofImageHash } : undefined;

      // In live Supabase mode, submitTaskProof routes directly through server-side /api/verify-proof
      // (which runs authoritative DB checks, duplicate md5 check, AI vision check, and service_role submission).
      // In local preview mode, run /api/verify-proof (submit: false) before local state update.
      if (
        !isLiveSupabase &&
        proofImage &&
        (task.verificationMode === "ai_proof" || task.requireScreenshot)
      ) {
        const resp = await fetch("/api/verify-proof", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            taskId: task.id,
            taskTitle: task.title,
            targetHandle: task.targetHandle ?? "",
            proofText,
            imageDataUrl: proofImage,
            imageHash: proofImageHash,
            submit: false,
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          valid?: boolean;
          aiVerified?: boolean;
          reason?: string;
          error?: string;
        };
        if (!resp.ok || !data.valid) {
          setModalError(
            data.reason ??
              data.error ??
              "Дэлгэцийн зураг шаардлага хангасангүй. Дагасан/лайк дарсан хэсгээ тод харуулж дахин илгээнэ үү."
          );
          return;
        }
        aiMeta = {
          proofImageHash,
          aiVerified: Boolean(data.aiVerified),
          aiVerificationNote: data.reason,
        };
      }

      const res = await submitTaskProof(task.id, proofText, proofImage, aiMeta);
      if (!res.ok) {
        setModalError(res.message);
        return;
      }
      onSuccess(res.message);
      launchRewardBurst(null, `+${formatPoints(task.rewardPoints)} ХҮСЭЛТ`);
      onClose();
    } catch {
      setModalError("Даалгавар илгээхэд алдаа гарлаа. Дахин оролдоно уу.");
    } finally {
      setVerifying(false);
    }
  };

  return (
    <StudioModal open onClose={onClose} labelledBy="task-proof-modal-title">
      <div className="p-5 sm:p-6">
        <div className="flex items-start justify-between gap-2 mb-3">
          <div>
            <span className="font-mono text-xs font-extrabold tabular-nums text-accent-text">
              +{formatPoints(task.rewardPoints)} оноо
            </span>
            <h1
              id="task-proof-modal-title"
              className="font-display text-base sm:text-lg font-bold text-text mt-0.5"
            >
              {task.title}
            </h1>
          </div>
          <button
            type="button"
            aria-label="Цонх хаах"
            onClick={onClose}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-muted hover:bg-surface-2 hover:text-text cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div
          role="note"
          className="mb-4 rounded-xl border border-gold/55 border-l-4 border-l-gold bg-gold/12 p-4 shadow-[0_0_24px_rgba(245,158,11,0.10)] flex items-start gap-3"
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-gold/45 bg-gold/20 text-gold">
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="space-y-1 min-w-0">
            <p className="text-xs font-extrabold uppercase tracking-[0.06em] text-gold">
              Заавар &amp; Анхаарах зүйл
            </p>
            <p className="text-xs sm:text-[13px] font-semibold text-text whitespace-pre-line leading-relaxed">
              {task.instructions}
            </p>
          </div>
        </div>

        {sanitizeHttpUrl(task.externalUrl) && (
          <a
            href={sanitizeHttpUrl(task.externalUrl)}
            target="_blank"
            rel="noopener noreferrer"
            className="ink-btn-secondary mb-4 min-h-[42px] w-full rounded-xl px-3 py-2 text-xs font-bold gap-1.5"
          >
            <span>Холбоосоор орох</span>
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {task.verificationMode === "telegram" ? (
            <div>
              <label
                htmlFor="proof_telegram_id"
                className="block text-xs font-semibold text-text mb-1"
              >
                Таны Telegram тоон ID ({task.telegramChannel})
              </label>
              <input
                id="proof_telegram_id"
                type="text"
                required
                inputMode="numeric"
                spellCheck={false}
                value={proofText}
                onChange={(e) => setProofText(e.target.value)}
                placeholder="Жишээ: 123456789 (@userinfobot-оос авна)…"
                className="ink-input font-mono"
              />
            </div>
          ) : (
            <>
              <div>
                <label
                  htmlFor="proof_text_input"
                  className="block text-xs font-semibold text-text mb-1"
                >
                  Баталгаажуулах мэдээлэл (Хэрэглэгчийн нэр / Тайлбар)
                </label>
                <textarea
                  id="proof_text_input"
                  rows={2}
                  required
                  value={proofText}
                  onChange={(e) => setProofText(e.target.value)}
                  placeholder="Жишээ: Миний TikTok нэр @bat_mn, сувгийг дагаад сэтгэгдэл үлдээсэн…"
                  className="w-full rounded-xl border border-border bg-surface-2 px-3 py-2.5 text-sm text-text"
                />
              </div>

              <div>
                <span className="block text-xs font-semibold text-text mb-1">
                  Дэлгэцийн зураг{" "}
                  {task.requireScreenshot ? "(Заавал)" : "(Сонголтоор)"}
                </span>
                <label className="flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-border-strong bg-surface-2 px-3 py-3 text-xs font-medium text-text-muted hover:border-accent-border hover:text-text transition-colors">
                  <ImagePlus className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    {compressing
                      ? "Зургийг шахаж байна…"
                      : proofImage
                        ? "Зураг хавсаргагдлаа (солих бол дарна уу)"
                        : "Зураг сонгох (давхардал ба хэмжээг шалгана)"}
                  </span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </label>
              </div>
            </>
          )}

          {modalError && (
            <div
              role="alert"
              className="rounded-xl border border-danger/35 bg-danger/10 px-3 py-2.5 text-xs text-danger space-y-2"
            >
              <p>{modalError}</p>
              {telegramUnconfigured && !isLiveSupabase && (
                <button
                  type="button"
                  onClick={async () => {
                    const res = await submitTaskProof(
                      task.id,
                      `Telegram ID: ${proofText.trim()}`
                    );
                    if (!res.ok) {
                      setModalError(res.message);
                      return;
                    }
                    onSuccess(res.message);
                    onClose();
                  }}
                  className="ink-btn-secondary min-h-[34px] rounded-lg px-3 py-1 text-[11px] font-bold cursor-pointer"
                >
                  Туршилтын горимд гараар илгээх
                </button>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="ink-btn-secondary min-h-[40px] rounded-lg px-4 py-2 text-xs font-semibold cursor-pointer"
            >
              Болих
            </button>
            <button
              type="submit"
              disabled={compressing || verifying}
              className="ink-btn-primary min-h-[40px] rounded-lg px-5 py-2 text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              {verifying
                ? "Шалгаж байна…"
                : task.verificationMode === "telegram"
                  ? "Автоматаар шалгаж оноо авах"
                  : "Илгээх"}
            </button>
          </div>
        </form>
      </div>
    </StudioModal>
  );
}
