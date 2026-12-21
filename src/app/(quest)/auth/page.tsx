"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  AtSign,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogIn,
  LogOut,
  Mail,
  Phone,
  Sparkles,
  User,
  UserPlus,
} from "lucide-react";
import { useAppStore } from "@/components/AppStoreProvider";
import { CandyxenMark } from "@/components/brand/CandyxenMark";
import {
  TurnstileWidget,
  clearTurnstileSessionCache,
  verifyTurnstileClientToken,
} from "@/components/TurnstileWidget";
import { formatPoints, SITE_DOMAIN, SITE_NAME } from "@/lib/config";
import {
  AGE_GROUP_LABELS,
  LOCATION_LABELS,
  OCCUPATION_LABELS,
} from "@/lib/demographics";
import type { AgeGroup, LocationType, OccupationType } from "@/lib/types";

type AuthMode = "login" | "register" | "forgot" | "reset" | "onboarding";

function GoogleIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

export default function AuthPage() {
  const router = useRouter();
  const {
    user,
    isAuthenticated,
    isHydrated,
    isLiveSupabase,
    checkIdentityAvailability,
    registerAccount,
    signInWithIdentifier,
    signInDemoAccount,
    signInWithGoogle,
    needsOnboarding,
    completeGoogleOnboarding,
    requestPasswordReset,
    completePasswordRecovery,
    signOut,
  } = useAppStore();

  const [mode, setMode] = useState<AuthMode>("login");
  const [recoveryCheckState, setRecoveryCheckState] = useState<
    "idle" | "checking" | "valid" | "invalid"
  >("idle");
  const [resendEmailTarget, setResendEmailTarget] = useState("");
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resending, setResending] = useState(false);
  const [identifier, setIdentifier] = useState("");
  const [username, setUsername] = useState("");
  const [onbUsernameEdited, setOnbUsernameEdited] = useState(false);
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [ageGroup, setAgeGroup] = useState<AgeGroup>("18-24");
  const [occupation, setOccupation] = useState<OccupationType>("student_uni");
  const [location, setLocation] = useState<LocationType>("ulaanbaatar");
  const [referralCode, setReferralCode] = useState("");
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(
    null
  );

  useEffect(() => {
    const t = window.setTimeout(() => {
      const params = new URLSearchParams(window.location.search);
      const qMode = params.get("mode");
      if (
        qMode === "register" ||
        qMode === "forgot" ||
        qMode === "reset" ||
        qMode === "onboarding"
      ) {
        setMode(qMode);
      }
      const qErr = params.get("auth_error")?.trim();
      if (qErr) {
        setNotice({ ok: false, text: qErr });
      }
      const urlRef = params.get("ref")?.trim().toUpperCase() ?? "";
      let storedRef = "";
      try {
        storedRef =
          window.localStorage
            .getItem("daalgavar_pending_ref_v1")
            ?.trim()
            .toUpperCase() ?? "";
      } catch {
        storedRef = "";
      }
      const activeRef = /^[A-Z0-9_-]{4,24}$/.test(urlRef)
        ? urlRef
        : /^[A-Z0-9_-]{4,24}$/.test(storedRef)
          ? storedRef
          : "";
      if (activeRef) {
        setReferralCode(activeRef);
        if (urlRef) {
          setMode("register");
          try {
            window.localStorage.setItem("daalgavar_pending_ref_v1", activeRef);
          } catch {
            // Ignore storage warnings
          }
        }
      }
    }, 0);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const id = window.setTimeout(() => setResendCooldown((c) => c - 1), 1000);
    return () => window.clearTimeout(id);
  }, [resendCooldown]);

  // Guard /auth?mode=onboarding when logged out
  useEffect(() => {
    if (!isHydrated || mode !== "onboarding" || isAuthenticated) return;
    const t = window.setTimeout(() => {
      setMode("login");
      setNotice({
        ok: false,
        text: "Бүртгэлээ гүйцээхийн тулд эхлээд нэвтэрч орно уу.",
      });
      router.replace("/auth");
    }, 0);
    return () => window.clearTimeout(t);
  }, [isHydrated, isAuthenticated, mode, router]);

  // Guard /auth?mode=reset behind server-verified HttpOnly recovery-gate cookie
  useEffect(() => {
    if (!isHydrated || mode !== "reset") return;
    let active = true;
    if (!isLiveSupabase) {
      const t = window.setTimeout(() => {
        if (active) setRecoveryCheckState(isAuthenticated ? "valid" : "invalid");
      }, 0);
      return () => {
        active = false;
        window.clearTimeout(t);
      };
    }
    if (!isAuthenticated) {
      const t = window.setTimeout(() => {
        if (active) setRecoveryCheckState("invalid");
      }, 0);
      return () => {
        active = false;
        window.clearTimeout(t);
      };
    }
    fetch("/api/auth/reset-complete", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
    })
      .then((r) => r.json().catch(() => ({ hasRecoverySession: false })))
      .then((d: { hasRecoverySession?: boolean }) => {
        if (!active) return;
        setRecoveryCheckState(d.hasRecoverySession ? "valid" : "invalid");
      })
      .catch(() => {
        if (!active) return;
        setRecoveryCheckState("invalid");
      });
    return () => {
      active = false;
    };
  }, [isHydrated, isAuthenticated, isLiveSupabase, mode]);

  const handleResendVerification = async (targetEmail: string) => {
    if (!targetEmail || resendCooldown > 0 || resending) return;
    setResending(true);
    try {
      const resp = await fetch("/api/auth/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: targetEmail,
          turnstileToken: turnstileToken || undefined,
        }),
      });
      if (resp.status === 400 || resp.status === 403) {
        clearTurnstileSessionCache();
      }
      const json = (await resp.json()) as {
        ok?: boolean;
        message?: string;
        error?: string;
      };
      setNotice({
        ok: Boolean(json.ok),
        text: json.ok
          ? (json.message ?? "Баталгаажуулах холбоос дахин илгээгдлээ.")
          : (json.error ?? "Дахин илгээж чадсангүй."),
      });
      if (json.ok) setResendCooldown(60);
    } catch {
      setNotice({ ok: false, text: "Сүлжээний алдаа гарлаа." });
    } finally {
      setResending(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);

    if (mode === "reset") {
      if (password !== confirmPassword) {
        setNotice({ ok: false, text: "Давтсан нууц үг таарахгүй байна." });
        return;
      }
      setSubmitting(true);
      const res = await completePasswordRecovery(password);
      setSubmitting(false);
      setNotice({ ok: res.ok, text: res.message });
      if (res.ok) {
        setPassword("");
        setConfirmPassword("");
        router.push("/");
      }
      return;
    }

    if (mode === "forgot") {
      if (!isLiveSupabase && password !== confirmPassword) {
        setNotice({ ok: false, text: "Давтсан нууц үг таарахгүй байна." });
        return;
      }
      const guard = await verifyTurnstileClientToken(turnstileToken);
      if (!guard.ok) {
        setNotice({ ok: false, text: guard.message ?? "Бот шалгалт амжилтгүй." });
        return;
      }
      setSubmitting(true);
      const res = await requestPasswordReset(email, password);
      setSubmitting(false);
      setNotice({ ok: res.ok, text: res.message });
      if (res.ok && isLiveSupabase) {
        setResendCooldown(60);
      }
      if (res.ok && !isLiveSupabase) {
        setPassword("");
        setConfirmPassword("");
        setMode("login");
      }
      return;
    }

    if (mode === "register") {
      if (password !== confirmPassword) {
        setNotice({ ok: false, text: "Давтсан нууц үг таарахгүй байна." });
        return;
      }
      if (!acceptedTerms) {
        setNotice({
          ok: false,
          text: "Үйлчилгээний нөхцөл болон Нууцлалын бодлогыг зөвшөөрнө үү.",
        });
        return;
      }
      const guard = await verifyTurnstileClientToken(turnstileToken);
      if (!guard.ok) {
        setNotice({ ok: false, text: guard.message ?? "Бот шалгалт амжилтгүй." });
        return;
      }
      setSubmitting(true);
      const res = await registerAccount({
        username,
        displayName: username,
        email,
        phone,
        password,
        ageGroup,
        occupation,
        location,
        referralCode,
        acceptedTerms,
        turnstileToken,
      });
      setSubmitting(false);
      setNotice({ ok: res.ok, text: res.message });
      if (res.ok && res.message.includes("баталгаажуулах холбоос")) {
        setResendEmailTarget(email.trim().toLowerCase());
        setResendCooldown(60);
      } else if (res.ok) {
        router.push("/");
      }
      return;
    }

    setSubmitting(true);
    const res = await signInWithIdentifier(identifier, password);
    setSubmitting(false);
    setNotice({ ok: res.ok, text: res.message });
    if (res.ok) {
      setResendEmailTarget("");
      router.push("/");
    } else if (res.code === "EMAIL_NOT_CONFIRMED") {
      const target =
        res.email ||
        (identifier.trim().includes("@")
          ? identifier.trim().toLowerCase()
          : "");
      if (target) setResendEmailTarget(target);
    }
  };

  const suggestedOnbUsername = (() => {
    const raw = (user.username || user.email.split("@")[0] || "")
      .toLowerCase()
      .replace(/[^a-z0-9_.-]/g, "_")
      .slice(0, 24);
    return raw.length >= 3 ? raw : "";
  })();
  const effectiveOnbUsername = onbUsernameEdited
    ? username
    : username || suggestedOnbUsername;

  const handleOnboardingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    if (password !== confirmPassword) {
      setNotice({ ok: false, text: "Давтсан нууц үг таарахгүй байна." });
      return;
    }
    if (!acceptedTerms) {
      setNotice({
        ok: false,
        text: "Үйлчилгээний нөхцөл болон Нууцлалын бодлогыг зөвшөөрнө үү.",
      });
      return;
    }
    setSubmitting(true);
    const res = await completeGoogleOnboarding({
      username: effectiveOnbUsername,
      password,
      phone,
      ageGroup,
      occupation,
      location,
      referralCode: referralCode || undefined,
      acceptedTerms,
    });
    setSubmitting(false);
    setNotice({ ok: res.ok, text: res.message });
    if (res.ok) {
      router.push("/");
    }
  };

  if (isAuthenticated && needsOnboarding) {
    return (
      <div className="mx-auto max-w-md space-y-5">
        <div className="text-center space-y-2">
          <div className="inline-flex items-center gap-2 rounded-full border border-border bg-surface px-3.5 py-1.5">
            <GoogleIcon className="h-4 w-4 shrink-0" />
            <span className="font-mono text-xs font-semibold text-text truncate max-w-[260px]">
              {user.email}
            </span>
          </div>
          <h1 className="font-display text-xl sm:text-2xl font-extrabold tracking-tight text-text">
            Бүртгэлээ гүйцээх
          </h1>
          <p className="text-xs text-text-muted leading-relaxed">
            Google хаягаар анх удаа нэвтэрсэн тул доорх мэдээллийг бөглөж,
            үйлчилгээний нөхцөлийг зөвшөөрснөөр үргэлжлүүлнэ.
          </p>
        </div>

        <div className="ink-card p-5 sm:p-6 space-y-4">
          <form onSubmit={handleOnboardingSubmit} className="space-y-3.5">
            <div>
              <label
                htmlFor="onb_username"
                className="block text-xs font-semibold text-text mb-1"
              >
                Нэвтрэх нэр
              </label>
              <div className="relative">
                <AtSign
                  className="h-4 w-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="onb_username"
                  type="text"
                  required
                  minLength={3}
                  maxLength={24}
                  autoComplete="username"
                  value={effectiveOnbUsername}
                  onChange={(e) => {
                    setOnbUsernameEdited(true);
                    setUsername(e.target.value);
                  }}
                  placeholder="example_name"
                  className="min-h-[44px] w-full rounded-xl border border-border bg-surface-2 pl-9 pr-3 py-2 text-sm text-text font-mono"
                />
              </div>
              <p className="mt-1 text-[11px] text-text-subtle">
                3–24 тэмдэгт (латин үсэг, тоо, _, ., -)
              </p>
            </div>

            <div>
              <label
                htmlFor="onb_phone"
                className="block text-xs font-semibold text-text mb-1"
              >
                Утасны дугаар (8 орон)
              </label>
              <div className="relative">
                <Phone
                  className="h-4 w-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="onb_phone"
                  type="tel"
                  inputMode="numeric"
                  required
                  maxLength={12}
                  autoComplete="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="99118822"
                  className="min-h-[44px] w-full rounded-xl border border-border bg-surface-2 pl-9 pr-3 py-2 text-sm text-text font-mono"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="onb_password"
                className="block text-xs font-semibold text-text mb-1"
              >
                Нууц үг (8+ тэмдэгт)
              </label>
              <div className="relative">
                <Lock
                  className="h-4 w-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="onb_password"
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="min-h-[44px] w-full rounded-xl border border-border bg-surface-2 pl-9 pr-11 py-2 text-sm text-text"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Нууц үг нуух" : "Нууц үг харуулах"}
                  className="inline-flex h-11 w-11 sm:h-8 sm:w-8 items-center justify-center rounded-lg absolute right-0.5 sm:right-1.5 top-1/2 -translate-y-1/2 text-text-muted hover:text-text cursor-pointer"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="onb_confirm_password"
                className="block text-xs font-semibold text-text mb-1"
              >
                Нууц үг давтах
              </label>
              <div className="relative">
                <KeyRound
                  className="h-4 w-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="onb_confirm_password"
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  className="min-h-[44px] w-full rounded-xl border border-border bg-surface-2 pl-9 pr-3 py-2 text-sm text-text"
                />
              </div>
            </div>

            <div className="rounded-xl border border-border bg-surface-2 p-3.5 space-y-2.5">
              <div>
                <p className="text-xs font-bold text-text">
                  Судалгааны ангиллын мэдээлэл
                </p>
                <p className="text-[11px] text-text-muted">
                  Танд тохирсон судалгааг харуулахад ашиглана.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <label
                    htmlFor="onb_age"
                    className="block text-[11px] font-semibold text-text mb-1"
                  >
                    Насны бүлэг
                  </label>
                  <select
                    id="onb_age"
                    value={ageGroup}
                    onChange={(e) => setAgeGroup(e.target.value as AgeGroup)}
                    className="min-h-[38px] w-full rounded-xl border border-border bg-surface px-2.5 py-1.5 text-xs text-text"
                  >
                    {(Object.keys(AGE_GROUP_LABELS) as AgeGroup[]).map((k) => (
                      <option key={k} value={k}>
                        {AGE_GROUP_LABELS[k]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="onb_occupation"
                    className="block text-[11px] font-semibold text-text mb-1"
                  >
                    Ажил / Сургалт
                  </label>
                  <select
                    id="onb_occupation"
                    value={occupation}
                    onChange={(e) =>
                      setOccupation(e.target.value as OccupationType)
                    }
                    className="min-h-[38px] w-full rounded-xl border border-border bg-surface px-2.5 py-1.5 text-xs text-text"
                  >
                    {(Object.keys(OCCUPATION_LABELS) as OccupationType[]).map(
                      (k) => (
                        <option key={k} value={k}>
                          {OCCUPATION_LABELS[k]}
                        </option>
                      )
                    )}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="onb_location"
                    className="block text-[11px] font-semibold text-text mb-1"
                  >
                    Байршил
                  </label>
                  <select
                    id="onb_location"
                    value={location}
                    onChange={(e) => setLocation(e.target.value as LocationType)}
                    className="min-h-[38px] w-full rounded-xl border border-border bg-surface px-2.5 py-1.5 text-xs text-text"
                  >
                    {(Object.keys(LOCATION_LABELS) as LocationType[]).map(
                      (k) => (
                        <option key={k} value={k}>
                          {LOCATION_LABELS[k]}
                        </option>
                      )
                    )}
                  </select>
                </div>
              </div>
            </div>

            {referralCode && (
              <div className="flex items-center justify-between rounded-xl border border-accent-border bg-accent-soft px-3.5 py-2.5 text-xs">
                <span className="text-text-muted">Урилгын код:</span>
                <code className="font-mono font-bold text-accent-text">
                  {referralCode}
                </code>
              </div>
            )}

            <label
              htmlFor="onb_accept_terms"
              className="flex items-start gap-2.5 text-[11px] text-text-muted cursor-pointer"
            >
              <input
                id="onb_accept_terms"
                type="checkbox"
                checked={acceptedTerms}
                onChange={(e) => setAcceptedTerms(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-accent shrink-0"
              />
              <span>
                <Link
                  href="/terms"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-accent-text font-semibold underline"
                >
                  Үйлчилгээний нөхцөл
                </Link>{" "}
                болон{" "}
                <Link
                  href="/privacy"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-accent-text font-semibold underline"
                >
                  Нууцлалын бодлого
                </Link>
                -ыг уншиж, 18+ настай (эсвэл 13–17 настай ба эцэг эхийн
                зөвшөөрөлтэй) гэдгээ батлан зөвшөөрч байна.
              </span>
            </label>

            {notice && (
              <div
                role="status"
                aria-live="polite"
                className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
                  notice.ok
                    ? "border-good/35 bg-good/12 text-good"
                    : "border-danger/35 bg-danger/12 text-danger"
                }`}
              >
                {notice.text}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="ink-btn-primary min-h-[44px] w-full rounded-lg px-4 py-2.5 text-xs font-bold disabled:opacity-50 cursor-pointer"
            >
              {submitting ? "Хадгалж байна…" : "Бүртгэл дуусгах"}
            </button>
          </form>

          <button
            type="button"
            onClick={() => void signOut()}
            className="ink-btn-secondary min-h-[40px] w-full gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-text-muted hover:border-danger/50 hover:text-danger cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Өөр хаягаар нэвтрэх (Гарах)</span>
          </button>
        </div>
      </div>
    );
  }

  if (
    mode === "reset" &&
    isHydrated &&
    (recoveryCheckState === "checking" || recoveryCheckState === "idle")
  ) {
    return (
      <div className="ink-card mx-auto max-w-md p-6 sm:p-7 text-center space-y-3">
        <p className="text-xs font-semibold text-text-muted">
          Сэргээх холбоос шалгаж байна…
        </p>
      </div>
    );
  }

  if (
    mode === "reset" &&
    isHydrated &&
    (!isAuthenticated || recoveryCheckState === "invalid")
  ) {
    return (
      <div className="ink-card mx-auto max-w-md p-6 sm:p-7 space-y-4 text-center">
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-danger/30 bg-danger/10 text-danger">
          <Lock className="h-6 w-6" aria-hidden="true" />
        </span>
        <div className="space-y-1.5">
          <h1 className="font-display text-lg font-extrabold text-text">
            Сэргээх холбоос хүчингүй байна
          </h1>
          <p className="text-xs text-text-muted leading-relaxed">
            Нууц үг сэргээх хүчинтэй холбоос олдсонгүй эсвэл хугацаа нь дууссан
            байна. И-мэйлээр дахин сэргээх хүсэлт илгээнэ үү.
          </p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2.5 justify-center pt-1">
          <button
            type="button"
            onClick={() => {
              setMode("forgot");
              setNotice(null);
              router.replace("/auth?mode=forgot");
            }}
            className="ink-btn-primary min-h-[44px] rounded-lg px-5 py-2.5 text-xs font-semibold cursor-pointer"
          >
            Дахин сэргээх хүсэлт илгээх
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("login");
              setNotice(null);
              router.replace("/auth");
            }}
            className="ink-btn-secondary min-h-[44px] rounded-lg px-5 py-2.5 text-xs font-semibold cursor-pointer"
          >
            Нэвтрэх хуудас
          </button>
        </div>
      </div>
    );
  }

  if (isAuthenticated && mode !== "reset") {
    return (
      <div className="ink-card mx-auto max-w-md p-6 sm:p-7 space-y-5 text-center">
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-border-strong bg-surface-2 text-text">
          <User className="h-6 w-6" aria-hidden="true" />
        </span>
        <div className="space-y-1.5">
          <h1 className="font-display text-lg font-extrabold text-text">
            Та нэвтэрсэн байна ({user.displayName})
          </h1>
          <p className="text-xs text-text-muted tabular-nums">
            @{user.username} · {user.email || "Туршилтын бүртгэл"} ·{" "}
            <strong className="font-mono text-accent-text">
              {user.hidePoints ? "••••" : formatPoints(user.pointsBalance)} оноо
            </strong>
          </p>
          {referralCode && (
            <p className="text-[11px] text-accent-text pt-1">
              Урилгын холбоосоор ({referralCode}) шинэ бүртгэл үүсгэхийн тулд
              эхлээд одоогийн бүртгэлээсээ гарна уу.
            </p>
          )}
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5 justify-center pt-1">
          <Link
            href="/"
            className="ink-btn-primary min-h-[44px] rounded-lg px-5 py-2.5 text-xs font-semibold gap-1.5"
          >
            <span>Нүүр хуудас руу орох</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
          <button
            type="button"
            onClick={() => void signOut()}
            className="ink-btn-secondary min-h-[44px] rounded-lg px-5 py-2.5 text-xs font-semibold gap-1.5 text-text-muted hover:border-danger/50 hover:text-danger cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Бүртгэлээс гарах</span>
          </button>
        </div>
      </div>
    );
  }

  const usernameAvailability =
    isHydrated && mode === "register"
      ? checkIdentityAvailability("username", username)
      : { available: true };
  const emailAvailability =
    isHydrated && mode === "register"
      ? checkIdentityAvailability("email", email)
      : { available: true };
  const phoneAvailability =
    isHydrated && mode === "register"
      ? checkIdentityAvailability("phone", phone)
      : { available: true };

  return (
    <div className="mx-auto max-w-md space-y-5">
      <div className="text-center space-y-2">
        <div className="inline-flex items-center gap-2 rounded-full border border-border bg-surface px-3.5 py-1.5">
          <CandyxenMark className="h-5 w-auto shrink-0" />
          <span className="font-mono text-xs font-semibold text-text">
            <span translate="no">{SITE_NAME}</span>
            <span className="text-text-subtle"> · </span>
            <span className="text-accent-text">{SITE_DOMAIN}</span>
          </span>
        </div>
        <h1 className="font-display text-xl sm:text-2xl font-extrabold tracking-tight text-text">
          {mode === "register"
            ? "Шинэ бүртгэл үүсгэх"
            : mode === "forgot"
              ? "Нууц үг сэргээх"
              : mode === "reset"
                ? "Шинэ нууц үг тохируулах"
                : "Системд нэвтрэх"}
        </h1>
        <p className="text-xs text-text-muted">
          Судалгаа, даалгавар биелүүлээд оноогоо шагнал болгож аваарай.
        </p>
      </div>

      <div className="ink-card p-5 sm:p-6 space-y-4">
        {mode === "forgot" || mode === "reset" ? (
          <button
            type="button"
            onClick={() => {
              setMode("login");
              setNotice(null);
            }}
            className="inline-flex min-h-[36px] items-center gap-1.5 text-xs font-semibold text-text-muted hover:text-text cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Нэвтрэх цонх руу буцах
          </button>
        ) : (
          <div className="grid grid-cols-2 rounded-xl border border-border bg-surface-2 p-1 gap-1">
            <button
              type="button"
              aria-pressed={mode === "login"}
              onClick={() => {
                setMode("login");
                setNotice(null);
              }}
              className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition-colors cursor-pointer ${
                mode === "login"
                  ? "bg-accent text-accent-fg shadow-xs"
                  : "text-text-muted hover:text-text"
              }`}
            >
              <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Нэвтрэх</span>
            </button>
            <button
              type="button"
              aria-pressed={mode === "register"}
              onClick={() => {
                setMode("register");
                setNotice(null);
              }}
              className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition-colors cursor-pointer ${
                mode === "register"
                  ? "bg-accent text-accent-fg shadow-xs"
                  : "text-text-muted hover:text-text"
              }`}
            >
              <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Бүртгүүлэх</span>
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {mode === "login" && (
            <div>
              <label
                htmlFor="auth_identifier"
                className="block text-xs font-semibold text-text mb-1"
              >
                Нэвтрэх нэр эсвэл И-мэйл хаяг
              </label>
              <div className="relative">
                <AtSign
                  className="h-4 w-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="auth_identifier"
                  type="text"
                  required
                  spellCheck={false}
                  autoComplete="username"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="Жишээ: bat_erdene эсвэл name@gmail.com…"
                  className="min-h-[44px] w-full rounded-xl border border-border bg-surface-2 pl-9 pr-3 py-2 text-sm text-text"
                />
              </div>
            </div>
          )}

          {mode === "register" && (
            <div>
              <label
                htmlFor="auth_username"
                className="block text-xs font-semibold text-text mb-1"
              >
                Нэвтрэх нэр (a-z, 0-9, _, ., -)
              </label>
              <div className="relative">
                <AtSign
                  className="h-4 w-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="auth_username"
                  type="text"
                  required
                  spellCheck={false}
                  minLength={3}
                  maxLength={24}
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Жишээ: tuguldur_mn…"
                  className="min-h-[44px] w-full rounded-xl border border-border bg-surface-2 pl-9 pr-3 py-2 text-sm text-text"
                />
              </div>
              {!usernameAvailability.available && usernameAvailability.reason ? (
                <p className="mt-1 text-[11px] font-medium text-danger">
                  {usernameAvailability.reason}
                </p>
              ) : (
                <p className="mt-1 text-[11px] text-text-muted">
                  Нэвтрэх нэр давхцахгүй (a-z, 0-9, _, ., -).
                </p>
              )}
            </div>
          )}

          {(mode === "register" || mode === "forgot") && (
            <div>
              <label
                htmlFor="auth_email"
                className="block text-xs font-semibold text-text mb-1"
              >
                И-мэйл хаяг
              </label>
              <div className="relative">
                <Mail
                  className="h-4 w-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="auth_email"
                  type="email"
                  required
                  spellCheck={false}
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="example@gmail.com…"
                  className="min-h-[44px] w-full rounded-xl border border-border bg-surface-2 pl-9 pr-3 py-2 text-sm text-text"
                />
              </div>
              {mode === "register" &&
                !emailAvailability.available &&
                emailAvailability.reason && (
                  <p className="mt-1 text-[11px] font-medium text-danger">
                    {emailAvailability.reason}
                  </p>
                )}
              {mode === "register" && emailAvailability.available && (
                <p className="mt-1 text-[11px] text-text-muted">
                  1 хэрэглэгч зөвхөн 1 и-мэйл хаягаар бүртгүүлнэ.
                </p>
              )}
            </div>
          )}

          {mode === "register" && (
            <div>
              <label
                htmlFor="auth_phone"
                className="flex items-center gap-1.5 text-xs font-semibold text-text mb-1.5"
              >
                <Phone
                  className="h-3.5 w-3.5 text-accent-text"
                  aria-hidden="true"
                />
                Утасны дугаар (Монгол, 8 орон)
              </label>
              <input
                id="auth_phone"
                type="tel"
                inputMode="numeric"
                required
                maxLength={12}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Жишээ: 99118822"
                className="ink-input font-mono"
              />
              {!phoneAvailability.available && phoneAvailability.reason && (
                <p className="mt-1 text-[11px] font-medium text-danger">
                  {phoneAvailability.reason}
                </p>
              )}
              {phoneAvailability.available && (
                <p className="mt-1 text-[11px] text-text-muted">
                  1 утасны дугаар зөвхөн 1 бүртгэлд ашиглагдана.
                </p>
              )}
            </div>
          )}

          {(mode !== "forgot" || !isLiveSupabase) && (
            <div>
              <div className="flex items-center justify-between mb-1">
                <label
                  htmlFor="auth_password"
                  className="block text-xs font-semibold text-text"
                >
                  {mode === "forgot" || mode === "reset"
                    ? "Шинэ нууц үг (8+ тэмдэгт)"
                    : mode === "register"
                      ? "Нууц үг (хамгийн багадаа 8 тэмдэгт)"
                      : "Нууц үг"}
                </label>
                {mode === "login" && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode("forgot");
                      setNotice(null);
                    }}
                    className="text-[11px] font-semibold text-accent-text hover:underline cursor-pointer"
                  >
                    Нууц үгээ мартсан уу?
                  </button>
                )}
              </div>
              <div className="relative">
                <Lock
                  className="h-4 w-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="auth_password"
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={mode === "login" ? 1 : 8}
                  autoComplete={
                    mode === "login" ? "current-password" : "new-password"
                  }
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="min-h-[44px] w-full rounded-xl border border-border bg-surface-2 pl-9 pr-11 py-2 text-sm text-text"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Нууц үг нуух" : "Нууц үг харуулах"}
                  className="inline-flex h-11 w-11 sm:h-8 sm:w-8 items-center justify-center rounded-lg absolute right-0.5 sm:right-1.5 top-1/2 -translate-y-1/2 text-text-muted hover:text-text cursor-pointer"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>
          )}

          {(mode === "register" ||
            mode === "reset" ||
            (mode === "forgot" && !isLiveSupabase)) && (
            <div>
              <label
                htmlFor="auth_confirm_password"
                className="block text-xs font-semibold text-text mb-1"
              >
                Нууц үг давтах
              </label>
              <div className="relative">
                <KeyRound
                  className="h-4 w-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="auth_confirm_password"
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  className="min-h-[44px] w-full rounded-xl border border-border bg-surface-2 pl-9 pr-3 py-2 text-sm text-text"
                />
              </div>
            </div>
          )}

          {mode === "register" && (
            <>
              <div className="rounded-xl border border-border bg-surface-2 p-3.5 space-y-2.5">
                <div>
                  <p className="text-xs font-bold text-text">
                    Судалгааны ангиллын мэдээлэл
                  </p>
                  <p className="text-[11px] text-text-muted">
                    Танд тохирсон өндөр оноотой судалгааг нээхэд ашиглана.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <label
                      htmlFor="reg_age"
                      className="block text-[11px] font-semibold text-text mb-1"
                    >
                      Насны бүлэг
                    </label>
                    <select
                      id="reg_age"
                      value={ageGroup}
                      onChange={(e) => setAgeGroup(e.target.value as AgeGroup)}
                      className="min-h-[38px] w-full rounded-xl border border-border bg-surface px-2.5 py-1.5 text-xs text-text"
                    >
                      {(Object.keys(AGE_GROUP_LABELS) as AgeGroup[]).map((k) => (
                        <option key={k} value={k}>
                          {AGE_GROUP_LABELS[k]}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="reg_occupation"
                      className="block text-[11px] font-semibold text-text mb-1"
                    >
                      Ажил / Сургалт
                    </label>
                    <select
                      id="reg_occupation"
                      value={occupation}
                      onChange={(e) =>
                        setOccupation(e.target.value as OccupationType)
                      }
                      className="min-h-[38px] w-full rounded-xl border border-border bg-surface px-2.5 py-1.5 text-xs text-text"
                    >
                      {(Object.keys(OCCUPATION_LABELS) as OccupationType[]).map(
                        (k) => (
                          <option key={k} value={k}>
                            {OCCUPATION_LABELS[k]}
                          </option>
                        )
                      )}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="reg_location"
                      className="block text-[11px] font-semibold text-text mb-1"
                    >
                      Байршил
                    </label>
                    <select
                      id="reg_location"
                      value={location}
                      onChange={(e) =>
                        setLocation(e.target.value as LocationType)
                      }
                      className="min-h-[38px] w-full rounded-xl border border-border bg-surface px-2.5 py-1.5 text-xs text-text"
                    >
                      {(Object.keys(LOCATION_LABELS) as LocationType[]).map(
                        (k) => (
                          <option key={k} value={k}>
                            {LOCATION_LABELS[k]}
                          </option>
                        )
                      )}
                    </select>
                  </div>
                </div>
              </div>

              {referralCode && (
                <div className="flex items-center justify-between rounded-xl border border-accent-border bg-accent-soft px-3.5 py-2.5 text-xs">
                  <span className="text-text-muted">
                    Найзын урилгын холбоосоор бүртгүүлж байна:
                  </span>
                  <code className="font-mono font-bold text-accent-text">
                    {referralCode}
                  </code>
                </div>
              )}

              <label
                htmlFor="reg_accept_terms"
                className="flex items-start gap-2.5 text-[11px] text-text-muted cursor-pointer"
              >
                <input
                  id="reg_accept_terms"
                  type="checkbox"
                  checked={acceptedTerms}
                  onChange={(e) => setAcceptedTerms(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-accent shrink-0"
                />
                <span>
                  <Link
                    href="/terms"
                    className="text-accent-text font-semibold underline"
                  >
                    Үйлчилгээний нөхцөл
                  </Link>{" "}
                  болон{" "}
                  <Link
                    href="/privacy"
                    className="text-accent-text font-semibold underline"
                  >
                    Нууцлалын бодлого
                  </Link>
                  -ыг уншиж, 18+ настай (эсвэл 13–17 настай ба эцэг эхийн
                  зөвшөөрөлтэй) гэдгээ батлан зөвшөөрч байна.
                </span>
              </label>
            </>
          )}

          {(mode === "register" ||
            mode === "forgot" ||
            (mode === "login" && Boolean(resendEmailTarget))) && (
            <TurnstileWidget onToken={setTurnstileToken} />
          )}

          {notice && (
            <div
              role="status"
              aria-live="polite"
              className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold space-y-2 ${
                notice.ok
                  ? "border-good/35 bg-good/12 text-good"
                  : "border-danger/35 bg-danger/12 text-danger"
              }`}
            >
              <p>{notice.text}</p>
              {(mode === "register" || mode === "login") &&
                resendEmailTarget &&
                isLiveSupabase && (
                  <button
                    type="button"
                    disabled={resendCooldown > 0 || resending}
                    onClick={() => void handleResendVerification(resendEmailTarget)}
                    className="underline font-bold disabled:opacity-50 cursor-pointer"
                  >
                    {resendCooldown > 0
                      ? `Баталгаажуулах и-мэйл дахин илгээх (${resendCooldown}с)`
                      : resending
                        ? "Илгээж байна…"
                        : "Баталгаажуулах и-мэйл дахин илгээх"}
                  </button>
                )}
            </div>
          )}

          <button
            type="submit"
            disabled={
              submitting ||
              (mode === "forgot" && isLiveSupabase && resendCooldown > 0)
            }
            className="ink-btn-primary min-h-[44px] w-full rounded-lg px-4 py-2.5 text-xs font-bold disabled:opacity-50 cursor-pointer"
          >
            {submitting
              ? "Түр хүлээнэ үү…"
              : mode === "register"
                ? "Бүртгүүлэх"
                : mode === "forgot"
                  ? isLiveSupabase
                    ? resendCooldown > 0
                      ? `Дахин илгээх (${resendCooldown}с)`
                      : "Сэргээх холбоос илгээх"
                    : "Нууц үг шинэчлэх"
                  : mode === "reset"
                    ? "Шинэ нууц үг хадгалах"
                    : "Нэвтрэх"}
          </button>
        </form>

        {mode !== "forgot" && mode !== "reset" && (
          <>
            <div className="relative py-1">
              <div className="absolute inset-0 flex items-center">
                <span className="w-full border-t border-border" />
              </div>
              <div className="relative flex justify-center text-[11px] uppercase">
                <span className="bg-surface px-2.5 text-text-muted">Эсвэл</span>
              </div>
            </div>

            {isLiveSupabase ? (
              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={async () => {
                    const res = await signInWithGoogle();
                    if (!res.ok) setNotice({ ok: false, text: res.message });
                  }}
                  className="ink-btn-secondary min-h-[44px] w-full gap-2 rounded-lg px-4 py-2.5 text-xs font-bold cursor-pointer"
                >
                  <GoogleIcon className="h-4 w-4 shrink-0" />
                  <span>Google хаягаар үргэлжлүүлэх</span>
                </button>
                <p className="text-center text-[11px] text-text-subtle">
                  Анх удаа Google-ээр бүртгүүлж байгаа бол дараагийн алхамд
                  мэдээллээ бөглөж, нөхцөлийг зөвшөөрнө.
                </p>
              </div>
            ) : (
              <button
                type="button"
                onClick={async () => {
                  const res = await signInDemoAccount();
                  setNotice({ ok: res.ok, text: res.message });
                  if (res.ok) router.push("/");
                }}
                className="ink-btn-secondary min-h-[44px] w-full gap-2 rounded-lg px-4 py-2.5 text-xs font-bold cursor-pointer"
              >
                <Sparkles
                  className="h-3.5 w-3.5 text-accent-text"
                  aria-hidden="true"
                />
                <span>Туршилтын бүртгэлээр шууд орох (Бат-Эрдэнэ)</span>
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
