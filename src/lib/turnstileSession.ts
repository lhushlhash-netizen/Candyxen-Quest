import { createHash, createHmac, timingSafeEqual } from "crypto";

export const TURNSTILE_SESSION_COOKIE =
  process.env.NODE_ENV === "production" ? "__Host-cx_human" : "cx_human";
export const TURNSTILE_SESSION_TTL_SECONDS = 12 * 60 * 60; // 12 hours

function getSigningSecret(): string {
  return (
    process.env.ADMIN_SESSION_SECRET?.trim() ||
    process.env.TURNSTILE_SECRET_KEY?.trim() ||
    ""
  );
}

function hashUserAgent(userAgent: string): string {
  return createHash("sha256")
    .update(userAgent || "unknown")
    .digest("hex")
    .slice(0, 16);
}

function parseCookieHeader(cookieHeader: string | null, name: string): string {
  if (!cookieHeader) return "";
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const eqIdx = part.indexOf("=");
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key === name) {
      try {
        return decodeURIComponent(part.slice(eqIdx + 1).trim());
      } catch {
        return "";
      }
    }
  }
  return "";
}

export function createTurnstileSessionToken(userAgent: string): string | null {
  const secret = getSigningSecret();
  if (!secret) return null;

  const exp = Math.floor(Date.now() / 1000) + TURNSTILE_SESSION_TTL_SECONDS;
  const uaHash = hashUserAgent(userAgent);
  const payload = `${exp}.${uaHash}`;
  const sig = createHmac("sha256", secret).update(payload).digest("hex");
  return `${payload}.${sig}`;
}

export function hasValidTurnstileSession(req: Request): boolean {
  const secret = getSigningSecret();
  if (!secret) return false;

  const raw = parseCookieHeader(
    req.headers.get("cookie"),
    TURNSTILE_SESSION_COOKIE
  );
  if (!raw) return false;

  const parts = raw.split(".");
  if (parts.length !== 3) return false;

  const [expStr, uaHash, sig] = parts;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp <= Math.floor(Date.now() / 1000)) {
    return false;
  }

  const currentUaHash = hashUserAgent(req.headers.get("user-agent") ?? "");
  if (uaHash !== currentUaHash) {
    return false;
  }

  const payload = `${expStr}.${uaHash}`;
  const expectedSig = createHmac("sha256", secret).update(payload).digest("hex");
  const sigBuf = Buffer.from(sig, "utf8");
  const expBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expBuf.length) return false;

  return timingSafeEqual(sigBuf, expBuf);
}
