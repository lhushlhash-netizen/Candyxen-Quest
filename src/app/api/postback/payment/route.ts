import { NextResponse } from "next/server";
import { activateSupabaseOrderByRef } from "@/lib/orderActivation";
import {
  checkRateLimitDistributed,
  getClientIp,
  isAllowedPostbackIp,
  readJsonWithLimit,
  timingSafeEqualSecret,
} from "@/lib/security";

export async function POST(req: Request) {
  const ip = getClientIp(req);
  const rl = await checkRateLimitDistributed(`payment-postback:${ip}`, 30, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Rate limited" },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  if (!isAllowedPostbackIp(ip, process.env.PAYMENT_WEBHOOK_ALLOWED_IPS)) {
    return NextResponse.json(
      { ok: false, error: "Forbidden IP" },
      { status: 403 }
    );
  }

  const secret = process.env.PAYMENT_WEBHOOK_SECRET?.trim() ?? "";
  if (!secret) {
    return NextResponse.json(
      { ok: false, error: "Webhook secret not configured" },
      { status: 503 }
    );
  }

  const authHeader = req.headers.get("authorization") ?? "";
  const bearerToken = authHeader.toLowerCase().startsWith("bearer ")
    ? authHeader.slice(7).trim()
    : "";
  const headerSecret = req.headers.get("x-webhook-secret")?.trim() ?? bearerToken;

  if (!timingSafeEqualSecret(headerSecret, secret)) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const parsed = await readJsonWithLimit<{
    paymentRef?: string;
    amountMnt?: number;
  }>(req, 8_192);
  if (!parsed.ok) {
    return NextResponse.json(
      { ok: false, error: parsed.error },
      { status: parsed.status }
    );
  }

  const paymentRef = String(parsed.data.paymentRef ?? "").trim().toUpperCase();
  const amountMnt = Number(parsed.data.amountMnt ?? 0);
  if (!/^DAAL-[A-Z0-9]{4,16}$/.test(paymentRef) || !Number.isFinite(amountMnt)) {
    return NextResponse.json(
      { ok: false, error: "Invalid payment reference or amount" },
      { status: 400 }
    );
  }

  const result = await activateSupabaseOrderByRef(paymentRef, amountMnt);
  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.error },
      { status: result.statusCode }
    );
  }

  if (result.status === "already_activated") {
    return NextResponse.json({ ok: true, status: "already_activated" });
  }

  return NextResponse.json({
    ok: true,
    status: "activated",
    orderId: result.orderId,
    publishedTaskId: result.publishedTaskId,
  });
}
