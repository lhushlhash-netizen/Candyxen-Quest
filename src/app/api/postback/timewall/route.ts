import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getOfferwallPointsPerUsd } from "@/lib/config";
import {
  checkRateLimitDistributed,
  getClientIp,
  isAllowedPostbackIp,
  isPayloadWithinLimit,
  timingSafeEqualHex,
} from "@/lib/security";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

const MAX_POSTBACK_USD = 250;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALLOWED_EVENT_TYPES = new Set([
  "credit",
  "chargeback",
  "hold",
  "hold_cancelled",
  "non_payable_event",
]);

function verifyTimeWallSignature(
  reqUrl: URL,
  params: URLSearchParams,
  secretKey: string
): boolean {
  const sig = (params.get("signature") ?? "").trim().toLowerCase();
  if (!sig) return false;
  const baseUrl = `${reqUrl.origin}${reqUrl.pathname}`;
  const entries = Array.from(params.entries())
    .filter(([k]) => k !== "signature")
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const message = `${baseUrl}${entries.map(([k, v]) => `${k}${v}`).join("")}`;
  const expectedSig = crypto
    .createHmac("sha256", secretKey)
    .update(message, "utf8")
    .digest("hex")
    .toLowerCase();
  return timingSafeEqualHex(sig, expectedSig);
}

async function handleTimeWall(req: Request, params: URLSearchParams) {
  const ip = getClientIp(req);
  const rl = await checkRateLimitDistributed(`postback:timewall:${ip}`, 60, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Хэт олон хүсэлт." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  if (!isAllowedPostbackIp(ip, process.env.TIMEWALL_ALLOWED_IPS)) {
    return NextResponse.json(
      { ok: false, error: "Зөвшөөрөгдөөгүй IP хаяг." },
      { status: 403 }
    );
  }

  const userId = (params.get("userID") ?? "").trim();
  const revenueStr = (params.get("revenue") ?? "").trim();
  const transactionId = (params.get("transactionID") ?? "").trim();
  const type = (params.get("type") ?? "credit").toLowerCase();
  const hash = (params.get("hash") ?? "").trim().toLowerCase();
  const signature = (params.get("signature") ?? "").trim().toLowerCase();

  const secretKey = process.env.TIMEWALL_SECRET_KEY;
  if (!secretKey) {
    return NextResponse.json(
      { ok: false, error: "Постбэк тохиргоо дутуу байна." },
      { status: 503 }
    );
  }

  if (
    !userId ||
    userId.length > 64 ||
    !/^[A-Za-z0-9_-]+$/.test(userId) ||
    !revenueStr ||
    !transactionId ||
    transactionId.length > 128 ||
    !/^[A-Za-z0-9_.:-]{4,128}$/.test(transactionId) ||
    (!hash && !signature) ||
    !ALLOWED_EVENT_TYPES.has(type)
  ) {
    return NextResponse.json(
      { ok: false, error: "Буруу эсвэл дутуу параметр байна." },
      { status: 400 }
    );
  }

  const expectedLegacyHash = crypto
    .createHash("sha256")
    .update(`${userId}${revenueStr}${secretKey}`)
    .digest("hex")
    .toLowerCase();
  const expectedTxHash = crypto
    .createHash("sha256")
    .update(`${userId}${revenueStr}${transactionId}${secretKey}`)
    .digest("hex")
    .toLowerCase();

  const txHashValid = Boolean(hash) && timingSafeEqualHex(hash, expectedTxHash);
  const legacyHashValid =
    Boolean(hash) && timingSafeEqualHex(hash, expectedLegacyHash);
  const sigValid =
    Boolean(signature) &&
    verifyTimeWallSignature(new URL(req.url), params, secretKey);

  // Reject legacy hash (which omits transactionID) whenever strict HMAC enforcement is enabled
  const requireStrictTxBinding = process.env.TIMEWALL_REQUIRE_HMAC === "true";
  const hashValid = txHashValid || (!requireStrictTxBinding && legacyHashValid);

  if (!hashValid && !sigValid) {
    return NextResponse.json(
      { ok: false, error: "Hash баталгаажуулалт амжилтгүй." },
      { status: 403 }
    );
  }

  if (type !== "credit" && type !== "chargeback") {
    return NextResponse.json({
      ok: true,
      acknowledged: true,
      type,
    });
  }

  const parsedRevenue = Number(revenueStr);
  if (type === "credit" && parsedRevenue <= 0) {
    return NextResponse.json(
      { ok: false, error: "Буруу мөнгөн дүн." },
      { status: 400 }
    );
  }
  const revenueUsd = Math.abs(parsedRevenue);
  if (!Number.isFinite(revenueUsd) || revenueUsd <= 0 || revenueUsd > MAX_POSTBACK_USD) {
    return NextResponse.json(
      { ok: false, error: "Буруу мөнгөн дүн." },
      { status: 400 }
    );
  }

  const rate = getOfferwallPointsPerUsd();
  const rawPoints = Math.max(1, Math.round(revenueUsd * rate));
  const signedPoints = type === "chargeback" ? -rawPoints : rawPoints;
  const refId =
    type === "chargeback" ? `cb_${transactionId}` : transactionId;

  const supabase = createSupabaseAdminClient();
  if (!supabase) {
    return NextResponse.json({
      ok: true,
      mode: "preview",
      points: signedPoints,
    });
  }

  if (!UUID_RE.test(userId)) {
    return NextResponse.json(
      { ok: false, error: "Хэрэглэгчийн UUID формат буруу байна." },
      { status: 400 }
    );
  }

  const { data, error } = await supabase.rpc("credit_offerwall_postback", {
    p_user_id: userId,
    p_source: "timewall",
    p_reference_id: refId,
    p_points: signedPoints,
    p_description:
      type === "chargeback"
        ? `TimeWall буцаалт (-$${revenueUsd.toFixed(2)})`
        : `TimeWall даалгавар ($${revenueUsd.toFixed(2)})`,
  });

  if (error) {
    return NextResponse.json(
      { ok: false, error: "Дотоод серверийн алдаа." },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true, applied: Boolean(data), points: signedPoints });
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  return handleTimeWall(req, searchParams);
}

export async function POST(req: Request) {
  if (!isPayloadWithinLimit(req, 16_384)) {
    return NextResponse.json(
      { ok: false, error: "Хүсэлтийн хэмжээ хэт том байна." },
      { status: 413 }
    );
  }

  try {
    const contentType = req.headers.get("content-type") ?? "";
    const params = new URLSearchParams();

    if (contentType.includes("application/json")) {
      const rawText = await req.text();
      if (rawText.length > 16_384) {
        return NextResponse.json(
          { ok: false, error: "Хүсэлтийн хэмжээ хэт том байна." },
          { status: 413 }
        );
      }
      const body = JSON.parse(rawText) as Record<string, unknown>;
      for (const [k, v] of Object.entries(body)) {
        if (v !== undefined && v !== null) params.set(k, String(v));
      }
    } else {
      const formData = await req.formData();
      formData.forEach((value, key) => params.set(key, String(value)));
    }

    return handleTimeWall(req, params);
  } catch {
    return NextResponse.json(
      { ok: false, error: "Хүсэлтийн бүтэц буруу байна." },
      { status: 400 }
    );
  }
}
