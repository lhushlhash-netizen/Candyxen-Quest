"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AtSign,
  Banknote,
  BarChart3,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  LogIn,
  LogOut,
  Mail,
  Phone,
  Shield,
  Trash2,
  User,
} from "lucide-react";
import { useAppStore } from "@/components/AppStoreProvider";
import { PwaInstallCard } from "@/components/PwaInstallCard";
import {
  BANK_OPTIONS,
  type CommercialBankCode,
  formatIbanDisplay,
  getBankLabel,
} from "@/lib/banks";
import { formatPoints } from "@/lib/config";
import {
  AGE_GROUP_LABELS,
  LOCATION_LABELS,
  OCCUPATION_LABELS,
} from "@/lib/demographics";
import { getRankInfo } from "@/lib/ranks";
import type { AgeGroup, LocationType, OccupationType } from "@/lib/types";

export default function ProfilePage() {
  const router = useRouter();
  const {
    user,
    visibleDisplayName,
    isAuthenticated,
    isHydrated,
    checkIdentityAvailability,
    updateProfileSettings,
    updateSavedBankAccount,
    updateAccountCredentials,
    deleteMyAccount,
    toggleHidePoints,
    signOut,
  } = useAppStore();

  const [nameDraft, setNameDraft] = useState(user.displayName);
  const [ageDraftOverride, setAgeDraftOverride] = useState<AgeGroup | null>(
    null
  );
  const [occDraftOverride, setOccDraftOverride] =
    useState<OccupationType | null>(null);
  const [locDraftOverride, setLocDraftOverride] = useState<LocationType | null>(
    null
  );
  const ageDraft: AgeGroup = ageDraftOverride ?? user.ageGroup ?? "18-24";
  const occDraft: OccupationType =
    occDraftOverride ?? user.occupation ?? "student_uni";
  const locDraft: LocationType =
    locDraftOverride ?? user.location ?? "ulaanbaatar";
  const [demoSaving, setDemoSaving] = useState(false);
  const [usernameDraft, setUsernameDraft] = useState(user.username);
  const [emailDraft, setEmailDraft] = useState(user.email);
  const [phoneDraft, setPhoneDraft] = useState(user.phone || "");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(
    null
  );
  const [securityNotice, setSecurityNotice] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [bankCodeDraft, setBankCodeDraft] = useState<CommercialBankCode>(
    user.savedBankAccount?.bankCode ?? "KHAN"
  );
  const [bankAccountDraft, setBankAccountDraft] = useState(
    user.savedBankAccount?.accountNumber ?? ""
  );
  const [bankHolderDraft, setBankHolderDraft] = useState(
    user.savedBankAccount?.holderName ?? ""
  );
  const [bankSaving, setBankSaving] = useState(false);
  const [bankNotice, setBankNotice] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setNameDraft(user.displayName);
      setUsernameDraft(user.username);
      setEmailDraft(user.email);
      setPhoneDraft(user.phone || "");
      if (user.savedBankAccount) {
        setBankCodeDraft(user.savedBankAccount.bankCode);
        setBankAccountDraft(user.savedBankAccount.accountNumber);
        setBankHolderDraft(user.savedBankAccount.holderName);
      }
    }, 0);
    return () => window.clearTimeout(t);
  }, [
    user.displayName,
    user.username,
    user.email,
    user.phone,
    user.savedBankAccount,
  ]);

  const rank = getRankInfo(user.hiddenRankScore);
  const usernameAvailability = isHydrated
    ? checkIdentityAvailability("username", usernameDraft)
    : { available: true };
  const emailAvailability = isHydrated
    ? checkIdentityAvailability("email", emailDraft)
    : { available: true };
  const phoneAvailability = isHydrated
    ? checkIdentityAvailability("phone", phoneDraft)
    : { available: true };

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await updateProfileSettings({ displayName: nameDraft });
    setNotice({ ok: res.ok, text: res.message });
  };

  const handleSaveDemographics = async (e: React.FormEvent) => {
    e.preventDefault();
    setDemoSaving(true);
    const res = await updateProfileSettings({
      ageGroup: ageDraft,
      occupation: occDraft,
      location: locDraft,
    });
    setDemoSaving(false);
    if (res.ok) {
      setAgeDraftOverride(null);
      setOccDraftOverride(null);
      setLocDraftOverride(null);
    }
    setNotice({ ok: res.ok, text: res.message });
  };

  const handleSaveCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    setSecurityNotice(null);
    if (newPassword && newPassword !== confirmNewPassword) {
      setSecurityNotice({
        ok: false,
        text: "Давтсан шинэ нууц үг таарахгүй байна.",
      });
      return;
    }
    const res = await updateAccountCredentials({
      currentPassword,
      newUsername: usernameDraft,
      newEmail: emailDraft,
      newPhone: phoneDraft,
      newPassword: newPassword || undefined,
    });
    setSecurityNotice({ ok: res.ok, text: res.message });
    if (res.ok) {
      setCurrentPassword("");
      setNewPassword("");
      setConfirmNewPassword("");
    }
  };

  const handleSaveBank = async (e: React.FormEvent) => {
    e.preventDefault();
    setBankSaving(true);
    setBankNotice(null);
    const res = await updateSavedBankAccount({
      bankCode: bankCodeDraft,
      accountNumber: bankAccountDraft,
      holderName: bankHolderDraft,
    });
    setBankSaving(false);
    setBankNotice({ ok: res.ok, text: res.message });
  };

  if (!isAuthenticated) {
    return (
      <div className="ink-card mx-auto max-w-md p-6 text-center space-y-4">
        <User
          className="mx-auto h-10 w-10 text-accent-text"
          aria-hidden="true"
        />
        <h1 className="font-display text-lg font-bold text-text">
          Профайл руу орох
        </h1>
        <p className="text-xs text-text-muted leading-relaxed">
          Хувийн мэдээлэл болон нууцлалын тохиргоог удирдахын тулд бүртгэлдээ
          нэвтэрнэ үү.
        </p>
        <Link
          href="/auth"
          className="ink-btn-primary min-h-[42px] rounded-lg px-5 py-2.5 text-xs font-semibold gap-1.5"
        >
          <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
          Нэвтрэх / Бүртгүүлэх
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-text">
            Профайл ба Нууцлал
          </h1>
          <p className="text-sm text-text-muted mt-1">
            Та өөрийн нэр болон онооны үлдэгдлийг бусдаас нуух эсэхээ энд
            тохируулна уу.
          </p>
        </div>
        <Link
          href="/advertise/manage"
          className="ink-btn-secondary min-h-[36px] rounded-full px-3.5 text-xs font-semibold gap-1.5"
        >
          <BarChart3 className="h-3.5 w-3.5 text-accent-text" aria-hidden="true" />
          <span>Захиалагчийн самбар →</span>
        </Link>
      </div>

      {notice && (
        <div
          role="status"
          aria-live="polite"
          className={`rounded-xl border px-4 py-3 text-xs font-semibold ${
            notice.ok
              ? "border-good/35 bg-good/12 text-good"
              : "border-danger/35 bg-danger/12 text-danger"
          }`}
        >
          {notice.text}
        </div>
      )}

      <section className="ink-card p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl border border-border-strong bg-surface-2 text-text shrink-0">
              <User className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <p className="text-sm font-extrabold text-text">
                Харагдах нэр: {visibleDisplayName}
              </p>
              <p className="text-xs font-medium tabular-nums text-text-muted">
                Үлдэгдэл:{" "}
                {user.hidePoints
                  ? "•••• оноо (Нуусан)"
                  : `${formatPoints(user.pointsBalance)} оноо`}
              </p>
            </div>
          </div>

          <span
            className={`rounded-md border px-3 py-1 text-xs font-bold ${rank.badgeClass}`}
          >
            {rank.name}
            {rank.bonusPercent > 0 ? ` · +${rank.bonusPercent}%` : ""}
          </span>
        </div>

        <form onSubmit={handleSaveName} className="space-y-1.5">
          <label
            htmlFor="profile_display_name"
            className="block text-xs font-semibold text-text"
          >
            Харагдах нэр / Хоч нэр (өөрчилж болно)
          </label>
          <div className="flex gap-2">
            <input
              id="profile_display_name"
              type="text"
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              placeholder="Харагдах нэр"
              className="ink-input flex-1"
            />
            <button
              type="submit"
              className="ink-btn-primary min-h-[42px] rounded-xl px-5 py-2 text-xs font-bold cursor-pointer shrink-0"
            >
              Хадгалах
            </button>
          </div>
        </form>

        <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface-2 p-3.5">
          <div>
            <p className="text-sm font-bold text-text">Нэрээ нууцлах</p>
            <p className="text-xs text-text-muted">
              Асаавал таны жинхэнэ нэр харагдахгүй, бүх хэсэгт зөвхөн эхний
              үсгээр нуусан нэр («Б***») харагдана.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={user.hideName}
            onClick={async () => {
              const res = await updateProfileSettings({
                hideName: !user.hideName,
              });
              setNotice({ ok: res.ok, text: res.message });
            }}
            className={`min-h-[38px] rounded-lg px-4 py-1.5 text-xs font-bold transition-colors cursor-pointer shrink-0 ${
              user.hideName
                ? "bg-accent text-accent-fg"
                : "border border-border bg-surface text-text"
            }`}
          >
            {user.hideName ? "Нуусан" : "Ил харагдах"}
          </button>
        </div>

        <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface-2 p-3.5">
          <div>
            <p className="text-sm font-bold text-text">Оноогоо нуух</p>
            <p className="text-xs text-text-muted">
              Дэлгэц хажуугаас харах хүмүүсээс таны онооны үлдэгдлийг{" "}
              <code>••••</code> болгож нууна.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={user.hidePoints}
            onClick={toggleHidePoints}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-bold transition-colors cursor-pointer shrink-0 ${
              user.hidePoints
                ? "bg-accent text-accent-fg"
                : "border border-border bg-surface text-text"
            }`}
          >
            {user.hidePoints ? (
              <>
                <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                Нуусан
              </>
            ) : (
              <>
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                Харагдах
              </>
            )}
          </button>
        </div>
      </section>

      <section className="ink-card p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-text">
              Судалгааны ангиллын мэдээлэл
            </h2>
            <p className="text-xs text-text-muted mt-0.5">
              Өндөр оноотой зорилтот судалгаануудыг нээхэд ашиглагдана (30 хоногт 1 удаа өөрчлөх боломжтой).
            </p>
          </div>
        </div>

        <form onSubmit={handleSaveDemographics} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label
                htmlFor="profile_age_group"
                className="block text-xs font-semibold text-text mb-1"
              >
                Насны бүлэг
              </label>
              <select
                id="profile_age_group"
                value={ageDraft}
                onChange={(e) => setAgeDraftOverride(e.target.value as AgeGroup)}
                className="min-h-[42px] w-full rounded-xl border border-border bg-surface-2 px-3 py-2 text-xs text-text"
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
                htmlFor="profile_occupation"
                className="block text-xs font-semibold text-text mb-1"
              >
                Ажил / Сургалт
              </label>
              <select
                id="profile_occupation"
                value={occDraft}
                onChange={(e) =>
                  setOccDraftOverride(e.target.value as OccupationType)
                }
                className="min-h-[42px] w-full rounded-xl border border-border bg-surface-2 px-3 py-2 text-xs text-text"
              >
                {(Object.keys(OCCUPATION_LABELS) as OccupationType[]).map((k) => (
                  <option key={k} value={k}>
                    {OCCUPATION_LABELS[k]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="profile_location"
                className="block text-xs font-semibold text-text mb-1"
              >
                Байршил
              </label>
              <select
                id="profile_location"
                value={locDraft}
                onChange={(e) =>
                  setLocDraftOverride(e.target.value as LocationType)
                }
                className="min-h-[42px] w-full rounded-xl border border-border bg-surface-2 px-3 py-2 text-xs text-text"
              >
                {(Object.keys(LOCATION_LABELS) as LocationType[]).map((k) => (
                  <option key={k} value={k}>
                    {LOCATION_LABELS[k]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={
                demoSaving ||
                (ageDraft === (user.ageGroup ?? "18-24") &&
                  occDraft === (user.occupation ?? "student_uni") &&
                  locDraft === (user.location ?? "ulaanbaatar"))
              }
              className="ink-btn-primary min-h-[40px] rounded-xl px-5 py-2 text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              {demoSaving ? "Хадгалж байна…" : "Хадгалах"}
            </button>
          </div>
        </form>
      </section>

      <PwaInstallCard />

      <section
        id="bank-payout"
        className="ink-card p-5 space-y-4 scroll-mt-24"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-text">
            <Banknote
              className="h-4 w-4 text-accent-text"
              aria-hidden="true"
            />
            <span>Таталтын банкны данс</span>
          </div>
          {user.savedBankAccount && (
            <span className="inline-flex items-center gap-1 rounded-full border border-good/35 bg-good/10 px-2.5 py-0.5 text-[11px] font-semibold text-good">
              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
              Хадгалсан
            </span>
          )}
        </div>

        <p className="text-xs text-text-muted leading-relaxed">
          Шагнал хэсгээс бэлэн мөнгө татах үед энэ хадгалсан данс руу шууд
          шилжүүлэг хийнэ (банк хоорондын <strong>50–200 ₮</strong> шимтгэлтэй).
        </p>

        {user.savedBankAccount && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-good/30 bg-good/10 px-3.5 py-2.5 text-xs">
            <div className="space-y-0.5">
              <p className="font-bold text-text">
                {getBankLabel(user.savedBankAccount.bankCode)} ·{" "}
                <span className="font-mono tabular-nums">
                  {formatIbanDisplay(user.savedBankAccount.accountNumber)}
                </span>
              </p>
              <p className="text-text-muted">
                Хүлээн авагч: {user.savedBankAccount.holderName}
              </p>
            </div>
            <button
              type="button"
              onClick={async () => {
                const res = await updateSavedBankAccount(null);
                setBankAccountDraft("");
                setBankHolderDraft("");
                setBankNotice({ ok: res.ok, text: res.message });
              }}
              className="rounded-lg border border-danger/35 bg-danger/10 px-2.5 py-1 text-[11px] font-semibold text-danger hover:bg-danger/15 cursor-pointer"
            >
              Устгах
            </button>
          </div>
        )}

        <form onSubmit={handleSaveBank} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="profile_bank_select"
                className="block text-xs font-semibold text-text mb-1"
              >
                Банк сонгох
              </label>
              <select
                id="profile_bank_select"
                value={bankCodeDraft}
                onChange={(e) => {
                  setBankCodeDraft(e.target.value as CommercialBankCode);
                  setBankNotice(null);
                }}
                className="min-h-[42px] w-full rounded-xl border border-border bg-surface-2 px-3 py-2 text-xs text-text"
              >
                {BANK_OPTIONS.map((b) => (
                  <option key={b.code} value={b.code}>
                    {b.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="profile_bank_holder"
                className="block text-xs font-semibold text-text mb-1"
              >
                Данс эзэмшигчийн нэр
              </label>
              <input
                id="profile_bank_holder"
                type="text"
                required
                value={bankHolderDraft}
                onChange={(e) => setBankHolderDraft(e.target.value)}
                placeholder="Овог Нэр"
                className="ink-input text-xs"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="profile_bank_account"
              className="block text-xs font-semibold text-text mb-1"
            >
              IBAN дансны дугаар (16–20 тэмдэгт)
            </label>
            <div className="flex flex-wrap gap-2">
              <input
                id="profile_bank_account"
                type="text"
                required
                maxLength={24}
                spellCheck={false}
                value={bankAccountDraft}
                onChange={(e) => {
                  setBankAccountDraft(e.target.value.toUpperCase());
                  setBankNotice(null);
                }}
                placeholder="MN..."
                className="ink-input font-mono text-xs flex-1 min-w-[200px]"
              />
              <button
                type="submit"
                disabled={bankSaving}
                className="ink-btn-primary min-h-[42px] rounded-xl px-4 text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {bankSaving ? "Хадгалж байна..." : "IBAN хадгалах"}
              </button>
            </div>
          </div>

          {bankNotice && (
            <div
              role="status"
              aria-live="polite"
              className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
                bankNotice.ok
                  ? "border-good/35 bg-good/10 text-good"
                  : "border-danger/35 bg-danger/10 text-danger"
              }`}
            >
              {bankNotice.text}
            </div>
          )}
        </form>
      </section>

      <section className="ink-card p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-text">
            <Shield
              className="h-4 w-4 text-accent-text"
              aria-hidden="true"
            />
            <span>Бүртгэл ба Эрхийн тохиргоо</span>
          </div>
        </div>

        <p className="text-[11px] text-text-muted">
          Аюулгүй байдлын үүднээс нэвтрэх нэр, и-мэйл, нууц үг солих болон
          бүртгэл устгахад заавал <strong>хуучин нууц үгээр</strong> баталгаажуулна.
        </p>

        {securityNotice && (
          <div
            role="status"
            aria-live="polite"
            className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
              securityNotice.ok
                ? "border-good/35 bg-good/12 text-good"
                : "border-danger/35 bg-danger/12 text-danger"
            }`}
          >
            {securityNotice.text}
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
          <div className="rounded-xl border border-border bg-surface-2 p-3">
            <p className="text-text-muted">Нэвтрэх нэр</p>
            <p className="font-mono font-bold text-text mt-0.5 truncate">
              @{user.username}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-surface-2 p-3">
            <p className="text-text-muted">И-мэйл хаяг</p>
            <p className="font-semibold text-text mt-0.5 truncate">
              {user.email || "Тодорхойгүй"}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-surface-2 p-3">
            <p className="text-text-muted">Утасны дугаар</p>
            <p className="font-mono font-semibold text-text mt-0.5 truncate">
              {user.phone || "Тодорхойгүй"}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-surface-2 p-3">
            <p className="text-text-muted">Урилгын код</p>
            <p className="font-mono font-bold text-text mt-0.5">
              {user.referralCode}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-surface-2 p-3 col-span-2 sm:col-span-1">
            <p className="text-text-muted">Амжилттай судалгаа</p>
            <p className="font-mono font-bold tabular-nums text-text mt-0.5">
              {user.completedSurveysCount} судалгаа
            </p>
          </div>
        </div>

        <form onSubmit={handleSaveCredentials} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label
                htmlFor="account_username"
                className="flex items-center gap-1.5 text-xs font-semibold text-text"
              >
                <AtSign
                  className="h-3.5 w-3.5 text-accent-text"
                  aria-hidden="true"
                />
                Нэвтрэх нэр
              </label>
              <input
                id="account_username"
                type="text"
                required
                spellCheck={false}
                minLength={3}
                maxLength={24}
                value={usernameDraft}
                onChange={(e) => setUsernameDraft(e.target.value)}
                placeholder="Нэвтрэх нэр"
                className="ink-input font-mono text-xs"
              />
              {!usernameAvailability.available &&
                usernameAvailability.reason && (
                  <p className="text-[11px] font-medium text-danger">
                    {usernameAvailability.reason}
                  </p>
                )}
            </div>

            <div className="space-y-1">
              <label
                htmlFor="account_email"
                className="flex items-center gap-1.5 text-xs font-semibold text-text"
              >
                <Mail
                  className="h-3.5 w-3.5 text-accent-text"
                  aria-hidden="true"
                />
                И-мэйл хаяг
              </label>
              <input
                id="account_email"
                type="email"
                required
                spellCheck={false}
                value={emailDraft}
                onChange={(e) => setEmailDraft(e.target.value)}
                placeholder="И-мэйл хаяг"
                className="ink-input text-xs"
              />
              {!emailAvailability.available && emailAvailability.reason && (
                <p className="text-[11px] font-medium text-danger">
                  {emailAvailability.reason}
                </p>
              )}
            </div>

            <div className="space-y-1">
              <label
                htmlFor="account_phone"
                className="flex items-center gap-1.5 text-xs font-semibold text-text"
              >
                <Phone
                  className="h-3.5 w-3.5 text-accent-text"
                  aria-hidden="true"
                />
                Утасны дугаар
              </label>
              <input
                id="account_phone"
                type="tel"
                inputMode="numeric"
                required
                maxLength={12}
                value={phoneDraft}
                onChange={(e) => setPhoneDraft(e.target.value)}
                placeholder="99118822"
                className="ink-input font-mono text-xs"
              />
              {!phoneAvailability.available && phoneAvailability.reason && (
                <p className="text-[11px] font-medium text-danger">
                  {phoneAvailability.reason}
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label
                htmlFor="account_new_password"
                className="flex items-center gap-1.5 text-xs font-semibold text-text"
              >
                <KeyRound
                  className="h-3.5 w-3.5 text-accent-text"
                  aria-hidden="true"
                />
                Шинэ нууц үг (солих бол 8+ тэмдэгт)
              </label>
              <input
                id="account_new_password"
                type="password"
                minLength={newPassword.length > 0 ? 8 : undefined}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Шинэ нууц үг"
                className="ink-input text-xs"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="account_confirm_password"
                className="block text-xs font-semibold text-text"
              >
                Шинэ нууц үг давтах
              </label>
              <input
                id="account_confirm_password"
                type="password"
                required={newPassword.length > 0}
                minLength={newPassword.length > 0 ? 8 : undefined}
                autoComplete="new-password"
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
                placeholder="Шинэ нууц үг давтах"
                className="ink-input text-xs"
              />
            </div>
          </div>

          <div className="rounded-xl border border-border bg-surface-2 p-3.5 space-y-2">
            <label
              htmlFor="account_current_password"
              className="block text-xs font-bold text-text"
            >
              Хуучин нууц үг
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="account_current_password"
                type="password"
                required
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Хуучин нууц үг"
                className="min-h-[42px] flex-1 rounded-xl border border-border bg-surface px-3.5 py-2 text-xs text-text"
              />
              <button
                type="submit"
                className="ink-btn-primary min-h-[42px] rounded-xl px-5 py-2 text-xs font-bold cursor-pointer shrink-0"
              >
                Өөрчлөлт хадгалах
              </button>
            </div>
          </div>
        </form>

        <div className="space-y-2.5 pt-2 border-t border-border">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface-2 p-3.5">
            <div>
              <p className="text-xs font-bold text-text">Бүртгэлээс гарах</p>
              <p className="text-[11px] text-text-muted">
                Одоогийн нэвтэрсэн бүртгэлээс системээс гарах.
              </p>
            </div>
            <button
              type="button"
              onClick={async () => {
                await signOut();
                router.push("/auth");
              }}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-danger/40 bg-surface px-3.5 py-1.5 text-xs font-bold text-danger hover:bg-danger/10 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              Бүртгэлээс гарах
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger/25 bg-danger/5 p-3.5">
            <div>
              <p className="text-xs font-bold text-danger">
                Бүртгэл бүрмөсөн устгах
              </p>
              <p className="text-[11px] text-text-muted">
                Устгасан тохиолдолд оноо болон түүхийг сэргээх боломжгүй.
              </p>
            </div>

            {confirmDelete ? (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    if (!currentPassword) {
                      setSecurityNotice({
                        ok: false,
                        text: "Дээрх 'Хуучин нууц үг' талбарт нууц үгээ оруулаад устгах товчийг дарна уу.",
                      });
                      document
                        .getElementById("account_current_password")
                        ?.focus();
                      return;
                    }
                    const res = await deleteMyAccount(currentPassword);
                    if (res.ok) {
                      setCurrentPassword("");
                      router.push("/auth");
                    } else {
                      setSecurityNotice({ ok: false, text: res.message });
                      setConfirmDelete(false);
                    }
                  }}
                  className="min-h-[36px] rounded-lg bg-danger px-3.5 py-1.5 text-xs font-bold text-white hover:opacity-90 cursor-pointer"
                >
                  Тийм, устгах
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="min-h-[36px] rounded-lg border border-border bg-surface px-3.5 py-1.5 text-xs font-semibold text-text-muted hover:text-text cursor-pointer"
                >
                  Болих
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-danger/40 px-3.5 py-1.5 text-xs font-bold text-danger hover:bg-danger/10 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                Бүртгэл устгах
              </button>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
