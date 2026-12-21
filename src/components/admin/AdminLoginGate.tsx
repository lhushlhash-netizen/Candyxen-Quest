"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, KeyRound, Lock, Mail } from "lucide-react";
import {
  clearTurnstileSessionCache,
  TurnstileWidget,
} from "@/components/TurnstileWidget";

export function AdminLoginGate({ totpRequired }: { totpRequired: boolean }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const resp = await fetch("/api/admin/session", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, totpCode, turnstileToken }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        if (resp.status === 403) {
          clearTurnstileSessionCache();
        }
        setError(data.error ?? "Нэвтрэх мэдээлэл буруу байна.");
        return;
      }
      window.dispatchEvent(new Event("cx-admin-session-changed"));
      router.refresh();
    } catch {
      setError("Сүлжээний алдаа гарлаа.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="ink-card mx-auto max-w-md p-6 space-y-4 my-10">
      <div className="text-center space-y-2">
        <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-border-strong bg-surface-2 text-text">
          <Lock className="h-5 w-5" aria-hidden="true" />
        </span>
        <h1 className="font-display text-lg font-bold text-text">Нэвтрэх</h1>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3">
        <div>
          <label
            htmlFor="adm_email"
            className="block text-xs font-medium text-text mb-1"
          >
            И-мэйл
          </label>
          <div className="relative">
            <Mail
              className="h-4 w-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="adm_email"
              type="email"
              required
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="ink-input !pl-10 !pr-3 text-xs"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="adm_password"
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
              id="adm_password"
              type={showPassword ? "text" : "password"}
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="ink-input !pl-10 !pr-10 text-xs"
            />
            <button
              type="button"
              aria-label={showPassword ? "Нуух" : "Харуулах"}
              onClick={() => setShowPassword((p) => !p)}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-text-muted hover:text-text cursor-pointer"
            >
              {showPassword ? (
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
              htmlFor="adm_totp"
              className="block text-xs font-medium text-text mb-1"
            >
              2FA код
            </label>
            <input
              id="adm_totp"
              type="text"
              inputMode="numeric"
              maxLength={6}
              required
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value)}
              placeholder="000000"
              className="ink-input font-mono text-xs tracking-widest"
            />
          </div>
        )}

        <TurnstileWidget onToken={setTurnstileToken} />

        {error && (
          <p className="rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={loading}
          className="ink-btn-primary w-full rounded-full px-4 min-h-[42px] text-xs font-semibold disabled:opacity-50 cursor-pointer"
        >
          {loading ? "Шалгаж байна…" : "Үргэлжлүүлэх"}
        </button>
      </form>
    </div>
  );
}
