import crypto from "node:crypto";
import { after, NextResponse } from "next/server";
import {
  getG2BulkConfig,
  verifyG2BulkWebhookSignature,
} from "@/lib/g2bulk";
import { notifyPayoutReviewed } from "@/lib/notifications";
import {
  checkRateLimitDistributed,
  getClientIp,
  timingSafeEqualSecret,
} from "@/lib/security";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function getExpectedPathSecret(webhookSecret: string): string {
  const explicit = process.env.ORDER_WEBHOOK_PATH_SECRET?.trim();
  if (explicit && explicit.length >= 16) return explicit;
  if (!webhookSecret) return "";
  return crypto
    .createHash("sha256")
    .update(`cx_order_hook:${webhookSecret}`)
    .digest("hex")
    .slice(0, 32);
}

export async function POST(
  req: Request,
  context: { params: Promise<{ secret: string }> }
) {
  const { secret: providedSecret } = await context.params;
  const { webhookSecret } = getG2BulkConfig();
  const expectedPathSecret = getExpectedPathSecret(webhookSecret);

  // Return plain 404 on missing config or mismatched path secret (zero vendor leak!)
  if (
    !webhookSecret ||
    !expectedPathSecret ||
    !timingSafeEqualSecret(String(providedSecret ?? ""), expectedPathSecret)
  ) {
    return new NextResponse(null, { status: 404 });
  }

  const ip = getClientIp(req);
  const rl = await checkRateLimitDistributed(`hook-order:${ip}`, 120, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  const rawBody = await req.text();
  if (rawBody.length > 65_536) {
    return new NextResponse(null, { status: 413 });
  }

  const validSig = verifyG2BulkWebhookSignature({
    rawBody,
    webhookId: req.headers.get("webhook-id"),
    webhookTimestamp: req.headers.get("webhook-timestamp"),
    webhookSignature: req.headers.get("webhook-signature"),
    secret: webhookSecret,
  });

  if (!validSig) {
    return new NextResponse(null, { status: 404 });
  }

  let payload: Record<string, unknown> = {};
  try {
    payload = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  const eventKey = String(
    req.headers.get("webhook-id") || payload.event_id || ""
  ).trim();
  const supabase = createSupabaseAdminClient();

  if (eventKey && supabase) {
    const { data: existingEvent } = await supabase
      .from("handled_webhooks")
      .select("event_key")
      .eq("provider", "order_hook")
      .eq("event_key", eventKey)
      .limit(1)
      .maybeSingle();
    if (existingEvent) {
      return NextResponse.json({ ok: true, duplicate: true });
    }
  }

  const eventType = String(payload.event ?? payload.type ?? "").toLowerCase();
  if (eventType === "ping") {
    return NextResponse.json({ ok: true });
  }

  const data =
    payload.data && typeof payload.data === "object"
      ? (payload.data as Record<string, unknown>)
      : payload;
  const status = String(data.status ?? "").toUpperCase();
  const remark = String(data.remark ?? data.description ?? "").trim();
  const orderUid = String(data.order_uid ?? data.order_id ?? "").trim();
  const deliveryItems = Array.isArray(data.delivery_items)
    ? data.delivery_items.map(String)
    : [];

  const redMatch = remark.match(/^red:([A-Za-z0-9_-]{4,80})/);
  const redemptionId = redMatch?.[1];

  if (
    supabase &&
    redemptionId &&
    UUID_RE.test(redemptionId) &&
    (status === "COMPLETED" || status === "FAILED")
  ) {
    const shortRef = redemptionId.replace(/-/g, "").slice(0, 6).toUpperCase();
    const note =
      status === "COMPLETED"
        ? deliveryItems.length > 0
          ? `Код: ${deliveryItems.join(", ")} (#CX-${shortRef})`
          : `Автомат системээр олгогдлоо (#CX-${shortRef})`
        : `Хүсэлт амжилтгүй тул оноо буцаагдлаа (#CX-${shortRef})`;

    const { data: applied, error: revErr } = await supabase.rpc(
      "review_redemption",
      {
        p_redemption_id: redemptionId,
        p_paid: status === "COMPLETED",
        p_delivery_note: note.slice(0, 200),
      }
    );
    if (revErr) {
      return NextResponse.json({ ok: false }, { status: 500 });
    }

    if (applied) {
      await supabase
        .from("g2bulk_spend_log")
        .update({
          order_uid: orderUid || null,
          status: status === "COMPLETED" ? "completed" : "failed",
        })
        .eq("redemption_id", redemptionId);

      after(async () => {
        await notifyPayoutReviewed({
          redemptionId,
          paid: status === "COMPLETED",
          deliveryNote: note.slice(0, 200),
        });
      });
    }
  }

  // Record webhook dedup key ONLY AFTER review_redemption succeeds
  if (eventKey && supabase) {
    await supabase
      .from("handled_webhooks")
      .insert({ provider: "order_hook", event_key: eventKey })
      .then(() => {}, () => {});
  }

  return NextResponse.json({ ok: true });
}
