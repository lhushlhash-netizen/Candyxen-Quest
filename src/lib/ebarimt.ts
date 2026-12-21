import type { EbarimtReceiptData } from "./types";

const COMPANY_NUMERIC_RE = /^\d{7,11}$/;
const COMPANY_SOLE_PROP_RE = /^[А-ЯӨҮЁа-яөүёA-Za-z]{2}\d{8}$/;
const CITIZEN_EASY_REG_RE = /^\d{8}$/;

export interface EbarimtReceiverValidationResult {
  ok: boolean;
  receiverType: "CITIZEN" | "COMPANY";
  normalizedReceiver?: string;
  error?: string;
}

/**
 * Validates and normalizes eBarimt 3.0 receiver values:
 * - COMPANY: 7–11 digit corporate TIN/register OR sole-proprietor register (2 letters + 8 digits, uppercased)
 * - CITIZEN: optional (empty for anonymous B2C QR receipt) OR 8-digit Mongolian phone / eBarimt Easy-Registration code
 */
export function validateEbarimtReceiver(
  receiverType: "CITIZEN" | "COMPANY",
  rawReceiver?: string | null
): EbarimtReceiverValidationResult {
  const cleaned = String(rawReceiver ?? "")
    .trim()
    .replace(/[\s-]+/g, "");

  if (receiverType === "COMPANY") {
    if (!cleaned) {
      return {
        ok: false,
        receiverType: "COMPANY",
        error:
          "Байгууллагын регистрийн дугаар (7–11 оронтой тоо эсвэл хувиараа бизнес эрхлэгчийн 2 үсэг + 8 оронтой РД) оруулна уу.",
      };
    }
    if (COMPANY_NUMERIC_RE.test(cleaned)) {
      return {
        ok: true,
        receiverType: "COMPANY",
        normalizedReceiver: cleaned,
      };
    }
    if (COMPANY_SOLE_PROP_RE.test(cleaned)) {
      return {
        ok: true,
        receiverType: "COMPANY",
        normalizedReceiver: cleaned.toUpperCase(),
      };
    }
    return {
      ok: false,
      receiverType: "COMPANY",
      error:
        "Байгууллагын регистр буруу байна. 7–11 оронтой ТТД/регистр эсвэл 2 үсэг + 8 оронтой РД (жнь: УБ90123456) оруулна уу.",
    };
  }

  // CITIZEN
  if (!cleaned) {
    return {
      ok: true,
      receiverType: "CITIZEN",
      normalizedReceiver: undefined,
    };
  }
  if (!CITIZEN_EASY_REG_RE.test(cleaned)) {
    return {
      ok: false,
      receiverType: "CITIZEN",
      error:
        "Хувь хүний И-баримт бүртгэлийн 8 оронтой утасны дугаар эсвэл Easy-Registration кодыг зөв оруулна уу (эсвэл хоосон орхино уу).",
    };
  }
  return {
    ok: true,
    receiverType: "CITIZEN",
    normalizedReceiver: cleaned,
  };
}

/**
 * Sanitizes QPay invoice_description to comply with QPay V2 + eBarimt 3.0 character rules:
 * strips `:`, quotes, `<`, `>`, `/`, `\`, `&`, emoji, and other special characters;
 * keeps Mongolian Cyrillic, Latin letters, digits, spaces, and hyphens only (max 100 chars).
 */
export function sanitizeQPayInvoiceDescription(
  raw: string | null | undefined,
  fallback = "CANDYXEN Quest"
): string {
  const clean = (input: string) =>
    input
      .replace(/[^A-Za-z0-9А-Яа-яӨөҮүЁё\s-]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 100)
      .trim();

  const primary = clean(String(raw ?? ""));
  if (primary.length >= 2) return primary;
  const fb = clean(fallback);
  return fb.length >= 2 ? fb : "CANDYXEN Quest";
}

export interface QPayEbarimtTaxEnvConfig {
  districtCode?: string;
  taxType?: string;
  classificationCode?: string;
  calculateVat?: string | boolean;
  cityTaxRate?: string | number;
}

export interface QPayInvoiceTaxLineTax {
  tax_code: "VAT" | "CITY_TAX";
  description: string;
  amount: string;
  note: string;
}

export interface QPayInvoiceTaxLine {
  line_description: string;
  line_quantity: string;
  line_unit_price: string;
  classification_code: string;
  taxes?: QPayInvoiceTaxLineTax[];
}

export interface QPayInvoiceTaxPayload {
  district_code: string;
  tax_type: "1" | "2" | "3";
  calculate_vat: boolean;
  lines: QPayInvoiceTaxLine[];
}

/**
 * Builds optional QPay V2 eBarimt 3.0 invoice tax fields when both
 * QPAY_DISTRICT_CODE (4 digits) and QPAY_CLASSIFICATION_CODE (7 digits) are configured.
 * Returns null when unconfigured so legacy QPay invoices stay 100% compatible.
 */
export function buildEbarimtInvoiceTaxFields(
  amountMnt: number,
  description: string,
  envConfig: QPayEbarimtTaxEnvConfig
): QPayInvoiceTaxPayload | null {
  const districtCode = String(envConfig.districtCode ?? "").trim();
  const classificationCode = String(envConfig.classificationCode ?? "").trim();

  if (!/^\d{4}$/.test(districtCode) || !/^\d{7}$/.test(classificationCode)) {
    return null;
  }

  const safeAmount = Math.max(100, Math.round(Number(amountMnt) || 0));
  const rawTaxType = String(envConfig.taxType ?? "").trim();
  const taxType: "1" | "2" | "3" =
    rawTaxType === "1" || rawTaxType === "2" || rawTaxType === "3"
      ? rawTaxType
      : "2";

  const rawCalcVat = envConfig.calculateVat;
  const parsedCalcVat =
    typeof rawCalcVat === "boolean"
      ? rawCalcVat
      : String(rawCalcVat ?? "")
            .trim()
            .toLowerCase() === "true"
        ? true
        : String(rawCalcVat ?? "")
              .trim()
              .toLowerCase() === "false"
          ? false
          : taxType === "1";

  const calculateVat = taxType === "1" ? parsedCalcVat : false;

  const rawCityRate = Number(envConfig.cityTaxRate ?? 0);
  const cityTaxRate =
    Number.isFinite(rawCityRate) && rawCityRate > 0 && rawCityRate <= 10
      ? rawCityRate
      : 0;

  const vatRate = calculateVat ? 0.1 : 0;
  const cityRateDecimal = cityTaxRate / 100;
  const divisor = 1 + vatRate + cityRateDecimal;

  const vatAmount = vatRate > 0 ? (safeAmount * vatRate) / divisor : 0;
  const cityTaxAmount =
    cityRateDecimal > 0 ? (safeAmount * cityRateDecimal) / divisor : 0;

  const taxes: QPayInvoiceTaxLineTax[] = [];
  if (vatAmount > 0) {
    taxes.push({
      tax_code: "VAT",
      description: "НӨАТ 10%",
      amount: vatAmount.toFixed(4),
      note: "VAT 10%",
    });
  }
  if (cityTaxAmount > 0) {
    taxes.push({
      tax_code: "CITY_TAX",
      description: `НХАТ ${cityTaxRate}%`,
      amount: cityTaxAmount.toFixed(4),
      note: `City tax ${cityTaxRate}%`,
    });
  }

  const safeLineDesc = sanitizeQPayInvoiceDescription(description, "CANDYXEN Quest");

  return {
    district_code: districtCode,
    tax_type: taxType,
    calculate_vat: calculateVat,
    lines: [
      {
        line_description: safeLineDesc,
        line_quantity: "1.0000",
        line_unit_price: safeAmount.toFixed(4),
        classification_code: classificationCode,
        ...(taxes.length > 0 ? { taxes } : {}),
      },
    ],
  };
}

export interface MappedQPayEbarimtError {
  status: number;
  code: string;
  message: string;
  alreadyCreated?: boolean;
}

/**
 * Maps raw QPay eBarimt error strings into structured HTTP statuses and clear Mongolian messages.
 */
export function mapQPayEbarimtError(rawError: unknown): MappedQPayEbarimtError {
  const raw =
    rawError instanceof Error ? rawError.message : String(rawError ?? "");
  const upper = raw.toUpperCase();

  if (
    upper.includes("EBARIMT_ALREADY_CREATED") ||
    upper.includes("ALREADY_CREATED") ||
    upper.includes("BARIMT_EXISTS")
  ) {
    return {
      status: 409,
      code: "EBARIMT_ALREADY_CREATED",
      alreadyCreated: true,
      message:
        "Энэ төлбөрт e-Баримт QPay дээр аль хэдийн үүссэн байна. Хуудсыг шинэчилж шалгах эсвэл тусламжид хандана уу.",
    };
  }

  if (upper.includes("PAYMENT_NOT_PAID") || upper.includes("NOT_PAID")) {
    return {
      status: 409,
      code: "PAYMENT_NOT_PAID",
      message:
        "Төлбөр QPay дээр хараахан баталгаажаагүй байгаа тул e-Баримт үүсгэх боломжгүй.",
    };
  }

  if (upper.includes("PAYMENT_NOTFOUND") || upper.includes("PAYMENT_NOT_FOUND")) {
    return {
      status: 404,
      code: "PAYMENT_NOTFOUND",
      message: "Төлбөрийн гүйлгээ QPay системээс олдсонгүй.",
    };
  }

  if (
    upper.includes("VALIDATIONERROR") ||
    upper.includes("VALIDATION_ERROR") ||
    upper.includes("INVALID_REGISTER") ||
    upper.includes("RECEIVER") ||
    upper.includes("TIN") ||
    upper.includes(":400:") ||
    upper.includes(":422:")
  ) {
    return {
      status: 400,
      code: "VALIDATION_ERROR",
      message:
        "Хүлээн авагчийн регистр эсвэл e-Баримтын мэдээлэл буруу байна. Дугаараа шалгаад дахин оролдоно уу.",
    };
  }

  if (
    upper.includes(":403:") ||
    upper.includes("QPAY_403_COOLDOWN") ||
    upper.includes("PERMISSION") ||
    upper.includes("FORBIDDEN")
  ) {
    return {
      status: 502,
      code: "QPAY_EBARIMT_PERMISSION",
      message:
        "QPay e-Баримт үйлчилгээний эрх эсвэл тохиргоо түр хязгаарлагдсан байна. Операторт мэдэгдэнэ үү.",
    };
  }

  return {
    status: 502,
    code: "QPAY_EBARIMT_ERROR",
    message: "e-Баримт үүсгэхэд алдаа гарлаа. Түр хүлээгээд дахин оролдоно уу.",
  };
}

/**
 * Safely maps DB row columns into canonical ebarimtStatus without misclassifying the transient `"ISSUING"` lock as `"issued"`.
 */
export function mapEbarimtStatusFromRow(
  rawStatus: unknown,
  rawEbarimtId: unknown
): "none" | "issued" | "cancelled" {
  if (
    rawStatus === "issued" ||
    rawStatus === "cancelled" ||
    rawStatus === "none"
  ) {
    return rawStatus;
  }
  if (typeof rawEbarimtId === "string") {
    const trimmed = rawEbarimtId.trim();
    if (trimmed && trimmed !== "ISSUING") {
      return "issued";
    }
  }
  return "none";
}

/**
 * Safely hydrates a persisted JSONB e-Barimt payload into EbarimtReceiptData.
 */
export function mapEbarimtDataFromRow(
  rawData: unknown,
  fallbackId?: unknown,
  fallbackDdtd?: unknown
): EbarimtReceiptData | null {
  if (!rawData || typeof rawData !== "object") {
    const id =
      typeof fallbackId === "string" &&
      fallbackId.trim() &&
      fallbackId.trim() !== "ISSUING"
        ? fallbackId.trim()
        : "";
    const ddtd =
      typeof fallbackDdtd === "string" ? fallbackDdtd.trim() : "";
    if (!id && !ddtd) return null;
    return {
      id: id || ddtd,
      ddtd: ddtd || undefined,
      barimtStatus: "PENDING",
      receiverType: "CITIZEN",
      amount: 0,
      vatAmount: 0,
      cityTaxAmount: 0,
    };
  }

  const obj = rawData as Record<string, unknown>;
  const id = String(
    obj.id ?? (typeof fallbackId === "string" ? fallbackId : "") ?? ""
  ).trim();
  const ddtd = String(
    obj.ddtd ??
      obj.ebarimt_receipt_id ??
      (typeof fallbackDdtd === "string" ? fallbackDdtd : "") ??
      ""
  ).trim();

  if (!id && !ddtd) return null;

  const rawReceiverType = String(
    obj.receiverType ?? obj.ebarimt_receiver_type ?? "CITIZEN"
  ).toUpperCase();

  const asNonEmptyStr = (v: unknown): string | undefined => {
    if (typeof v === "string" || typeof v === "number") {
      const s = String(v).trim();
      return s || undefined;
    }
    return undefined;
  };

  return {
    id: id || ddtd,
    ddtd: ddtd || undefined,
    barimtStatus:
      String(obj.barimtStatus ?? obj.barimt_status ?? "PENDING").trim() ||
      "PENDING",
    barimtStatusDate:
      asNonEmptyStr(obj.barimtStatusDate) ?? asNonEmptyStr(obj.barimt_status_date),
    status: typeof obj.status === "boolean" ? obj.status : undefined,
    receiverType: rawReceiverType === "COMPANY" ? "COMPANY" : "CITIZEN",
    receiver:
      asNonEmptyStr(obj.receiver) ?? asNonEmptyStr(obj.ebarimt_receiver),
    districtCode:
      asNonEmptyStr(obj.districtCode) ?? asNonEmptyStr(obj.ebarimt_district_code),
    merchantTin:
      asNonEmptyStr(obj.merchantTin) ?? asNonEmptyStr(obj.merchant_tin),
    merchantRegisterNo:
      asNonEmptyStr(obj.merchantRegisterNo) ??
      asNonEmptyStr(obj.merchant_register_no),
    taxType: asNonEmptyStr(obj.taxType) ?? asNonEmptyStr(obj.tax_type),
    lottery: asNonEmptyStr(obj.lottery) ?? asNonEmptyStr(obj.ebarimt_lottery),
    qrData: asNonEmptyStr(obj.qrData) ?? asNonEmptyStr(obj.ebarimt_qr_data),
    amount: Number(obj.amount ?? 0) || 0,
    vatAmount: Number(obj.vatAmount ?? obj.vat_amount ?? 0) || 0,
    cityTaxAmount: Number(obj.cityTaxAmount ?? obj.city_tax_amount ?? 0) || 0,
  };
}
