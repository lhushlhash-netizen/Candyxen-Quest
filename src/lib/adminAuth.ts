import "server-only";
import crypto from "node:crypto";
import {
  getClientIp,
  isAllowedPostbackIp,
  timingSafeEqualHex,
} from "@/lib/security";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export const ADMIN_COOKIE_NAME =
  process.env.NODE_ENV === "production"
    ? "__Host-daalgavar_admin"
    : "daalgavar_admin_session";

export const ADMIN_SESSION_TTL_SECONDS = 4 * 60 * 60; // 4 цаг

export type AdminAuditEventType =
  | "login_success"
  | "login_failed"
  | "login_locked"
  | "logout"
  | "ip_blocked"
  | "turnstile_failed";

export interface AdminAuditEntry {
  id: string;
  event: AdminAuditEventType;
  ip: string;
  maskedEmail: string;
  userAgent: string;
  reason?: string;
  timestamp: string;
}

const globalAdminSec = globalThis as typeof globalThis & {
  __daalgavarRevokedAdminJtis?: Map<string, number>;
  __daalgavarAdminAudit?: AdminAuditEntry[];
};

function getRevokedJtiMap(): Map<string, number> {
  if (!globalAdminSec.__daalgavarRevokedAdminJtis) {
    globalAdminSec.__daalgavarRevokedAdminJtis = new Map();
  }
  const now = Date.now();
  for (const [jti, exp] of globalAdminSec.__daalgavarRevokedAdminJtis.entries()) {
    if (exp <= now) {
      globalAdminSec.__daalgavarRevokedAdminJtis.delete(jti);
    }
  }
  return globalAdminSec.__daalgavarRevokedAdminJtis;
}

export function maskEmailForAudit(email: string): string {
  const clean = email.trim().toLowerCase();
  const atIdx = clean.indexOf("@");
  if (atIdx <= 1) return "***";
  return `${clean[0]}***${clean.slice(atIdx)}`;
}

export function recordAdminAuditEvent(entry: {
  event: AdminAuditEventType;
  ip: string;
  email?: string;
  userAgent?: string | null;
  reason?: string;
}): void {
  if (!globalAdminSec.__daalgavarAdminAudit) {
    globalAdminSec.__daalgavarAdminAudit = [];
  }
  const log: AdminAuditEntry = {
    id: crypto.randomBytes(8).toString("hex"),
    event: entry.event,
    ip: entry.ip,
    maskedEmail: entry.email ? maskEmailForAudit(entry.email) : "-",
    userAgent: String(entry.userAgent ?? "unknown").slice(0, 96),
    reason: entry.reason,
    timestamp: new Date().toISOString(),
  };
  globalAdminSec.__daalgavarAdminAudit.unshift(log);
  if (globalAdminSec.__daalgavarAdminAudit.length > 50) {
    globalAdminSec.__daalgavarAdminAudit.length = 50;
  }
}

export function getAdminAuditLogs(): AdminAuditEntry[] {
  return [...(globalAdminSec.__daalgavarAdminAudit ?? [])];
}

export async function recordAdminAuditEventAsync(entry: {
  event: AdminAuditEventType;
  ip: string;
  email?: string;
  userAgent?: string | null;
  reason?: string;
}): Promise<void> {
  recordAdminAuditEvent(entry);
  const supabase = createSupabaseAdminClient();
  if (!supabase) return;
  try {
    await supabase.from("admin_audit_logs").insert({
      event: entry.event,
      ip: entry.ip,
      masked_email: entry.email ? maskEmailForAudit(entry.email) : "-",
      user_agent: String(entry.userAgent ?? "unknown").slice(0, 96),
      reason: entry.reason ?? null,
    });
  } catch {
    // Keep non-blocking on transient DB issues
  }
}

export async function getAdminAuditLogsAsync(): Promise<AdminAuditEntry[]> {
  const supabase = createSupabaseAdminClient();
  if (!supabase) return getAdminAuditLogs();
  try {
    const { data, error } = await supabase
      .from("admin_audit_logs")
      .select("id, event, ip, masked_email, user_agent, reason, created_at")
      .order("created_at", { ascending: false })
      .limit(50);
    if (error || !Array.isArray(data)) return getAdminAuditLogs();
    return data.map((row) => ({
      id: String(row.id),
      event: String(row.event) as AdminAuditEventType,
      ip: String(row.ip),
      maskedEmail: String(row.masked_email ?? "-"),
      userAgent: String(row.user_agent ?? "unknown"),
      reason: row.reason ? String(row.reason) : undefined,
      timestamp: String(row.created_at),
    }));
  } catch {
    return getAdminAuditLogs();
  }
}

export function getAdminEmail(): string {
  return (process.env.ADMIN_EMAIL ?? "").trim().toLowerCase();
}

export function getAdminPasswordHash(): string {
  return (process.env.ADMIN_PASSWORD_HASH ?? "").trim();
}

export function isAdminAuthConfigured(): boolean {
  const email = getAdminEmail();
  const hash = getAdminPasswordHash();
  const secret = process.env.ADMIN_SESSION_SECRET ?? "";
  return Boolean(email && hash.startsWith("scrypt:") && secret.length >= 16);
}

/**
 * Generates a salted scrypt password hash using colon delimiters so dotenv
 * never interprets `$` characters inside `.env.local`.
 */
export function hashAdminPassword(password: string): string {
  const normalized = password.normalize("NFKC");
  const salt = crypto.randomBytes(16).toString("hex");
  const N = 16384;
  const r = 8;
  const p = 1;
  const derived = crypto
    .scryptSync(normalized, salt, 64, { N, r, p })
    .toString("hex");
  return `scrypt:${N}:${r}:${p}:${salt}:${derived}`;
}

export function verifyAdminPassword(
  password: string,
  storedHash: string
): boolean {
  if (!password || !storedHash) return false;
  const parts = storedHash.split(":");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;

  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const salt = parts[4];
  const expectedHex = parts[5];

  if (
    !Number.isInteger(N) ||
    N < 16384 ||
    N > 131072 ||
    !Number.isInteger(r) ||
    r < 1 ||
    !Number.isInteger(p) ||
    p < 1 ||
    !/^[0-9a-f]{32}$/i.test(salt) ||
    !/^[0-9a-f]{128}$/i.test(expectedHex)
  ) {
    return false;
  }

  try {
    const derived = crypto.scryptSync(password.normalize("NFKC"), salt, 64, {
      N,
      r,
      p,
    });
    const expectedBuf = Buffer.from(expectedHex, "hex");
    if (derived.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derived, expectedBuf);
  } catch {
    return false;
  }
}

export function runDummyScrypt(): void {
  crypto.scryptSync(
    "dummy-constant-timing-pad",
    "00112233445566778899aabbccddeeff",
    64,
    { N: 16384, r: 8, p: 1 }
  );
}

export function isAdminTotpEnabled(): boolean {
  const secret = (process.env.ADMIN_TOTP_SECRET ?? "")
    .replace(/[\s-]/g, "")
    .toUpperCase();
  return secret.length >= 16;
}

function decodeBase32(base32: string): Buffer | null {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const clean = base32.replace(/=+$/, "").replace(/[\s-]/g, "").toUpperCase();
  if (!clean) return null;

  let bits = 0;
  let value = 0;
  const out: number[] = [];

  for (const ch of clean) {
    const idx = alphabet.indexOf(ch);
    if (idx === -1) return null;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

function generateTotpAtCounter(key: Buffer, counter: number): string {
  const buf = Buffer.alloc(8);
  let tmp = counter;
  for (let i = 7; i >= 0; i -= 1) {
    buf[i] = tmp & 0xff;
    tmp = Math.floor(tmp / 256);
  }
  const hmac = crypto.createHmac("sha1", key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const codeInt =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(codeInt % 1_000_000).padStart(6, "0");
}

function findMatchingTotpStep(
  codeRaw: string,
  secretOverride?: string,
  nowMs = Date.now()
): number | null {
  const secretStr = (
    secretOverride ??
    process.env.ADMIN_TOTP_SECRET ??
    ""
  ).trim();
  const key = decodeBase32(secretStr);
  if (!key || key.length < 10) return null;

  const cleanCode = codeRaw.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(cleanCode)) return null;

  const currentStep = Math.floor(nowMs / 1000 / 30);
  const candBuf = Buffer.from(cleanCode, "utf8");

  for (const offset of [-1, 0, 1]) {
    const step = currentStep + offset;
    const expected = generateTotpAtCounter(key, step);
    const expBuf = Buffer.from(expected, "utf8");
    if (crypto.timingSafeEqual(candBuf, expBuf)) {
      return step;
    }
  }
  return null;
}

export function verifyAdminTotp(
  codeRaw: string,
  secretOverride?: string,
  nowMs = Date.now()
): boolean {
  return findMatchingTotpStep(codeRaw, secretOverride, nowMs) !== null;
}

export async function consumeAdminTotpAsync(codeRaw: string): Promise<boolean> {
  const matchedStep = findMatchingTotpStep(codeRaw);
  if (matchedStep === null) return false;
  const cleanCode = codeRaw.replace(/\s+/g, "");
  const replayKey = `totp:${matchedStep}:${shortBindingHash(cleanCode)}`;
  const supabase = createSupabaseAdminClient();
  if (!supabase) return false;
  try {
    const { error } = await supabase.from("admin_revoked_sessions").insert({
      jti: replayKey,
      expires_at: new Date(Date.now() + 120_000).toISOString(),
    });
    return !error;
  } catch {
    return false;
  }
}

function shortBindingHash(value: string): string {
  return crypto
    .createHash("sha256")
    .update(value)
    .digest("hex")
    .slice(0, 16)
    .toLowerCase();
}

export function createAdminSessionToken(params: {
  email: string;
  userAgent: string;
  secret: string;
}): string {
  const now = Date.now();
  const expiresAt = now + ADMIN_SESSION_TTL_SECONDS * 1000;
  const jti = crypto.randomBytes(16).toString("hex");
  const emailHash = shortBindingHash(params.email.trim().toLowerCase());
  const uaHash = shortBindingHash(params.userAgent.trim() || "unknown");
  const payload = `v2.${emailHash}.${uaHash}.${now}.${expiresAt}.${jti}`;
  const sig = crypto
    .createHmac("sha256", params.secret)
    .update(payload)
    .digest("hex")
    .toLowerCase();
  return `${payload}.${sig}`;
}

export function verifyAdminSessionToken(
  token: string | undefined,
  opts: {
    email: string;
    userAgent: string;
    secret: string | undefined;
  }
): boolean {
  if (!token || !opts.email || !opts.secret || opts.secret.length < 16) {
    return false;
  }
  const parts = token.split(".");
  if (parts.length !== 7) return false;

  const [version, emailHash, uaHash, issuedAtStr, expiresAtStr, jti, sig] =
    parts;
  if (
    version !== "v2" ||
    !/^[0-9a-f]{16}$/i.test(emailHash) ||
    !/^[0-9a-f]{16}$/i.test(uaHash) ||
    !/^\d+$/.test(issuedAtStr) ||
    !/^\d+$/.test(expiresAtStr) ||
    !/^[0-9a-f]{32}$/i.test(jti) ||
    !/^[0-9a-f]{64}$/i.test(sig)
  ) {
    return false;
  }

  const expiresAt = Number(expiresAtStr);
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
    return false;
  }

  if (getRevokedJtiMap().has(jti.toLowerCase())) {
    return false;
  }

  const expectedEmailHash = shortBindingHash(opts.email.trim().toLowerCase());
  const expectedUaHash = shortBindingHash(opts.userAgent.trim() || "unknown");
  if (
    !timingSafeEqualHex(emailHash, expectedEmailHash) ||
    !timingSafeEqualHex(uaHash, expectedUaHash)
  ) {
    return false;
  }

  const payload = `${version}.${emailHash}.${uaHash}.${issuedAtStr}.${expiresAtStr}.${jti}`;
  const expectedSig = crypto
    .createHmac("sha256", opts.secret)
    .update(payload)
    .digest("hex")
    .toLowerCase();

  return timingSafeEqualHex(sig, expectedSig);
}

function parseCookieValue(
  cookieHeader: string | null,
  name: string
): string | undefined {
  if (!cookieHeader) return undefined;
  const pairs = cookieHeader.split(";");
  for (const pair of pairs) {
    const idx = pair.indexOf("=");
    if (idx === -1) continue;
    const k = pair.slice(0, idx).trim();
    if (k === name) {
      try {
        return decodeURIComponent(pair.slice(idx + 1).trim());
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

export function verifyAdminRequest(req: Request): boolean {
  const ip = getClientIp(req);
  if (!isAllowedPostbackIp(ip, process.env.ADMIN_ALLOWED_IPS)) {
    return false;
  }

  const token = parseCookieValue(req.headers.get("cookie"), ADMIN_COOKIE_NAME);
  return verifyAdminSessionToken(token, {
    email: getAdminEmail(),
    userAgent: req.headers.get("user-agent") ?? "unknown",
    secret: process.env.ADMIN_SESSION_SECRET,
  });
}

export function revokeAdminSessionFromRequest(req: Request): void {
  const token = parseCookieValue(req.headers.get("cookie"), ADMIN_COOKIE_NAME);
  if (!token) return;
  const parts = token.split(".");
  if (parts.length !== 7 || parts[0] !== "v2") return;
  const expiresAt = Number(parts[4]);
  const jti = parts[5];
  if (/^[0-9a-f]{32}$/i.test(jti) && Number.isFinite(expiresAt)) {
    getRevokedJtiMap().set(jti.toLowerCase(), expiresAt);
  }
}

/**
 * Serverless-safe admin request verifier:
 * validates IP allowlist, HMAC signature, expiry, User-Agent binding,
 * AND checks `public.admin_revoked_sessions` so logout persists across cold starts.
 */
export async function verifyAdminRequestAsync(req: Request): Promise<boolean> {
  if (!verifyAdminRequest(req)) return false;

  const token = parseCookieValue(req.headers.get("cookie"), ADMIN_COOKIE_NAME);
  const parts = token?.split(".") ?? [];
  const jti = parts.length === 7 ? parts[5].toLowerCase() : "";
  if (!jti || !/^[0-9a-f]{32}$/i.test(jti)) return false;

  const supabase = createSupabaseAdminClient();
  if (!supabase) return false;

  try {
    const { data, error } = await supabase
      .from("admin_revoked_sessions")
      .select("jti, expires_at")
      .eq("jti", jti)
      .maybeSingle();
    if (error) return false;
    if (data?.jti) {
      const expMs = new Date(String(data.expires_at)).getTime();
      if (Number.isFinite(expMs) && expMs > Date.now()) {
        getRevokedJtiMap().set(jti, expMs);
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Serverless-safe logout: revokes the token JTI in both RAM and `public.admin_revoked_sessions`.
 */
export async function revokeAdminSessionFromRequestAsync(
  req: Request
): Promise<void> {
  const token = parseCookieValue(req.headers.get("cookie"), ADMIN_COOKIE_NAME);
  if (!token) return;
  const parts = token.split(".");
  if (parts.length !== 7 || parts[0] !== "v2") return;
  const expiresAt = Number(parts[4]);
  const jti = parts[5]?.toLowerCase() ?? "";
  if (!/^[0-9a-f]{32}$/i.test(jti) || !Number.isFinite(expiresAt)) return;

  const supabase = createSupabaseAdminClient();
  if (!supabase) throw new Error("ADMIN_REVOCATION_UNAVAILABLE");
  const { error } = await supabase.from("admin_revoked_sessions").upsert({
    jti,
    expires_at: new Date(expiresAt).toISOString(),
  });
  if (error) throw new Error("ADMIN_REVOCATION_WRITE_FAILED");
  revokeAdminSessionFromRequest(req);
}
