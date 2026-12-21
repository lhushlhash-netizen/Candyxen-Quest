"use client";

import React, { useMemo, useState } from "react";
import {
  ArrowDown,
  Calculator,
  Check,
  CheckCircle2,
  Clock,
  ShieldCheck,
  SlidersHorizontal,
} from "lucide-react";
import {
  SculpturalCard,
  DepthLayer,
} from "@/components/studio3d/SculpturalCard";
import { formatMnt, formatPoints, POINTS_PER_MNT } from "@/lib/config";
import {
  serializeTargetAges,
  serializeTargetOccupations,
} from "@/lib/demographics";
import type { AgeGroup, OccupationType } from "@/lib/types";

export interface CalculatorApplyPayload {
  packageType: "survey" | "social";
  participantsCount: number;
  questionsCount: number;
  targetAgeGroup: string;
  targetOccupation: string;
}

interface SurveyPriceCalculatorProps {
  onApply: (payload: CalculatorApplyPayload) => void;
}

const PARTICIPANT_PRESETS = [20, 50, 100, 200, 300];

const AUDIENCE_PRESETS: {
  key: string;
  label: string;
  age: AgeGroup;
  occupation?: OccupationType;
}[] = [
  {
    key: "school",
    label: "13–17 сурагч",
    age: "13-17",
    occupation: "student_school",
  },
  {
    key: "uni",
    label: "18–24 оюутан",
    age: "18-24",
    occupation: "student_uni",
  },
  { key: "work", label: "25–34 нас", age: "25-34", occupation: "employed" },
  { key: "adult35", label: "35+ нас", age: "35+" },
];

export function SurveyPriceCalculator({
  onApply,
}: SurveyPriceCalculatorProps) {
  const [pkg, setPkg] = useState<"survey" | "social">("survey");
  const [participants, setParticipants] = useState(100);
  const [questionsCount, setQuestionsCount] = useState(5);
  const [selectedAudienceKeys, setSelectedAudienceKeys] = useState<string[]>([]);
  const [appliedFlash, setAppliedFlash] = useState(false);

  const toggleAudiencePreset = (key: string) => {
    setSelectedAudienceKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const pricing = useMemo(() => {
    const perResponseMnt =
      pkg === "social" ? 250 : 350 + questionsCount * 50;
    const totalMnt = participants * perResponseMnt;
    const pointsCost = totalMnt * POINTS_PER_MNT;
    const userRewardPoints = Math.round(perResponseMnt * POINTS_PER_MNT * 0.5);
    const etaLabel =
      participants <= 50
        ? "~2–6 цаг"
        : participants <= 200
          ? "~6–18 цаг"
          : "~1–2 өдөр";
    return { perResponseMnt, totalMnt, pointsCost, userRewardPoints, etaLabel };
  }, [participants, pkg, questionsCount]);

  const handleApply = () => {
    const picked = AUDIENCE_PRESETS.filter((a) =>
      selectedAudienceKeys.includes(a.key)
    );
    const ages = picked.map((p) => p.age);
    const hasUnrestrictedOcc =
      picked.length === 0 || picked.some((p) => !p.occupation);
    const occs = hasUnrestrictedOcc
      ? []
      : picked
          .map((p) => p.occupation)
          .filter((o): o is OccupationType => Boolean(o));

    onApply({
      packageType: pkg,
      participantsCount: participants,
      questionsCount,
      targetAgeGroup: serializeTargetAges(ages),
      targetOccupation: serializeTargetOccupations(occs),
    });
    setAppliedFlash(true);
    window.setTimeout(() => setAppliedFlash(false), 2500);
  };

  return (
    <SculpturalCard className="p-5 sm:p-6">
      <DepthLayer depth="float" className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left: Interactive Inputs */}
        <div className="lg:col-span-7 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-full border border-border-strong bg-surface-2 text-text">
                <Calculator className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <h2 className="font-display text-base sm:text-lg font-bold text-text">
                  Үнийн урьдчилсан тооцоолуур
                </h2>
                <p className="text-[11px] text-text-muted">
                  Бүртгүүлэхээс өмнө нийт төсвөө бодоод үзээрэй
                </p>
              </div>
            </div>

            <div className="inline-flex rounded-full border border-border bg-surface-2 p-1 gap-1">
              <button
                type="button"
                onClick={() => setPkg("survey")}
                className={`min-h-[30px] rounded-full px-3 text-xs font-semibold transition-colors cursor-pointer ${
                  pkg === "survey"
                    ? "bg-accent text-accent-fg"
                    : "text-text-muted hover:text-text"
                }`}
              >
                Судалгаа
              </button>
              <button
                type="button"
                onClick={() => setPkg("social")}
                className={`min-h-[30px] rounded-full px-3 text-xs font-semibold transition-colors cursor-pointer ${
                  pkg === "social"
                    ? "bg-accent text-accent-fg"
                    : "text-text-muted hover:text-text"
                }`}
              >
                Сошиал даалгавар
              </button>
            </div>
          </div>

          {/* Participants slider + presets */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <label
                htmlFor="calc_participants_range"
                className="font-semibold text-text"
              >
                Оролцогчийн тоо
              </label>
              <span className="font-mono text-sm font-bold tabular-nums text-accent-text">
                {participants} хүн
              </span>
            </div>
            <input
              id="calc_participants_range"
              type="range"
              min={10}
              max={300}
              step={10}
              value={participants}
              onChange={(e) => setParticipants(Number(e.target.value))}
              className="w-full accent-[var(--accent)] cursor-pointer"
            />
            <div className="flex flex-wrap gap-1.5">
              {PARTICIPANT_PRESETS.map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setParticipants(n)}
                  className={`rounded-full border px-3 py-1 font-mono text-[11px] font-semibold tabular-nums transition-colors cursor-pointer ${
                    participants === n
                      ? "border-border-strong bg-surface-2 text-text"
                      : "border-border bg-surface-2 text-text-muted hover:text-text"
                  }`}
                >
                  {n} хүн
                </button>
              ))}
            </div>
          </div>

          {/* Questions count slider */}
          {pkg === "survey" && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <label
                  htmlFor="calc_questions_range"
                  className="font-semibold text-text"
                >
                  Асуултын тоо
                </label>
                <span className="font-mono text-sm font-bold tabular-nums text-accent-text">
                  {questionsCount} асуулт
                </span>
              </div>
              <input
                id="calc_questions_range"
                type="range"
                min={3}
                max={20}
                step={1}
                value={questionsCount}
                onChange={(e) => setQuestionsCount(Number(e.target.value))}
                className="w-full accent-[var(--accent)] cursor-pointer"
              />
              <p className="text-[11px] text-text-muted tabular-nums">
                Суурь 350 ₮ + асуулт бүр 50 ₮ · 13 асуулт = 1,000 ₮/хүн
              </p>
            </div>
          )}

          {/* Audience Targeting Multi-Select */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-text">
                <SlidersHorizontal
                  className="h-3.5 w-3.5 text-accent-text"
                  aria-hidden="true"
                />
                Зорилтот бүлэг (Олон сонголт)
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                aria-pressed={selectedAudienceKeys.length === 0}
                onClick={() => setSelectedAudienceKeys([])}
                className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                  selectedAudienceKeys.length === 0
                    ? "border-accent-border bg-accent text-accent-fg"
                    : "border-border bg-surface-2 text-text-muted hover:text-text"
                }`}
              >
                {selectedAudienceKeys.length === 0 && (
                  <Check className="h-3 w-3" aria-hidden="true" />
                )}
                Бүх насны хэрэглэгч
              </button>
              {AUDIENCE_PRESETS.map((aud) => {
                const active = selectedAudienceKeys.includes(aud.key);
                return (
                  <button
                    key={aud.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleAudiencePreset(aud.key)}
                    className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                      active
                        ? "border-accent-border bg-accent text-accent-fg"
                        : "border-border bg-surface-2 text-text-muted hover:text-text"
                    }`}
                  >
                    {active && <Check className="h-3 w-3" aria-hidden="true" />}
                    {aud.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right: Live Price Summary & Apply CTA */}
        <div className="lg:col-span-5 rounded-2xl border border-accent-border bg-surface-2/85 p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-text-subtle">
              Тооцоолсон нийт дүн
            </p>
            <p
              data-testid="calc_total_mnt"
              className="font-mono text-3xl sm:text-4xl font-extrabold tabular-nums tracking-tight text-text"
            >
              {formatMnt(pricing.totalMnt)}
            </p>
            <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
              <div className="rounded-xl border border-border bg-surface px-3 py-2">
                <p className="text-[10px] text-text-subtle">Нэг оролцогч</p>
                <p className="font-mono font-bold tabular-nums text-accent-text mt-0.5">
                  {formatMnt(pricing.perResponseMnt)}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-surface px-3 py-2">
                <p className="text-[10px] text-text-subtle">Оноогоор төлбөл</p>
                <p className="font-mono font-bold tabular-nums text-text mt-0.5">
                  {formatPoints(pricing.pointsCost)} оноо
                </p>
              </div>
            </div>

            <div className="space-y-1.5 pt-1 text-[11px] text-text-muted">
              <p className="flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-accent-text shrink-0" aria-hidden="true" />
                <span>Дундаж биелэлтийн хугацаа: {pricing.etaLabel}</span>
              </p>
              <p className="flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-good shrink-0" aria-hidden="true" />
                <span>Чанарын шүүлтүүр болон Excel/CSV тайлан үнэгүй дагалдана</span>
              </p>
              <p className="text-[11px] text-text-muted leading-relaxed">
                Оролцогчийн тоо хүрэхгүй эсвэл эрт хаавал үлдсэн квотын төлбөр
                100% буцаагдана.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleApply}
            className="ink-btn-primary min-h-[42px] w-full rounded-full px-5 text-xs font-semibold gap-1.5 cursor-pointer"
          >
            {appliedFlash ? (
              <>
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                <span>Захиалгад буулгалаа ✓</span>
              </>
            ) : (
              <>
                <span>Энэ тооцооллоор захиалга үүсгэх</span>
                <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
              </>
            )}
          </button>
        </div>
      </DepthLayer>
    </SculpturalCard>
  );
}
