import "server-only";
import crypto from "node:crypto";
import {
  buildEbarimtInvoiceTaxFields,
  sanitizeQPayInvoiceDescription,
} from "@/lib/ebarimt";
import { timingSafeEqualHex } from "@/lib/security";
import type { EbarimtReceiptData, QPayPaymentReceipt } from "@/lib/types";

export type { EbarimtReceiptData, QPayPaymentReceipt };

export interface QPayBankLink {
  name: string;
  description: string;
  logo: string;
  link: string;
}

export interface QPayInvoiceRecord {
  invoiceId: string;
  senderInvoiceNo: string;
  amountMnt: number;
  orderId?: string;
  qrImage: string;
  qrText: string;
  shortUrl: string;
  urls: QPayBankLink[];
  paid: boolean;
  paidAmount: number;
  paymentId?: string;
  receipt?: QPayPaymentReceipt;
  createdAt: string;
}

export interface QPayP2PTransaction {
  id?: string;
  transaction_bank_code?: string;
  bank_code?: string;
  transaction_id?: string;
  transaction_no?: string;
  transaction_date?: string;
  transaction_amount?: string | number;
  transaction_currency?: string;
  account_bank_code?: string;
  account_bank_name?: string;
  account_number?: string;
  account_name?: string;
}

export interface QPayPaymentRow {
  payment_id?: string;
  payment_status?: string;
  payment_amount?: string | number;
  payment_date?: string;
  payment_wallet?: string;
  payment_type?: string;
  p2p_transactions?: QPayP2PTransaction[];
  card_transactions?: unknown[];
}

export function extractReceiptFromRow(
  row?: QPayPaymentRow,
  fallbackPaymentId?: string
): QPayPaymentReceipt | undefined {
  const paymentId = String(row?.payment_id ?? fallbackPaymentId ?? "").trim();
  if (!paymentId) return undefined;

  const p2p = Array.isArray(row?.p2p_transactions)
    ? row.p2p_transactions[0]
    : undefined;

  const bankCode =
    p2p?.transaction_bank_code ||
    p2p?.bank_code ||
    p2p?.account_bank_code ||
    undefined;
  const bankTransactionNo = p2p?.transaction_no || undefined;
  const bankTransactionId = p2p?.transaction_id || p2p?.id || undefined;

  return {
    paymentId,
    paymentWallet:
      typeof row?.payment_wallet === "string" && row.payment_wallet.trim()
        ? row.payment_wallet.trim()
        : undefined,
    paymentType:
      typeof row?.payment_type === "string" && row.payment_type.trim()
        ? row.payment_type.trim().toUpperCase()
        : p2p
          ? "P2P"
          : undefined,
    paidAt:
      typeof row?.payment_date === "string" && row.payment_date.trim()
        ? row.payment_date.trim()
        : p2p?.transaction_date,
    bankCode: bankCode?.trim() || undefined,
    bankTransactionNo: bankTransactionNo?.trim() || undefined,
    bankTransactionId: bankTransactionId?.trim() || undefined,
  };
}

interface QPayTokenCache {
  accessToken: string;
  refreshToken?: string;
  expiresAtSec: number;
  refreshExpiresAtSec: number;
}

interface QPayGlobalStore {
  __candyxenQpayTokenCache?: QPayTokenCache | null;
  __candyxenQpayTokenPromise?: Promise<string> | null;
  __candyxenQpayInvoices?: Map<string, QPayInvoiceRecord>;
  __candyxenQpay403Cooldown?: Map<string, number>;
}

const g = globalThis as unknown as QPayGlobalStore;
const MAX_CACHED_INVOICES = 500;
const QPAY_403_COOLDOWN_MS = 60_000;

function get403CooldownMap(): Map<string, number> {
  if (!g.__candyxenQpay403Cooldown) {
    g.__candyxenQpay403Cooldown = new Map<string, number>();
  }
  return g.__candyxenQpay403Cooldown;
}

function getQPayCooldownPrefix(normalizedPath: string): string {
  const parts = normalizedPath.split("?")[0].split("/").filter(Boolean);
  if (parts.length >= 3 && parts[1] === "payment" && parts[2] === "refund") {
    return "/v2/payment/refund";
  }
  if (parts.length >= 2) {
    return `/${parts[0]}/${parts[1]}`;
  }
  return normalizedPath;
}

function getInvoiceMap(): Map<string, QPayInvoiceRecord> {
  if (!g.__candyxenQpayInvoices) {
    g.__candyxenQpayInvoices = new Map<string, QPayInvoiceRecord>();
  }
  return g.__candyxenQpayInvoices;
}

function cacheInvoice(rec: QPayInvoiceRecord) {
  const map = getInvoiceMap();
  if (map.size >= MAX_CACHED_INVOICES && !map.has(rec.senderInvoiceNo)) {
    const oldest = map.keys().next().value;
    if (oldest) map.delete(oldest);
  }
  map.set(rec.senderInvoiceNo, rec);
}

export function getCachedQPayInvoice(
  senderInvoiceNo: string
): QPayInvoiceRecord | undefined {
  return getInvoiceMap().get(senderInvoiceNo.trim().toUpperCase());
}

export function markCachedQPayInvoicePaid(
  senderInvoiceNo: string,
  paidAmount: number,
  paymentId?: string,
  receipt?: QPayPaymentReceipt
): void {
  const key = senderInvoiceNo.trim().toUpperCase();
  if (!key) return;
  const existing = getInvoiceMap().get(key);
  if (existing) {
    cacheInvoice({
      ...existing,
      paid: true,
      paidAmount: Math.max(existing.paidAmount, paidAmount),
      paymentId: paymentId ?? receipt?.paymentId ?? existing.paymentId,
      receipt: receipt ?? existing.receipt,
    });
    return;
  }
  cacheInvoice({
    invoiceId: "",
    senderInvoiceNo: key,
    amountMnt: Math.max(0, Math.round(paidAmount)),
    qrImage: "",
    qrText: "",
    shortUrl: "",
    urls: [],
    paid: true,
    paidAmount: Math.max(0, Math.round(paidAmount)),
    paymentId: paymentId ?? receipt?.paymentId,
    receipt,
    createdAt: new Date().toISOString(),
  });
}

export function getQPayConfig() {
  const baseUrl = (process.env.QPAY_BASE_URL?.trim() || "https://merchant.qpay.mn").replace(
    /\/+$/,
    ""
  );
  const username = process.env.QPAY_USERNAME?.trim() ?? "";
  const password = process.env.QPAY_PASSWORD?.trim() ?? "";
  const invoiceCode = process.env.QPAY_INVOICE_CODE?.trim() ?? "";
  const callbackSecret =
    process.env.QPAY_CALLBACK_SECRET?.trim() ||
    process.env.ADMIN_SESSION_SECRET?.trim() ||
    "";

  return { baseUrl, username, password, invoiceCode, callbackSecret };
}

export function getQPayEbarimtTaxConfig() {
  return {
    districtCode: process.env.QPAY_DISTRICT_CODE?.trim() ?? "",
    taxType: process.env.QPAY_TAX_TYPE?.trim() ?? "",
    classificationCode: process.env.QPAY_CLASSIFICATION_CODE?.trim() ?? "",
    calculateVat: process.env.QPAY_CALCULATE_VAT?.trim() ?? "",
    cityTaxRate: process.env.QPAY_CITY_TAX_RATE?.trim() ?? "0",
  };
}

export function isQPayConfigured(): boolean {
  const { username, password, invoiceCode } = getQPayConfig();
  return Boolean(username && password && invoiceCode);
}

export function signQPayCallbackRef(ref: string): string {
  const { callbackSecret } = getQPayConfig();
  if (!callbackSecret) return "";
  return crypto
    .createHmac("sha256", callbackSecret)
    .update(`qpay-cb:${ref.trim().toUpperCase()}`)
    .digest("hex")
    .toLowerCase();
}

export function verifyQPayCallbackSig(ref: string, sig: string): boolean {
  const expected = signQPayCallbackRef(ref);
  if (!expected || !sig) return false;
  return timingSafeEqualHex(sig, expected);
}

/**
 * QPay V2 docs specify `expires_in` and `refresh_expires_in` are Unix timestamps (seconds),
 * not remaining duration. Normalize defensively in case an environment sends relative seconds.
 */
function normalizeExpiryEpochSec(raw: unknown, fallbackTtlSec: number): number {
  const nowSec = Math.floor(Date.now() / 1000);
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return nowSec + fallbackTtlSec;
  if (n > 1_000_000_000) return Math.floor(n);
  return nowSec + Math.floor(n);
}

async function fetchNewQPayToken(): Promise<string> {
  const { baseUrl, username, password } = getQPayConfig();
  if (!username || !password) {
    throw new Error("QPAY_CREDENTIALS_MISSING");
  }

  const basicAuth = Buffer.from(`${username}:${password}`, "utf8").toString(
    "base64"
  );
  const resp = await fetch(`${baseUrl}/v2/auth/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${basicAuth}`,
      Accept: "application/json",
    },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });

  const data = (await resp.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    refresh_expires_in?: number;
    message?: string;
    error?: string;
  };

  if (!resp.ok || !data.access_token) {
    throw new Error(
      `QPAY_AUTH_FAILED:${resp.status}:${data.message ?? data.error ?? "unknown"}`
    );
  }

  g.__candyxenQpayTokenCache = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAtSec: normalizeExpiryEpochSec(data.expires_in, 3600),
    refreshExpiresAtSec: normalizeExpiryEpochSec(
      data.refresh_expires_in,
      7200
    ),
  };

  return data.access_token;
}

async function refreshQPayToken(refreshToken: string): Promise<string | null> {
  const { baseUrl } = getQPayConfig();
  try {
    const resp = await fetch(`${baseUrl}/v2/auth/refresh`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${refreshToken}`,
        Accept: "application/json",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    if (!resp.ok) return null;
    const data = (await resp.json().catch(() => ({}))) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      refresh_expires_in?: number;
    };
    if (!data.access_token) return null;

    g.__candyxenQpayTokenCache = {
      accessToken: data.access_token,
      refreshToken: data.refresh_token ?? refreshToken,
      expiresAtSec: normalizeExpiryEpochSec(data.expires_in, 3600),
      refreshExpiresAtSec: normalizeExpiryEpochSec(
        data.refresh_expires_in,
        7200
      ),
    };
    return data.access_token;
  } catch {
    return null;
  }
}

export async function getQPayAccessToken(forceFresh = false): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000);
  const cached = g.__candyxenQpayTokenCache;

  if (!forceFresh && cached && cached.expiresAtSec > nowSec + 60) {
    return cached.accessToken;
  }

  if (g.__candyxenQpayTokenPromise) {
    return g.__candyxenQpayTokenPromise;
  }

  g.__candyxenQpayTokenPromise = (async () => {
    try {
      if (
        !forceFresh &&
        cached?.refreshToken &&
        cached.refreshExpiresAtSec > nowSec + 60
      ) {
        const refreshed = await refreshQPayToken(cached.refreshToken);
        if (refreshed) return refreshed;
      }
      return await fetchNewQPayToken();
    } finally {
      g.__candyxenQpayTokenPromise = null;
    }
  })();

  return g.__candyxenQpayTokenPromise;
}

export async function qpayAuthedFetch(
  path: string,
  init: RequestInit = {}
): Promise<Response> {
  const { baseUrl } = getQPayConfig();
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const prefix = getQPayCooldownPrefix(normalizedPath);
  const cooldownMap = get403CooldownMap();
  const cooldownUntil = cooldownMap.get(prefix) ?? 0;

  if (cooldownUntil > Date.now()) {
    return new Response(
      JSON.stringify({
        error: "QPAY_403_COOLDOWN",
        message: "QPay endpoint temporarily in 403 cooldown",
      }),
      {
        status: 403,
        headers: { "Content-Type": "application/json" },
      }
    );
  }

  const doRequest = (token: string) =>
    fetch(`${baseUrl}${normalizedPath}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        ...(init.headers ?? {}),
        Authorization: `Bearer ${token}`,
      },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });

  const token = await getQPayAccessToken(false);
  const firstResp = await doRequest(token);

  // Retry at most once on 401/403 per QPay V2 documentation
  if (firstResp.status === 401 || firstResp.status === 403) {
    g.__candyxenQpayTokenCache = null;
    const freshToken = await getQPayAccessToken(true);
    const retryResp = await doRequest(freshToken);
    if (firstResp.status === 403 && retryResp.status === 403) {
      cooldownMap.set(prefix, Date.now() + QPAY_403_COOLDOWN_MS);
    } else if (retryResp.ok) {
      cooldownMap.delete(prefix);
    }
    return retryResp;
  }

  if (firstResp.ok && cooldownMap.has(prefix)) {
    cooldownMap.delete(prefix);
  }

  return firstResp;
}

function buildCallbackUrl(
  senderInvoiceNo: string,
  callbackBaseUrl?: string
): string {
  const rawBase = (
    process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
    callbackBaseUrl?.trim() ||
    "https://quest.candyxen.com"
  ).replace(/\/+$/, "");
  const sig = signQPayCallbackRef(senderInvoiceNo);
  return `${rawBase}/api/qpay/callback?ref=${encodeURIComponent(senderInvoiceNo)}&sig=${encodeURIComponent(sig)}`;
}

export async function createQPayInvoice(params: {
  senderInvoiceNo: string;
  amountMnt: number;
  description: string;
  receiverCode?: string;
  orderId?: string;
  callbackBaseUrl?: string;
  /** Canonical order payment_ref used in callback_url signature (defaults to senderInvoiceNo) */
  callbackRef?: string;
  /** Force creating a fresh QPay invoice instead of returning cached record */
  forceNew?: boolean;
}): Promise<QPayInvoiceRecord> {
  const senderNo = params.senderInvoiceNo.trim().toUpperCase();
  const cacheKey = (params.callbackRef ?? senderNo).trim().toUpperCase();
  if (!params.forceNew) {
    const existing = getCachedQPayInvoice(cacheKey);
    if (existing && existing.amountMnt === params.amountMnt) {
      return existing;
    }
  }

  const { invoiceCode } = getQPayConfig();
  if (!invoiceCode) {
    throw new Error("QPAY_INVOICE_CODE_MISSING");
  }

  const safeAmount = Math.max(100, Math.round(Number(params.amountMnt)));
  const cleanDesc = sanitizeQPayInvoiceDescription(
    params.description,
    `CANDYXEN Quest ${cacheKey}`
  );
  const cleanReceiver =
    (params.receiverCode ?? "terminal").trim().slice(0, 45) || "terminal";
  const callbackUrl = buildCallbackUrl(cacheKey, params.callbackBaseUrl);
  const taxPayload = buildEbarimtInvoiceTaxFields(
    safeAmount,
    cleanDesc,
    getQPayEbarimtTaxConfig()
  );

  const invoiceBody: Record<string, unknown> = {
    invoice_code: invoiceCode,
    sender_invoice_no: senderNo,
    invoice_receiver_code: cleanReceiver,
    invoice_description: cleanDesc,
    amount: safeAmount,
    callback_url: callbackUrl,
    ...(taxPayload ?? {}),
  };

  const resp = await qpayAuthedFetch("/v2/invoice", {
    method: "POST",
    body: JSON.stringify(invoiceBody),
  });

  const data = (await resp.json().catch(() => ({}))) as {
    invoice_id?: string;
    qr_image?: string;
    qr_text?: string;
    qPay_shortUrl?: string;
    urls?: QPayBankLink[];
    message?: string;
    error?: string;
  };

  if (!resp.ok || !data.invoice_id || !data.qr_image) {
    throw new Error(
      `QPAY_INVOICE_FAILED:${resp.status}:${data.message ?? data.error ?? "unknown"}`
    );
  }

  // Keep QPay's returned deeplink array unmodified as required by QPay docs
  const record: QPayInvoiceRecord = {
    invoiceId: String(data.invoice_id),
    senderInvoiceNo: cacheKey,
    amountMnt: safeAmount,
    orderId: params.orderId,
    qrImage: String(data.qr_image),
    qrText: String(data.qr_text ?? ""),
    shortUrl: String(data.qPay_shortUrl ?? ""),
    urls: Array.isArray(data.urls) ? data.urls : [],
    paid: false,
    paidAmount: 0,
    createdAt: new Date().toISOString(),
  };

  cacheInvoice(record);
  return record;
}

export async function checkQPayPayment(params: {
  invoiceId?: string;
  senderInvoiceNo?: string;
  expectedAmountMnt?: number;
}): Promise<{
  paid: boolean;
  paidAmount: number;
  paymentId?: string;
  receipt?: QPayPaymentReceipt;
  invoiceId: string;
  rows: QPayPaymentRow[];
}> {
  const senderNo = params.senderInvoiceNo?.trim().toUpperCase();
  const cached = senderNo ? getCachedQPayInvoice(senderNo) : undefined;
  const resolvedInvoiceId = (params.invoiceId?.trim() || cached?.invoiceId || "").trim();

  if (!resolvedInvoiceId) {
    throw new Error("QPAY_INVOICE_ID_MISSING");
  }

  const resp = await qpayAuthedFetch("/v2/payment/check", {
    method: "POST",
    body: JSON.stringify({
      object_type: "INVOICE",
      object_id: resolvedInvoiceId,
      offset: { page_number: 1, page_limit: 100 },
    }),
  });

  if (resp.status === 422) {
    return {
      paid: false,
      paidAmount: 0,
      invoiceId: resolvedInvoiceId,
      rows: [],
    };
  }

  const data = (await resp.json().catch(() => ({}))) as {
    count?: number;
    paid_amount?: number;
    rows?: QPayPaymentRow[];
    message?: string;
    error?: string;
  };

  if (!resp.ok) {
    throw new Error(
      `QPAY_CHECK_FAILED:${resp.status}:${data.message ?? data.error ?? "unknown"}`
    );
  }

  const rows = Array.isArray(data.rows) ? data.rows : [];
  const paidRows = rows.filter(
    (r) => String(r.payment_status ?? "").toUpperCase() === "PAID"
  );
  const summedRows = paidRows.reduce(
    (sum, r) => sum + (Number(r.payment_amount ?? 0) || 0),
    0
  );
  const paidAmount = Math.max(Number(data.paid_amount ?? 0) || 0, summedRows);
  const expectedAmount = Math.max(
    1,
    params.expectedAmountMnt ?? cached?.amountMnt ?? 1
  );
  const paid = paidAmount > 0 && paidAmount >= expectedAmount;
  const paymentId = paidRows[0]?.payment_id;
  const receipt = paid ? extractReceiptFromRow(paidRows[0], paymentId) : undefined;

  if (cached && paid) {
    cacheInvoice({
      ...cached,
      paid: true,
      paidAmount,
      paymentId,
      receipt,
    });
  }

  return {
    paid,
    paidAmount,
    paymentId,
    receipt,
    invoiceId: resolvedInvoiceId,
    rows,
  };
}

export async function getQPayPaymentById(paymentId: string): Promise<{
  paid: boolean;
  paidAmount: number;
  paymentStatus?: string;
  objectId?: string;
  senderInvoiceNo?: string;
  receipt?: QPayPaymentReceipt;
}> {
  const cleanId = paymentId.trim();
  if (!cleanId) return { paid: false, paidAmount: 0 };

  const resp = await qpayAuthedFetch(
    `/v2/payment/${encodeURIComponent(cleanId)}`,
    { method: "GET" }
  );
  if (!resp.ok) return { paid: false, paidAmount: 0 };

  const data = (await resp.json().catch(() => ({}))) as QPayPaymentRow & {
    object_id?: string;
    sender_invoice_no?: string;
    invoice_no?: string;
  };

  const paymentStatus = String(data.payment_status ?? "").toUpperCase();
  const paid = paymentStatus === "PAID";
  const paidAmount = Number(data.payment_amount ?? 0) || 0;
  const isValidPaid = paid && paidAmount > 0;
  const rawSender =
    typeof data.sender_invoice_no === "string"
      ? data.sender_invoice_no
      : typeof data.invoice_no === "string"
        ? data.invoice_no
        : undefined;
  return {
    paid: isValidPaid,
    paidAmount,
    paymentStatus: paymentStatus || undefined,
    objectId: typeof data.object_id === "string" ? data.object_id : undefined,
    senderInvoiceNo: rawSender ? rawSender.trim().toUpperCase() : undefined,
    receipt: isValidPaid ? extractReceiptFromRow(data, cleanId) : undefined,
  };
}

/**
 * Calls QPay V2 `DELETE /v2/payment/refund/{payment_id}`.
 * Per QPay V2 docs, automatic API refund only supports full CARD refunds;
 * P2P bank transfers return an error from QPay and must be refunded via bank
 * back strictly to the original sending bank account verified on statement.
 */
export async function refundQPayPayment(
  paymentId: string,
  note?: string
): Promise<{
  ok: boolean;
  status: number;
  message: string;
  definitiveRejection?: boolean;
}> {
  const cleanId = paymentId.trim();
  if (!cleanId) {
    return { ok: false, status: 400, message: "QPay payment_id шаардлагатай." };
  }

  const resp = await qpayAuthedFetch(
    `/v2/payment/refund/${encodeURIComponent(cleanId)}`,
    {
      method: "DELETE",
      body: JSON.stringify({
        note: (note ?? "Campaign unfilled refund").trim().slice(0, 200),
      }),
    }
  );

  const data = (await resp.json().catch(() => null)) as {
    message?: string;
    error?: string;
  } | null;
  const hasParsedRejection = Boolean(
    data &&
      typeof data === "object" &&
      ((typeof data.message === "string" && data.message.trim()) ||
        (typeof data.error === "string" && data.error.trim()))
  );

  if (
    resp.ok &&
    data &&
    typeof data === "object" &&
    !Array.isArray(data) &&
    Object.keys(data).length > 0
  ) {
    return {
      ok: true,
      status: resp.status,
      message: data.message ?? "QPay картын буцаалт амжилттай хийгдлээ.",
    };
  }

  return {
    ok: false,
    status: resp.status,
    definitiveRejection:
      hasParsedRejection && [400, 401, 403, 404, 422].includes(resp.status),
    message:
      data?.message ??
      data?.error ??
      `QPay API буцаалтын хариу тодорхойгүй (${resp.status}). Төлөвийг QPay-ээс баталгаажуулна уу.`,
  };
}

export async function cancelQPayInvoice(invoiceId: string): Promise<boolean> {
  const cleanId = invoiceId.trim();
  if (!cleanId) return false;
  const resp = await qpayAuthedFetch(
    `/v2/invoice/${encodeURIComponent(cleanId)}`,
    { method: "DELETE" }
  );
  if (resp.ok) {
    const map = getInvoiceMap();
    for (const [k, v] of map.entries()) {
      if (v.invoiceId === cleanId) {
        map.delete(k);
        break;
      }
    }
  }
  return resp.ok;
}

export interface QPayEbarimtResult extends EbarimtReceiptData {
  raw: Record<string, unknown>;
}

export async function createQPayEbarimt(params: {
  paymentId: string;
  receiverType: "CITIZEN" | "COMPANY";
  receiver?: string;
}): Promise<QPayEbarimtResult> {
  const paymentId = params.paymentId.trim();
  if (!paymentId) {
    throw new Error("PAYMENT_ID_REQUIRED");
  }

  const body: Record<string, unknown> = {
    payment_id: paymentId,
    ebarimt_receiver_type: params.receiverType,
  };
  const cleanReceiver = params.receiver?.trim();
  if (cleanReceiver) {
    body.ebarimt_receiver = cleanReceiver;
  }

  const resp = await qpayAuthedFetch("/v2/ebarimt_v3/create", {
    method: "POST",
    body: JSON.stringify(body),
  });

  const data = (await resp.json().catch(() => ({}))) as Record<
    string,
    unknown
  > & {
    id?: string;
    ebarimt_receipt_id?: string;
    barimt_status?: string;
    barimt_status_date?: string;
    status?: boolean;
    ebarimt_receiver_type?: string;
    ebarimt_receiver?: string;
    ebarimt_district_code?: string;
    merchant_tin?: string;
    merchant_register_no?: string;
    tax_type?: string;
    ebarimt_lottery?: string;
    ebarimt_qr_data?: string;
    amount?: number | string;
    vat_amount?: number | string;
    city_tax_amount?: number | string;
    message?: string;
    error?: string;
  };

  if (!resp.ok || !data.id || data.status === false) {
    const errCode =
      typeof data.error === "string" && data.error.trim()
        ? data.error.trim()
        : "";
    const errMsg =
      typeof data.message === "string" && data.message.trim()
        ? data.message.trim()
        : "";
    const detail = [errCode, errMsg].filter(Boolean).join(" ") || "unknown";
    throw new Error(`QPAY_EBARIMT_FAILED:${resp.status}:${detail}`);
  }

  const asNonEmptyStr = (v: unknown): string | undefined => {
    if (typeof v === "string" || typeof v === "number") {
      const s = String(v).trim();
      return s || undefined;
    }
    return undefined;
  };

  const rawBarimtStatus =
    typeof data.barimt_status === "string" ? data.barimt_status.trim() : "";

  return {
    id: String(data.id),
    ddtd: asNonEmptyStr(data.ebarimt_receipt_id),
    barimtStatus: rawBarimtStatus || "PENDING",
    barimtStatusDate: asNonEmptyStr(data.barimt_status_date),
    status: typeof data.status === "boolean" ? data.status : true,
    receiverType:
      String(data.ebarimt_receiver_type ?? params.receiverType).toUpperCase() ===
      "COMPANY"
        ? "COMPANY"
        : "CITIZEN",
    receiver: asNonEmptyStr(data.ebarimt_receiver) ?? cleanReceiver,
    districtCode: asNonEmptyStr(data.ebarimt_district_code),
    merchantTin: asNonEmptyStr(data.merchant_tin),
    merchantRegisterNo: asNonEmptyStr(data.merchant_register_no),
    taxType: asNonEmptyStr(data.tax_type),
    lottery: asNonEmptyStr(data.ebarimt_lottery),
    qrData: asNonEmptyStr(data.ebarimt_qr_data),
    amount: Number(data.amount ?? 0) || 0,
    vatAmount: Number(data.vat_amount ?? 0) || 0,
    cityTaxAmount: Number(data.city_tax_amount ?? 0) || 0,
    raw: data,
  };
}

/**
 * Cancels an issued QPay eBarimt 3.0 receipt (`DELETE /v2/ebarimt_v3/{payment_id}`).
 * Mandatory tax compliance step before processing a bank refund on orders that already issued an e-Barimt.
 */
export async function cancelQPayEbarimt(
  paymentId: string,
  note?: string
): Promise<{
  ok: boolean;
  status: number;
  message: string;
  errorCode?: string;
  barimtStatus?: string;
}> {
  const cleanId = paymentId.trim();
  if (!cleanId) {
    return {
      ok: false,
      status: 400,
      message: "Цуцлах QPay payment_id шаардлагатай.",
      errorCode: "PAYMENT_ID_REQUIRED",
    };
  }

  const cleanNote = String(note ?? "Order refund cancellation")
    .trim()
    .slice(0, 200);

  const resp = await qpayAuthedFetch(
    `/v2/ebarimt_v3/${encodeURIComponent(cleanId)}`,
    {
      method: "DELETE",
      body: JSON.stringify({ note: cleanNote || "Order refund cancellation" }),
    }
  );

  const data = (await resp.json().catch(() => ({}))) as {
    status?: boolean;
    barimt_status?: string;
    amount?: number | string;
    message?: string;
    error?: string;
  };

  const hasZeroAmount =
    data.amount !== undefined &&
    data.amount !== null &&
    String(data.amount).trim() !== "" &&
    Number(data.amount) === 0;

  const confirmedCancelled =
    resp.ok &&
    (data.status === false ||
      /^CANCEL/i.test(String(data.barimt_status ?? "")) ||
      hasZeroAmount);

  if (confirmedCancelled) {
    return {
      ok: true,
      status: resp.status,
      barimtStatus: String(data.barimt_status ?? "CANCELLED"),
      message: `e-Баримт амжилттай цуцлагдлаа (${data.barimt_status ?? "CANCELLED"}).`,
    };
  }

  if (resp.ok && !confirmedCancelled) {
    return {
      ok: false,
      status: 502,
      errorCode: "UNCONFIRMED_CANCELLATION",
      message:
        "QPay eBarimt цуцлалтын хариу баталгаажсангүй (CANCELLED төлөв ирээгүй). ebarimt.mn самбараас шалгана уу.",
    };
  }

  const rawCode =
    typeof data.error === "string" && data.error.trim()
      ? data.error.trim()
      : undefined;

  return {
    ok: false,
    status: resp.status,
    errorCode: rawCode,
    message:
      data.message ??
      data.error ??
      `QPay eBarimt цуцлалт амжилтгүй (${resp.status}). ebarimt.mn самбараас гараар шалгана уу.`,
  };
}
