import "server-only";
import crypto from "node:crypto";
import type { NextResponse } from "next/server";

export const RECOVERY_GATE_COOKIE =
  process.env.NODE_ENV === "production"
    ? "__Host-cx_recovery_gate"
    : "cx_recovery_gate";

export const RECOVERY_GATE_TTL_SECONDS = 10 * 60; // 10 minutes

function getSecret(): string {
  return (
    process.env.ADMIN_SESSION_SECRET?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    ""
  );
}

function parseCookieHeader(cookieHeader: string | null, name: string): string {
  if (!cookieHeader) return "";
  for (const part of cookieHeader.split(";")) {
    const eqIdx = part.indexOf("=");
    if (eqIdx === -1) continue;
    if (part.slice(0, eqIdx).trim() === name) {
      try {
        return decodeURIComponent(part.slice(eqIdx + 1).trim());
      } catch {
        return "";
      }
    }
  }
  return "";
}

export function createRecoveryGateCookieValue(userId: string): string | null {
  const secret = getSecret();
  if (!secret || !userId) return null;
  const exp = Math.floor(Date.now() / 1000) + RECOVERY_GATE_TTL_SECONDS;
  const payload = `${userId}.${exp}`;
  const sig = crypto
    .createHmac("sha256", secret)
    .update(`cx_recovery_gate:${payload}`)
    .digest("hex");
  return `${payload}.${sig}`;
}

export function verifyRecoveryGateCookie(
  req: Request,
  expectedUserId: string
): boolean {
  const secret = getSecret();
  if (!secret || !expectedUserId) return false;
  const raw = parseCookieHeader(req.headers.get("cookie"), RECOVERY_GATE_COOKIE);
  if (!raw) return false;
  const parts = raw.split(".");
  if (parts.length !== 3) return false;
  const [uid, expStr, sig] = parts;
  if (!uid || uid !== expectedUserId) return false;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp <= Math.floor(Date.now() / 1000)) {
    return false;
  }
  const payload = `${uid}.${expStr}`;
  const expectedSig = crypto
    .createHmac("sha256", secret)
    .update(`cx_recovery_gate:${payload}`)
    .digest("hex");
  const sigBuf = Buffer.from(sig, "utf8");
  const expBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

export function setRecoveryGateCookie(res: NextResponse, userId: string): void {
  const val = createRecoveryGateCookieValue(userId);
  if (!val) return;
  res.cookies.set(RECOVERY_GATE_COOKIE, val, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: RECOVERY_GATE_TTL_SECONDS,
  });
}

export function clearRecoveryGateCookie(res: NextResponse): void {
  res.cookies.set(RECOVERY_GATE_COOKIE, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}
