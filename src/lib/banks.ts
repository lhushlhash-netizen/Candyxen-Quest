export type CommercialBankCode =
  | "KHAN"
  | "GOLOMT"
  | "TDB"
  | "STATE"
  | "XAC"
  | "MBANK"
  | "BOGD"
  | "ARIG"
  | "CAPITRON"
  | "CHINGGIS"
  | "NIB"
  | "TRANS"
  | "CREDIT";

export const BANK_OPTIONS: readonly { code: CommercialBankCode; label: string }[] = [
  { code: "KHAN", label: "Хаан Банк" },
  { code: "GOLOMT", label: "Голомт Банк" },
  { code: "TDB", label: "Худалдаа Хөгжлийн Банк" },
  { code: "STATE", label: "Төрийн Банк" },
  { code: "XAC", label: "ХасБанк" },
  { code: "MBANK", label: "М Банк" },
  { code: "BOGD", label: "Богд Банк" },
  { code: "ARIG", label: "Ариг Банк" },
  { code: "CAPITRON", label: "Капитрон Банк" },
  { code: "CHINGGIS", label: "Чингис Хаан Банк" },
  { code: "NIB", label: "ҮХОБ" },
  { code: "TRANS", label: "Транс Банк" },
  { code: "CREDIT", label: "Кредит Банк" },
] as const;

export const BANK_LABELS: Record<CommercialBankCode, string> = {
  KHAN: "Хаан Банк",
  GOLOMT: "Голомт Банк",
  TDB: "Худалдаа Хөгжлийн Банк",
  STATE: "Төрийн Банк",
  XAC: "ХасБанк",
  MBANK: "М Банк",
  BOGD: "Богд Банк",
  ARIG: "Ариг Банк",
  CAPITRON: "Капитрон Банк",
  CHINGGIS: "Чингис Хаан Банк",
  NIB: "ҮХОБ",
  TRANS: "Транс Банк",
  CREDIT: "Кредит Банк",
};

export const BANK_CODE_MAP: Record<CommercialBankCode, string> = {
  KHAN: "050000",
  GOLOMT: "150000",
  TDB: "040000",
  STATE: "340000",
  XAC: "320000",
  MBANK: "390000",
  BOGD: "380000",
  ARIG: "210000",
  CAPITRON: "300000",
  CHINGGIS: "330000",
  NIB: "290000",
  TRANS: "190000",
  CREDIT: "220000",
};

export function isValidCommercialBankCode(raw: unknown): raw is CommercialBankCode {
  return typeof raw === "string" && raw in BANK_LABELS;
}

export function getBankLabel(code: string): string {
  if (isValidCommercialBankCode(code)) {
    return BANK_LABELS[code];
  }
  return "Арилжааны банк";
}

export function normalizeBankAccountInput(raw: string): string {
  return raw.replace(/[\s-]/g, "").toUpperCase().trim();
}

export function isValidIbanChecksum(raw: string): boolean {
  const clean = normalizeBankAccountInput(raw);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(clean)) return false;
  const rearranged = clean.slice(4) + clean.slice(0, 4);
  let mod = 0;
  for (let i = 0; i < rearranged.length; i++) {
    const code = rearranged.charCodeAt(i);
    if (code >= 48 && code <= 57) {
      mod = (mod * 10 + (code - 48)) % 97;
    } else if (code >= 65 && code <= 90) {
      const val = code - 55; // A=10..Z=35
      mod = (mod * 10 + Math.floor(val / 10)) % 97;
      mod = (mod * 10 + (val % 10)) % 97;
    } else {
      return false;
    }
  }
  return mod === 1;
}

export function isValidMongolianIban(raw: string): boolean {
  const clean = normalizeBankAccountInput(raw);
  if (/^MN\d{18}$/.test(clean)) {
    return isValidIbanChecksum(clean);
  }
  return /^MN\d{14,17}$/.test(clean) || /^\d{16,20}$/.test(clean);
}

export function isValidCommercialAccountFormat(raw: string): boolean {
  return isValidMongolianIban(raw);
}

export function formatIbanDisplay(raw: string): string {
  const clean = normalizeBankAccountInput(raw);
  if (!isValidMongolianIban(clean)) return raw.trim();
  return clean.replace(/(.{4})(?=.)/g, "$1 ").trim();
}
