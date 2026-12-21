import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getOfferwallPointsPerUsd } from "@/lib/config";
import {
  checkRateLimitDistributed,
  getClientIp,
  isAllowedPostbackIp,
  timingSafeEqualHex,
} from "@/lib/security";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

const MAX_POSTBACK_USD = 250;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: Request) {
  const ip = getClientIp(req);
  const rl = await checkRateLimitDistributed(`postback:cpx:${ip}`, 60, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Хэт олон хүсэлт." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  if (!isAllowedPostbackIp(ip, process.env.CPX_ALLOWED_IPS)) {
    return NextResponse.json(
      { ok: false, error: "Зөвшөөрөгдөөгүй IP хаяг." },
      { status: 403 }
    );
  }

  const { searchParams } = new URL(req.url);
  const transId = (searchParams.get("trans_id") ?? "").trim();
  const userId = (searchParams.get("user_id") ?? "").trim();
  const amountUsdStr = (searchParams.get("amount_usd") ?? "").trim();
  const status = searchParams.get("status") ?? "1";
  const hash = (searchParams.get("hash") ?? "").trim().toLowerCase();

  const cpxSecret = process.env.CPX_SECURE_HASH;
  if (!cpxSecret) {
    return new NextResponse(null, { status: 404 });
  }

  if (
    !transId ||
    transId.length > 128 ||
    !userId ||
    userId.length > 64 ||
    !/^[A-Za-z0-9_-]+$/.test(userId) ||
    !amountUsdStr ||
    !hash ||
    (status !== "1" && status !== "2")
  ) {
    return NextResponse.json(
      { ok: false, error: "Буруу эсвэл дутуу параметр байна." },
      { status: 400 }
    );
  }

  const expectedMd5 = crypto
    .createHash("md5")
    .update(`${transId}-${cpxSecret}`)
    .digest("hex")
    .toLowerCase();

  if (!timingSafeEqualHex(hash, expectedMd5)) {
    return NextResponse.json(
      { ok: false, error: "CPX hash баталгаажуулалт амжилтгүй." },
      { status: 403 }
    );
  }

  const amountUsd = Math.abs(Number(amountUsdStr));
  if (!Number.isFinite(amountUsd) || amountUsd <= 0 || amountUsd > MAX_POSTBACK_USD) {
    return NextResponse.json(
      { ok: false, error: "Буруу мөнгөн дүн." },
      { status: 400 }
    );
  }

  const rate = getOfferwallPointsPerUsd();
  const rawPoints = Math.max(1, Math.round(amountUsd * rate));
  const isReversal = status === "2";
  const signedPoints = isReversal ? -rawPoints : rawPoints;
  const refId = isReversal ? `rev_${transId}` : transId;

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
    p_source: "cpx",
    p_reference_id: refId,
    p_points: signedPoints,
    p_description: isReversal
      ? `CPX Research буцаалт (-$${amountUsd.toFixed(2)})`
      : `CPX Research судалгаа ($${amountUsd.toFixed(2)})`,
  });

  if (error) {
    return NextResponse.json(
      { ok: false, error: "Дотоод серверийн алдаа." },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true, applied: Boolean(data), points: signedPoints });
}
