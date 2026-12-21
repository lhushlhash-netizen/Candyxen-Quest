import { NextResponse } from "next/server";
import {
  getG2BulkGameOrderStatus,
  getG2BulkProductDelivery,
  isG2BulkConfigured,
  G2BULK_REWARD_MAP,
} from "@/lib/g2bulk";
import { notifyPayoutReviewed } from "@/lib/notifications";
import { timingSafeEqualSecret } from "@/lib/security";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export async function GET(req: Request) {
  const cronSecret = process.env.CRON_SECRET?.trim() ?? "";
  const authHeader = req.headers.get("authorization") ?? "";
  const provided = authHeader.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : "";

  // Return plain 404 on missing/invalid CRON_SECRET
  if (!cronSecret || !timingSafeEqualSecret(provided, cronSecret)) {
    return new NextResponse(null, { status: 404 });
  }

  const supabase = createSupabaseAdminClient();
  if (!supabase) {
    return NextResponse.json({ ok: true, skipped: "no_db" });
  }

  const nowIso = new Date().toISOString();
  const fiveMinAgoIso = new Date(Date.now() - 5 * 60_000).toISOString();
  let reconciled = 0;
  let closedSurveys = 0;

  // 1. Reconcile stuck 'processing' redemptions (> 5 min old)
  if (isG2BulkConfigured()) {
    const { data: stuckRows } = await supabase
      .from("g2bulk_spend_log")
      .select("redemption_id, reward_key, order_uid, created_at")
      .eq("status", "processing")
      .lt("created_at", fiveMinAgoIso)
      .limit(20);

    for (const row of stuckRows ?? []) {
      const redId = String(row.redemption_id ?? "");
      const orderUid = String(row.order_uid ?? "");
      const rewardKey = String(row.reward_key ?? "");
      if (!redId || !orderUid) continue;
      const mapping = G2BULK_REWARD_MAP[rewardKey];
      if (!mapping) continue;

      try {
        const res =
          mapping.kind === "product"
            ? await getG2BulkProductDelivery(orderUid)
            : await getG2BulkGameOrderStatus({
                game: mapping.game,
                orderId: orderUid,
              });

        if (res.status === "COMPLETED" || res.status === "FAILED") {
          const shortRef = redId.replace(/-/g, "").slice(0, 6).toUpperCase();
          const codeText =
            "deliveryItems" in res &&
            Array.isArray(res.deliveryItems) &&
            res.deliveryItems.length > 0
              ? res.deliveryItems.join(", ")
              : "";
          const note =
            res.status === "COMPLETED"
              ? codeText
                ? `Код: ${codeText} (#CX-${shortRef})`
                : `Автомат системээр олгогдлоо (#CX-${shortRef})`
              : `Хүсэлт амжилтгүй тул оноо буцаагдлаа (#CX-${shortRef})`;

          const { data: applied, error: revErr } = await supabase.rpc(
            "review_redemption",
            {
              p_redemption_id: redId,
              p_paid: res.status === "COMPLETED",
              p_delivery_note: note.slice(0, 200),
            }
          );
          if (!revErr && applied) {
            await supabase
              .from("g2bulk_spend_log")
              .update({
                status: res.status === "COMPLETED" ? "completed" : "failed",
              })
              .eq("redemption_id", redId);
            await notifyPayoutReviewed({
              redemptionId: redId,
              paid: res.status === "COMPLETED",
              deliveryNote: note.slice(0, 200),
            });
            reconciled += 1;
          }
        }
      } catch {
        // Keep processing for next run
      }
    }
  }

  // 2. Auto-close expired surveys
  const { data: expired } = await supabase
    .from("tasks")
    .update({ is_active: false, updated_at: nowIso })
    .eq("is_active", true)
    .not("closes_at", "is", null)
    .lt("closes_at", nowIso)
    .select("id");
  closedSurveys = expired?.length ?? 0;

  // 2b. Disable expired sponsor_banner
  let bannerDisabled = false;
  const { data: bannerRow } = await supabase
    .from("site_settings")
    .select("value")
    .eq("key", "sponsor_banner")
    .maybeSingle();
  const curBanner = (bannerRow?.value ?? null) as {
    enabled?: boolean;
    expiresAt?: string;
    orderId?: string;
    [k: string]: unknown;
  } | null;
  if (
    curBanner?.enabled &&
    typeof curBanner.expiresAt === "string" &&
    curBanner.expiresAt &&
    new Date(curBanner.expiresAt).getTime() <= Date.now()
  ) {
    await supabase
      .from("site_settings")
      .upsert({
        key: "sponsor_banner",
        value: { ...curBanner, enabled: false },
      });
    if (typeof curBanner.orderId === "string" && curBanner.orderId) {
      await supabase
        .from("advertiser_orders")
        .update({ status: "completed" })
        .eq("id", curBanner.orderId)
        .eq("status", "live");
    }
    bannerDisabled = true;
  }

  // An expired ISSUING lock does not establish whether QPay created a receipt.
  // Leave it in place until the provider outcome is reconciled.

  // 3. Purge expired revoked admin sessions and rate-limit buckets
  await Promise.all([
    supabase.from("admin_revoked_sessions").delete().lt("expires_at", nowIso),
    supabase.from("rate_limit_buckets").delete().lt("reset_at", nowIso),
  ]);

  return NextResponse.json({
    ok: true,
    reconciled,
    closedSurveys,
    bannerDisabled,
    clearedStaleEbarimtLocks: 0,
    ts: nowIso,
  });
}
