import type { AgeGroup, LocationType, OccupationType } from "./types";

export const AGE_GROUP_LABELS: Record<AgeGroup, string> = {
  "13-17": "13–17 нас",
  "18-24": "18–24 нас",
  "25-34": "25–34 нас",
  "35+": "35+ нас",
};

export const OCCUPATION_LABELS: Record<OccupationType, string> = {
  student_school: "Дунд сургуулийн сурагч",
  student_uni: "Их, дээд сургуулийн оюутан",
  employed: "Ажил эрхлэгч / Бизнес",
  other: "Бусад",
};

export const LOCATION_LABELS: Record<LocationType, string> = {
  ulaanbaatar: "Улаанбаатар хот",
  province: "Орон нутаг / Аймаг",
};

const ALL_AGE_KEYS = Object.keys(AGE_GROUP_LABELS) as AgeGroup[];
const ALL_OCCUPATION_KEYS = Object.keys(OCCUPATION_LABELS) as OccupationType[];

function parseMultiTarget<T extends string>(
  raw: string | null | undefined,
  allowed: readonly T[]
): T[] {
  const clean = String(raw ?? "").trim();
  if (!clean || clean === "all") return [];
  const allowedSet = new Set<string>(allowed);
  const picked: T[] = [];
  for (const part of clean.split(",")) {
    const token = part.trim();
    if (allowedSet.has(token) && !picked.includes(token as T)) {
      picked.push(token as T);
    }
  }
  return picked;
}

function serializeMultiTarget<T extends string>(
  selected: readonly T[],
  allowed: readonly T[]
): string {
  const unique = Array.from(new Set(selected)).filter((x) => allowed.includes(x));
  if (unique.length === 0 || unique.length >= allowed.length) {
    return "all";
  }
  return unique.join(",");
}

function toggleMultiTarget<T extends string>(
  current: string | null | undefined,
  value: T,
  allowed: readonly T[]
): string {
  const parsed = parseMultiTarget(current, allowed);
  const next = parsed.includes(value)
    ? parsed.filter((item) => item !== value)
    : [...parsed, value];
  return serializeMultiTarget(next, allowed);
}

export function parseTargetAges(raw?: string | null): AgeGroup[] {
  return parseMultiTarget(raw, ALL_AGE_KEYS);
}

export function serializeTargetAges(ages: readonly AgeGroup[]): string {
  return serializeMultiTarget(ages, ALL_AGE_KEYS);
}

export function toggleTargetAge(
  current: string | null | undefined,
  age: AgeGroup
): string {
  return toggleMultiTarget(current, age, ALL_AGE_KEYS);
}

export function matchesTargetAge(
  userAge: AgeGroup | undefined,
  target?: string | null
): boolean {
  const required = parseTargetAges(target);
  if (required.length === 0) return true;
  return Boolean(userAge && required.includes(userAge));
}

export function formatTargetAgeLabel(target?: string | null): string | null {
  const picked = parseTargetAges(target);
  if (picked.length === 0) return null;
  return picked.map((k) => AGE_GROUP_LABELS[k]).join(", ");
}

export function parseTargetOccupations(raw?: string | null): OccupationType[] {
  return parseMultiTarget(raw, ALL_OCCUPATION_KEYS);
}

export function serializeTargetOccupations(
  occupations: readonly OccupationType[]
): string {
  return serializeMultiTarget(occupations, ALL_OCCUPATION_KEYS);
}

export function toggleTargetOccupation(
  current: string | null | undefined,
  occupation: OccupationType
): string {
  return toggleMultiTarget(current, occupation, ALL_OCCUPATION_KEYS);
}

export function matchesTargetOccupation(
  userOcc: OccupationType | undefined,
  target?: string | null
): boolean {
  const required = parseTargetOccupations(target);
  if (required.length === 0) return true;
  return Boolean(userOcc && required.includes(userOcc));
}

export function formatTargetOccupationLabel(
  target?: string | null
): string | null {
  const picked = parseTargetOccupations(target);
  if (picked.length === 0) return null;
  return picked.map((k) => OCCUPATION_LABELS[k]).join(", ");
}
