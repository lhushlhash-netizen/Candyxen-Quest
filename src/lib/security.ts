import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

interface RateBucket {
  count: number;
  resetAt: number;
}

const MAX_RATE_BUCKETS = 5_000;
const rateBuckets = new Map<string, RateBucket>();
let lastCleanupAt = 0;

const IP_TOKEN_RE = /^[0-9a-fA-F:.]{3,45}$/;

/**
 * Constant-time hex string comparison to prevent cryptographic timing attacks.
 */
export function timingSafeEqualHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a.trim().toLowerCase(), "utf8");
  const bufB = Buffer.from(b.trim().toLowerCase(), "utf8");
  if (bufA.length === 0 || bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Constant-time comparison for arbitrary-length secrets via SHA-256 digests,
 * eliminating length-based timing side-channels.
 */
export function timingSafeEqualSecret(input: string, secret: string): boolean {
  if (!input || !secret) return false;
  const hashA = crypto.createHash("sha256").update(input, "utf8").digest();
  const hashB = crypto.createHash("sha256").update(secret, "utf8").digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

/**
 * Extracts client IP safely, trusting only proxy-appended rightmost hops
 * (or Cloudflare headers only when explicitly enabled) to defeat X-Forwarded-For spoofing.
 */
export function getClientIp(req: Request): string {
  const vercelForwarded = req.headers.get("x-vercel-forwarded-for");
  if (vercelForwarded) {
    const parts = vercelForwarded.split(",").map((p) => p.trim()).filter(Boolean);
    const rightmost = parts[parts.length - 1] ?? "";
    if (IP_TOKEN_RE.test(rightmost)) return rightmost;
  }

  if (process.env.TRUST_CLOUDFLARE_HEADERS === "true") {
    const cfIp = req.headers.get("cf-connecting-ip")?.trim() ?? "";
    if (IP_TOKEN_RE.test(cfIp)) return cfIp;
  }

  const realIp = req.headers.get("x-real-ip")?.trim() ?? "";
  if (IP_TOKEN_RE.test(realIp)) return realIp;

  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const parts = forwarded.split(",").map((p) => p.trim()).filter(Boolean);
    const rightmost = parts[parts.length - 1] ?? "";
    if (IP_TOKEN_RE.test(rightmost)) return rightmost;
  }

  return "unknown";
}

/**
 * Lightweight bounded sliding-window rate limiter with periodic expired-bucket cleanup.
 */
export function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number
): { allowed: boolean; remaining: number; retryAfterSec: number } {
  const now = Date.now();

  if (now - lastCleanupAt > 60_000 || rateBuckets.size >= MAX_RATE_BUCKETS) {
    lastCleanupAt = now;
    for (const [bucketKey, bucket] of rateBuckets.entries()) {
      if (bucket.resetAt <= now) {
        rateBuckets.delete(bucketKey);
      }
    }
    while (rateBuckets.size >= MAX_RATE_BUCKETS) {
      const oldestKey = rateBuckets.keys().next().value;
      if (!oldestKey) break;
      rateBuckets.delete(oldestKey);
    }
  }

  const current = rateBuckets.get(key);
  if (!current || current.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return {
      allowed: true,
      remaining: Math.max(0, limit - 1),
      retryAfterSec: Math.ceil(windowMs / 1000),
    };
  }

  if (current.count >= limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSec: Math.max(1, Math.ceil((current.resetAt - now) / 1000)),
    };
  }

  current.count += 1;
  return {
    allowed: true,
    remaining: Math.max(0, limit - current.count),
    retryAfterSec: Math.max(1, Math.ceil((current.resetAt - now) / 1000)),
  };
}

/**
 * Read-only inspection of a rate-limit bucket (used before auth check so valid calls do not burn failure quota).
 */
export function isRateBucketBlocked(key: string, limit: number): {
  blocked: boolean;
  retryAfterSec: number;
} {
  const current = rateBuckets.get(key);
  const now = Date.now();
  if (!current || current.resetAt <= now) {
    return { blocked: false, retryAfterSec: 0 };
  }
  if (current.count >= limit) {
    return {
      blocked: true,
      retryAfterSec: Math.max(1, Math.ceil((current.resetAt - now) / 1000)),
    };
  }
  return { blocked: false, retryAfterSec: 0 };
}

/**
 * Distributed rate limiter for Serverless deployments:
 * 1) Upstash Redis REST (`UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`) if configured.
 * 2) Supabase atomic RPC `check_rate_limit_db` (`public.rate_limit_buckets`) if configured.
 * 3) Bounded in-memory fallback.
 */
export async function checkRateLimitDistributed(
  key: string,
  limit: number,
  windowMs: number,
  increment = true
): Promise<{ allowed: boolean; remaining: number; retryAfterSec: number }> {
  const upstashUrl = process.env.UPSTASH_REDIS_REST_URL?.trim().replace(/\/+$/, "");
  const upstashToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();

  if (upstashUrl && upstashToken) {
    try {
      const redisKey = `cx:rl:${key}`;
      const windowSec = Math.max(1, Math.ceil(windowMs / 1000));
      if (!increment) {
        const res = await fetch(`${upstashUrl}/pipeline`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${upstashToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify([
            ["GET", redisKey],
            ["TTL", redisKey],
          ]),
          signal: AbortSignal.timeout(2_500),
        });
        if (res.ok) {
          const data = (await res.json()) as Array<{ result?: number | string | null }>;
          const count = Number(data?.[0]?.result ?? 0);
          const ttl = Math.max(0, Number(data?.[1]?.result ?? 0));
          if (count >= limit) {
            return { allowed: false, remaining: 0, retryAfterSec: Math.max(1, ttl) };
          }
          return { allowed: true, remaining: Math.max(0, limit - count), retryAfterSec: ttl };
        }
      } else {
        const res = await fetch(`${upstashUrl}/pipeline`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${upstashToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify([
            ["INCR", redisKey],
            ["EXPIRE", redisKey, windowSec, "NX"],
            ["TTL", redisKey],
          ]),
          signal: AbortSignal.timeout(2_500),
        });
        if (res.ok) {
          const data = (await res.json()) as Array<{ result?: number }>;
          const count = Number(data?.[0]?.result ?? 1);
          const ttl = Math.max(1, Number(data?.[2]?.result ?? windowSec));
          if (count > limit) {
            return { allowed: false, remaining: 0, retryAfterSec: ttl };
          }
          return { allowed: true, remaining: Math.max(0, limit - count), retryAfterSec: ttl };
        }
      }
    } catch {
      // Fall through to Supabase / memory
    }
  }

  const supabase = createSupabaseAdminClient();
  if (supabase) {
    try {
      const { data, error } = await supabase.rpc("check_rate_limit_db", {
        p_key: key,
        p_limit: limit,
        p_window_ms: windowMs,
        p_increment: increment,
      });
      if (!error && Array.isArray(data) && data.length > 0) {
        const row = data[0] as {
          allowed?: boolean;
          remaining?: number;
          retry_after_sec?: number;
        };
        return {
          allowed: Boolean(row.allowed),
          remaining: Math.max(0, Number(row.remaining ?? 0)),
          retryAfterSec: Math.max(0, Number(row.retry_after_sec ?? 0)),
        };
      }
    } catch {
      // Fall through to memory
    }
  }

  if (!increment) {
    const inspect = isRateBucketBlocked(key, limit);
    return {
      allowed: !inspect.blocked,
      remaining: inspect.blocked ? 0 : limit,
      retryAfterSec: inspect.retryAfterSec,
    };
  }
  return checkRateLimit(key, limit, windowMs);
}

export async function isRateBucketBlockedDistributed(
  key: string,
  limit: number,
  windowMs = 15 * 60_000
): Promise<{ blocked: boolean; retryAfterSec: number }> {
  const res = await checkRateLimitDistributed(key, limit, windowMs, false);
  return { blocked: !res.allowed, retryAfterSec: res.retryAfterSec };
}

/**
 * Checks whether an incoming IP is in a comma-separated allowlist env var.
 * Returns true when no allowlist is configured.
 */
export function isAllowedPostbackIp(
  ip: string,
  envAllowlist?: string
): boolean {
  const raw = envAllowlist?.trim();
  if (!raw) return true;
  const allowedIps = raw
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  if (allowedIps.length === 0) return true;
  return allowedIps.includes(ip);
}

/**
 * Strictly validates same-origin browser requests (CSRF & Host-Header injection mitigation).
 * Never trusts client-spoofable x-forwarded-host headers.
 */
export function verifySameOrigin(req: Request): boolean {
  const secFetchSite = req.headers.get("sec-fetch-site")?.toLowerCase();
  if (secFetchSite === "cross-site") {
    return false;
  }

  const host = (req.headers.get("host") ?? "").split(",")[0]?.trim().toLowerCase();
  if (!host) return false;

  const allowedOverride = process.env.ALLOWED_ORIGIN_HOST?.trim().toLowerCase();
  if (allowedOverride && host !== allowedOverride) {
    return false;
  }

  const origin = req.headers.get("origin");
  if (origin) {
    try {
      return new URL(origin).host.toLowerCase() === host;
    } catch {
      return false;
    }
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    const referer = req.headers.get("referer");
    if (!referer) return false;
    try {
      return new URL(referer).host.toLowerCase() === host;
    } catch {
      return false;
    }
  }

  return true;
}

/**
 * Guards against oversized request bodies using Content-Length header.
 */
export function isPayloadWithinLimit(req: Request, maxBytes: number): boolean {
  const lenHeader = req.headers.get("content-length");
  if (!lenHeader) return true;
  const bytes = Number(lenHeader);
  if (!Number.isFinite(bytes) || bytes < 0) return false;
  return bytes <= maxBytes;
}

const PROTOTYPE_POLLUTION_KEYS = new Set([
  "__proto__",
  "constructor",
  "prototype",
]);

/**
 * Parses a JSON body while enforcing a hard streaming byte limit
 * (defeats Transfer-Encoding: chunked bypasses) and stripping prototype-pollution keys.
 */
export async function readJsonWithLimit<T>(
  req: Request,
  maxBytes: number
): Promise<
  { ok: true; data: T } | { ok: false; status: number; error: string }
> {
  if (!isPayloadWithinLimit(req, maxBytes)) {
    return { ok: false, status: 413, error: "Хүсэлтийн хэмжээ хэт том байна." };
  }

  try {
    const reader = req.body?.getReader();
    let rawText = "";

    if (reader) {
      const chunks: Uint8Array[] = [];
      let totalBytes = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          totalBytes += value.byteLength;
          if (totalBytes > maxBytes) {
            await reader.cancel().catch(() => {});
            return {
              ok: false,
              status: 413,
              error: "Хүсэлтийн хэмжээ хэт том байна.",
            };
          }
          chunks.push(value);
        }
      }
      const merged = new Uint8Array(totalBytes);
      let offset = 0;
      for (const chunk of chunks) {
        merged.set(chunk, offset);
        offset += chunk.byteLength;
      }
      rawText = new TextDecoder().decode(merged);
    } else {
      rawText = await req.text();
      if (new TextEncoder().encode(rawText).byteLength > maxBytes) {
        return {
          ok: false,
          status: 413,
          error: "Хүсэлтийн хэмжээ хэт том байна.",
        };
      }
    }

    const parsed = JSON.parse(rawText, (key, value) =>
      PROTOTYPE_POLLUTION_KEYS.has(key) ? undefined : value
    ) as T;

    if (!parsed || typeof parsed !== "object") {
      return { ok: false, status: 400, error: "Хүсэлтийн бүтэц буруу байна." };
    }

    return { ok: true, data: parsed };
  } catch {
    return { ok: false, status: 400, error: "Хүсэлтийн бүтэц буруу байна." };
  }
}

/**
 * Shared guard for browser-facing JSON API endpoints:
 * enforces Same-Origin (CSRF), strict application/json Content-Type,
 * Content-Length limit, and per-IP rate limiting.
 */
export function guardBrowserApi(
  req: Request,
  opts: { scope: string; limit: number; windowMs: number; maxBytes: number }
): NextResponse | null {
  if (!verifySameOrigin(req)) {
    return NextResponse.json(
      { ok: false, error: "Зөвшөөрөгдөөгүй эх сурвалжаас хандлаа (CSRF)." },
      { status: 403 }
    );
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    const contentType = (req.headers.get("content-type") ?? "").toLowerCase();
    if (!contentType.includes("application/json")) {
      return NextResponse.json(
        { ok: false, error: "Зөвхөн JSON хүсэлт зөвшөөрөгдөнө." },
        { status: 415 }
      );
    }
  }

  if (!isPayloadWithinLimit(req, opts.maxBytes)) {
    return NextResponse.json(
      { ok: false, error: "Хүсэлтийн хэмжээ хэт том байна." },
      { status: 413 }
    );
  }

  const ip = getClientIp(req);
  const rl = checkRateLimit(`${opts.scope}:${ip}`, opts.limit, opts.windowMs);
  if (!rl.allowed) {
    return NextResponse.json(
      {
        ok: false,
        error: "Хэт олон хүсэлт илгээлээ. Түр хүлээгээд дахин оролдоно уу.",
      },
      {
        status: 429,
        headers: { "Retry-After": String(rl.retryAfterSec) },
      }
    );
  }

  return null;
}

/**
 * Async distributed guard for critical browser-facing JSON APIs (uses Upstash/Supabase rate limiter).
 */
export async function guardBrowserApiAsync(
  req: Request,
  opts: { scope: string; limit: number; windowMs: number; maxBytes: number }
): Promise<NextResponse | null> {
  if (!verifySameOrigin(req)) {
    return NextResponse.json(
      { ok: false, error: "Зөвшөөрөгдөөгүй эх сурвалжаас хандлаа (CSRF)." },
      { status: 403 }
    );
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    const contentType = (req.headers.get("content-type") ?? "").toLowerCase();
    if (!contentType.includes("application/json")) {
      return NextResponse.json(
        { ok: false, error: "Зөвхөн JSON хүсэлт зөвшөөрөгдөнө." },
        { status: 415 }
      );
    }
  }

  if (!isPayloadWithinLimit(req, opts.maxBytes)) {
    return NextResponse.json(
      { ok: false, error: "Хүсэлтийн хэмжээ хэт том байна." },
      { status: 413 }
    );
  }

  const ip = getClientIp(req);
  const rl = await checkRateLimitDistributed(
    `${opts.scope}:${ip}`,
    opts.limit,
    opts.windowMs
  );
  if (!rl.allowed) {
    return NextResponse.json(
      {
        ok: false,
        error: "Хэт олон хүсэлт илгээлээ. Түр хүлээгээд дахин оролдоно уу.",
      },
      {
        status: 429,
        headers: { "Retry-After": String(rl.retryAfterSec) },
      }
    );
  }

  return null;
}
