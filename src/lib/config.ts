import type { RewardCatalogItem } from "./types";

export const SITE_NAME = "CANDYXEN";
export const SITE_DOMAIN = "quest.candyxen.com";
export const SITE_TAGLINE =
  "Судалгаа ба даалгавар биелүүлж урамшуулал авах платформ";
export const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL?.trim() || "https://quest.candyxen.com";
export const SUPPORT_EMAIL =
  process.env.NEXT_PUBLIC_SUPPORT_EMAIL?.trim() || "staff@candyxen.com";
export const OPERATOR_LEGAL_NAME =
  process.env.NEXT_PUBLIC_OPERATOR_LEGAL_NAME?.trim() ||
  "CANDYXEN Платформын оператор";
export const OPERATOR_REG_NO =
  process.env.NEXT_PUBLIC_OPERATOR_REG_NO?.trim() ||
  "Хүсэлтээр баталгаажуулна (staff@candyxen.com)";
export const OPERATOR_ADDRESS =
  process.env.NEXT_PUBLIC_OPERATOR_ADDRESS?.trim() ||
  "Улаанбаатар хот, Монгол Улс";

export const POINTS_PER_MNT = 10; // 10 оноо = 1 ₮
export const OFFERWALL_POINTS_PER_USD = 20000; // $1.00 = 20,000 оноо (~45% зөрүү)

/**
 * Safely parses OFFERWALL_POINTS_PER_USD from env vars (handles empty strings, commas, and out-of-range values).
 */
export function getOfferwallPointsPerUsd(): number {
  const raw = process.env.OFFERWALL_POINTS_PER_USD?.replace(/,/g, "").trim();
  if (!raw) return OFFERWALL_POINTS_PER_USD;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 100 || parsed > 1_000_000) {
    return OFFERWALL_POINTS_PER_USD;
  }
  return Math.round(parsed);
}
export const DAILY_CHECKIN_POINTS = 30;
export const REFERRAL_COMMISSION_RATE = 0.03; // Суурь 3%

export interface ReferralTierInfo {
  minFriends: number;
  rate: number;
  percent: number;
  label: string;
}

export const REFERRAL_TIERS: ReferralTierInfo[] = [
  { minFriends: 0, rate: 0.03, percent: 3, label: "Суурь" },
  { minFriends: 5, rate: 0.04, percent: 4, label: "Идэвхтэй" },
  { minFriends: 15, rate: 0.05, percent: 5, label: "Түнш" },
];

export function getReferralTier(invitedCount: number): {
  current: ReferralTierInfo;
  next: ReferralTierInfo | null;
  remainingToNext: number;
} {
  const count = Math.max(0, Math.floor(invitedCount));
  let idx = 0;
  for (let i = 0; i < REFERRAL_TIERS.length; i++) {
    if (count >= REFERRAL_TIERS[i].minFriends) idx = i;
  }
  const current = REFERRAL_TIERS[idx];
  const next = REFERRAL_TIERS[idx + 1] ?? null;
  return {
    current,
    next,
    remainingToNext: next ? Math.max(0, next.minFriends - count) : 0,
  };
}

export function calcReferralBonus(
  earnedPoints: number,
  rate = REFERRAL_COMMISSION_RATE
): number {
  return earnedPoints > 0 ? Math.floor(earnedPoints * rate) : 0;
}

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
}

export function pointsToMnt(points: number): number {
  return Math.floor(points / POINTS_PER_MNT);
}

export function formatPoints(points: number): string {
  return points.toLocaleString("en-US");
}

export function formatMnt(mnt: number): string {
  return `${mnt.toLocaleString("en-US")} ₮`;
}

/**
 * Returns true ONLY for rewards fulfilled manually by admins (Roblox Robux & Bank IBAN).
 * All automated G2Bulk top-up/pin rewards (MLBB, PUBG, Free Fire, Genshin, Valorant) return false.
 */
export function isManualPayoutReward(rewardKey: string): boolean {
  const rw = REWARDS.find((r) => r.key === rewardKey);
  if (rw) {
    return rw.deliveryType === "roblox_plus" || rw.deliveryType === "bank_transfer";
  }
  return /^(robux_|roblox_|cash_|bank_)/i.test(rewardKey);
}

export const REWARDS: RewardCatalogItem[] = [
  {
    key: "cash_5000",
    title: "Бэлэн мөнгө · 5,000 ₮",
    category: "cash",
    deliveryType: "bank_transfer",
    pointsCost: 50000,
    mntValue: 5000,
    inputLabel: "Хадгалсан IBAN данс",
    inputPlaceholder: "MN...",
    note: "Профайл хэсэгт хадгалсан банкны данс руу шилжүүлнэ. Банк хоорондын 50–200 ₮ шимтгэл суутгагдана.",
    feeLabel: "Банк: 50–200 ₮",
    netDeliveryLabel: "4,800–4,950 ₮",
    deliverySlaLabel: "20:00–22:00 (24 цагт)",
  },
  {
    key: "cash_10000",
    title: "Бэлэн мөнгө · 10,000 ₮",
    category: "cash",
    deliveryType: "bank_transfer",
    pointsCost: 100000,
    mntValue: 10000,
    inputLabel: "Хадгалсан IBAN данс",
    inputPlaceholder: "MN...",
    note: "Профайл хэсэгт хадгалсан банкны данс руу шилжүүлнэ. Банк хоорондын 50–200 ₮ шимтгэл суутгагдана.",
    feeLabel: "Банк: 50–200 ₮",
    netDeliveryLabel: "9,800–9,950 ₮",
    deliverySlaLabel: "20:00–22:00 (24 цагт)",
  },
  {
    key: "cash_20000",
    title: "Бэлэн мөнгө · 20,000 ₮",
    category: "cash",
    deliveryType: "bank_transfer",
    pointsCost: 200000,
    mntValue: 20000,
    badge: "Түгээмэл",
    inputLabel: "Хадгалсан IBAN данс",
    inputPlaceholder: "MN...",
    note: "Профайл хэсэгт хадгалсан банкны данс руу шилжүүлнэ. Банк хоорондын 50–200 ₮ шимтгэл суутгагдана.",
    feeLabel: "Банк: 50–200 ₮",
    netDeliveryLabel: "19,800–19,950 ₮",
    deliverySlaLabel: "20:00–22:00 (24 цагт)",
  },
  {
    key: "cash_50000",
    title: "Бэлэн мөнгө · 50,000 ₮",
    category: "cash",
    deliveryType: "bank_transfer",
    pointsCost: 500000,
    mntValue: 50000,
    inputLabel: "Хадгалсан IBAN данс",
    inputPlaceholder: "MN...",
    note: "Профайл хэсэгт хадгалсан банкны данс руу шилжүүлнэ. Банк хоорондын 50–200 ₮ шимтгэл суутгагдана.",
    feeLabel: "Банк: 50–200 ₮",
    netDeliveryLabel: "49,800–49,950 ₮",
    deliverySlaLabel: "20:00–22:00 (24 цагт)",
  },
  {
    key: "mlbb_55",
    title: "MLBB · 55 DIAMOND",
    category: "mlbb",
    deliveryType: "game_auto",
    pointsCost: 32000,
    mntValue: 3200,
    badge: "Автомат",
    inputLabel: "Player ID болон Zone ID",
    inputPlaceholder: "123456789 (1234)",
    note: "Бүрэн автомат цэнэглэлт. ID шалгамагц шууд цэнэглэнэ.",
    regionWarning:
      "Индонез (ID), Малайз (MY), Филиппин (PH), Орос (RU), Сингапур (SG) бүсийн хаягт цэнэглэгдэхгүй. ID шалгах үед бүсийг автоматаар шалгана.",
    feeLabel: "0 ₮ (Шимтгэлгүй)",
    netDeliveryLabel: "55 DIAMOND",
    deliverySlaLabel: "Автомат (1–5 мин)",
  },
  {
    key: "mlbb_86",
    title: "MLBB · 86 DIAMOND",
    category: "mlbb",
    deliveryType: "game_auto",
    pointsCost: 45000,
    mntValue: 4500,
    inputLabel: "Player ID болон Zone ID",
    inputPlaceholder: "123456789 (1234)",
    note: "Бүрэн автомат цэнэглэлт. ID шалгамагц шууд орно.",
    regionWarning:
      "Индонез (ID), Малайз (MY), Филиппин (PH), Орос (RU), Сингапур (SG) бүсийн хаягт цэнэглэгдэхгүй. ID шалгах үед бүсийг автоматаар шалгана.",
    feeLabel: "0 ₮ (Шимтгэлгүй)",
    netDeliveryLabel: "86 DIAMOND",
    deliverySlaLabel: "Автомат (1–5 мин)",
  },
  {
    key: "mlbb_wdp",
    title: "MLBB · Weekly Diamond Pass",
    category: "mlbb",
    deliveryType: "game_auto",
    pointsCost: 57000,
    mntValue: 5700,
    badge: "Хэмнэлттэй",
    inputLabel: "Player ID болон Zone ID",
    inputPlaceholder: "123456789 (1234)",
    note: "Бүрэн автомат цэнэглэлт. Долоо хоногийн эрх шууд идэвхэжнэ.",
    regionWarning:
      "Индонез (ID), Малайз (MY), Филиппин (PH), Орос (RU), Сингапур (SG) бүсийн хаягт цэнэглэгдэхгүй. ID шалгах үед бүсийг автоматаар шалгана.",
    feeLabel: "0 ₮ (Шимтгэлгүй)",
    netDeliveryLabel: "Weekly Diamond Pass",
    deliverySlaLabel: "Автомат (1–5 мин)",
  },
  {
    key: "mlbb_172",
    title: "MLBB · 172 DIAMOND",
    category: "mlbb",
    deliveryType: "game_auto",
    pointsCost: 90000,
    mntValue: 9000,
    inputLabel: "Player ID болон Zone ID",
    inputPlaceholder: "123456789 (1234)",
    note: "Бүрэн автомат цэнэглэлт. 172 DIAMOND шууд орно.",
    regionWarning:
      "Индонез (ID), Малайз (MY), Филиппин (PH), Орос (RU), Сингапур (SG) бүсийн хаягт цэнэглэгдэхгүй. ID шалгах үед бүсийг автоматаар шалгана.",
    feeLabel: "0 ₮ (Шимтгэлгүй)",
    netDeliveryLabel: "172 DIAMOND",
    deliverySlaLabel: "Автомат (1–5 мин)",
  },
  {
    key: "pubg_60",
    title: "PUBG Mobile · 60 UC",
    category: "pubg",
    deliveryType: "game_auto",
    pointsCost: 42000,
    mntValue: 4200,
    badge: "Автомат",
    inputLabel: "PUBG Character ID",
    inputPlaceholder: "5130734162",
    note: "Бүрэн автомат цэнэглэлт (Global UC). Character ID руу шууд орно.",
    regionWarning:
      "Бүрэн автомат (Global UC) тул Хятад, Япон, Солонгос, Тайвань, Вьетнам бүсийн хаягт цэнэглэгдэхгүй.",
    feeLabel: "0 ₮ (Шимтгэлгүй)",
    netDeliveryLabel: "60 UC",
    deliverySlaLabel: "Автомат (1–5 мин)",
  },
  {
    key: "pubg_325",
    title: "PUBG Mobile · 325 UC",
    category: "pubg",
    deliveryType: "game_auto",
    pointsCost: 210000,
    mntValue: 21000,
    badge: "Урамшуулалтай",
    inputLabel: "PUBG Character ID",
    inputPlaceholder: "5130734162",
    note: "Бүрэн автомат цэнэглэлт (Global UC). 325 UC шууд орно.",
    regionWarning:
      "Бүрэн автомат (Global UC) тул Хятад, Япон, Солонгос, Тайвань, Вьетнам бүсийн хаягт цэнэглэгдэхгүй.",
    feeLabel: "0 ₮ (Шимтгэлгүй)",
    netDeliveryLabel: "325 UC",
    deliverySlaLabel: "Автомат (1–5 мин)",
  },
  {
    key: "robux_70_gp",
    title: "Roblox · 70 Robux",
    category: "roblox",
    deliveryType: "roblox_plus",
    pointsCost: 28000,
    mntValue: 2800,
    badge: "Plus Send",
    inputLabel: "Roblox @Username",
    inputPlaceholder: "@username",
    note: "Roblox Plus Send-ээр таны @Username хаяг руу шууд илгээнэ.",
    feeLabel: "0 ₮ (Шимтгэлгүй)",
    netDeliveryLabel: "70 Robux",
    deliverySlaLabel: "20:00–22:00 (24 цагт)",
  },
  {
    key: "robux_100_pin",
    title: "Roblox · 100 Robux",
    category: "roblox",
    deliveryType: "roblox_plus",
    pointsCost: 40000,
    mntValue: 4000,
    badge: "Plus Send",
    inputLabel: "Roblox @Username",
    inputPlaceholder: "@username",
    note: "Roblox Plus Send-ээр таны @Username хаяг руу шууд илгээнэ.",
    feeLabel: "0 ₮ (Шимтгэлгүй)",
    netDeliveryLabel: "100 Robux",
    deliverySlaLabel: "20:00–22:00 (24 цагт)",
  },
  {
    key: "ff_110",
    title: "Free Fire · 110 DIAMOND",
    category: "freefire",
    deliveryType: "game_auto",
    pointsCost: 38000,
    mntValue: 3800,
    badge: "Автомат",
    inputLabel: "Free Fire Player ID",
    inputPlaceholder: "1234567890",
    note: "Бүрэн автомат цэнэглэлт (Global). Тоглогчийн ID руу шууд орно.",
    regionWarning: "Зөвхөн Global бүсийн Free Fire ID дээр шууд орно.",
    feeLabel: "0 ₮ (Шимтгэлгүй)",
    netDeliveryLabel: "110 DIAMOND",
    deliverySlaLabel: "Автомат (1–5 мин)",
  },
  {
    key: "ff_310",
    title: "Free Fire · 310 DIAMOND",
    category: "freefire",
    deliveryType: "game_auto",
    pointsCost: 110000,
    mntValue: 11000,
    inputLabel: "Free Fire Player ID",
    inputPlaceholder: "1234567890",
    note: "Бүрэн автомат цэнэглэлт (Global). Тоглогчийн ID руу шууд орно.",
    regionWarning: "Зөвхөн Global бүсийн Free Fire ID дээр шууд орно.",
    feeLabel: "0 ₮ (Шимтгэлгүй)",
    netDeliveryLabel: "310 DIAMOND",
    deliverySlaLabel: "Автомат (1–5 мин)",
  },
  {
    key: "genshin_60",
    title: "Genshin Impact · 60 Crystals",
    category: "genshin",
    deliveryType: "game_auto",
    pointsCost: 46000,
    mntValue: 4600,
    inputLabel: "Genshin UID ба Сервер",
    inputPlaceholder: "800123456 (Asia)",
    note: "Бүрэн автомат цэнэглэлт. UID болон серверээ (Asia/EU/NA) зөв оруулна уу.",
    regionWarning: "Хятад (CN) серверээс бусад бүх бүсийн UID руу шууд орно.",
    feeLabel: "0 ₮ (Шимтгэлгүй)",
    netDeliveryLabel: "60 Genesis Crystals",
    deliverySlaLabel: "Автомат (1–5 мин)",
  },
  {
    key: "genshin_welkin",
    title: "Genshin Impact · Welkin Moon",
    category: "genshin",
    deliveryType: "game_auto",
    pointsCost: 247000,
    mntValue: 24700,
    badge: "Эрэлттэй",
    inputLabel: "Genshin UID ба Сервер",
    inputPlaceholder: "800123456 (Asia)",
    note: "Бүрэн автомат цэнэглэлт. Blessing of the Welkin Moon шууд идэвхэжнэ.",
    regionWarning: "Хятад (CN) серверээс бусад бүх бүсийн UID руу шууд орно.",
    feeLabel: "0 ₮ (Шимтгэлгүй)",
    netDeliveryLabel: "30 хоног Welkin Moon",
    deliverySlaLabel: "Автомат (1–5 мин)",
  },
  {
    key: "valorant_5eur",
    title: "Valorant · 5 EUR Код (~475 VP)",
    category: "valorant",
    deliveryType: "game_auto",
    pointsCost: 238000,
    mntValue: 23800,
    inputLabel: "Код хүлээн авах И-мэйл",
    inputPlaceholder: "name@email.com",
    note: "Дижитал Riot Cash код таны хэтэвчинд автоматаар олгогдоно.",
    regionWarning: "EU/Global Riot бүсийн хаяг дээр идэвхжинэ.",
    feeLabel: "0 ₮ (Шимтгэлгүй)",
    netDeliveryLabel: "5 EUR Riot Код",
    deliverySlaLabel: "Автомат (1–5 мин)",
  },
];
