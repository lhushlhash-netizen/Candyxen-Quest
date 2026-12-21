import crypto from "node:crypto";
import { after, NextResponse } from "next/server";
import { verifyAdminRequestAsync } from "@/lib/adminAuth";
import { SITE_URL } from "@/lib/config";
import {
  G2BULK_REWARD_MAP,
  fulfillRewardWithG2Bulk,
  getG2BulkConfig,
  getG2BulkGameOrderStatus,
  getG2BulkProductDelivery,
  isG2BulkConfigured,
  isG2BulkRewardKey,
  parseG2BulkDestination,
} from "@/lib/g2bulk";
import { notifyPayoutReviewed } from "@/lib/notifications";
import { guardBrowserApiAsync, readJsonWithLimit } from "@/lib/security";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function getDailySpendCapUsd(): number {
  const raw = Number(process.env.G2BULK_DAILY_MAX_USD ?? 25);
  if (!Number.isFinite(raw) || raw <= 0) return 25;
  return raw;
}

function estimateOrderUsd(pointsCost: number): number {
  return Math.max(0.5, Math.round((pointsCost / 35_000) * 100) / 100);
}

function getOrderWebhookPathSecret(): string {
  const explicit = process.env.ORDER_WEBHOOK_PATH_SECRET?.trim();
  if (explicit && explicit.length >= 16) return explicit;
  const { webhookSecret } = getG2BulkConfig();
  if (!webhookSecret) return "";
  return crypto
    .createHash("sha256")
    .update(`cx_order_hook:${webhookSecret}`)
    .digest("hex")
    .slice(0, 32);
}

function resolvePublicCallbackUrl(): string | undefined {
  const raw = SITE_URL.trim();
  const pathSecret = getOrderWebhookPathSecret();
  if (!raw || !pathSecret) return undefined;
  try {
    const parsed = new URL(raw);
    if (
      parsed.protocol === "https:" &&
      parsed.hostname !== "localhost" &&
      !parsed.hostname.endsWith(".local")
    ) {
      return `${parsed.origin}/api/hooks/order/${pathSecret}`;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export async function POST(req: Request) {
  const blocked = await guardBrowserApiAsync(req, {
    scope: "int-dispatch",
    limit: 15,
    windowMs: 60_000,
    maxBytes: 4_096,
  });
  if (blocked) return new NextResponse(null, { status: 404 });

  // Stealth 404 for non-admin callers so internal fulfillment routes cannot be discovered
  if (!(await verifyAdminRequestAsync(req))) {
    return new NextResponse(null, { status: 404 });
  }

  if (!isG2BulkConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Автомат олголтын тохиргоо дутуу байна." },
      { status: 503 }
    );
  }

  const parsed = await readJsonWithLimit<{
    redemptionId?: string;
    rewardKey?: string;
    destination?: string;
  }>(req, 4_096);
  if (!parsed.ok) {
    return NextResponse.json(
      { ok: false, error: parsed.error },
      { status: parsed.status }
    );
  }

  const redemptionId = String(parsed.data.redemptionId ?? "").trim();
  let rewardKey = String(parsed.data.rewardKey ?? "").trim();
  let destination = String(parsed.data.destination ?? "").trim();

  if (!redemptionId || redemptionId.length > 100) {
    return NextResponse.json(
      { ok: false, error: "Хүчинтэй redemptionId шаардлагатай." },
      { status: 400 }
    );
  }

  const shortRef = redemptionId.replace(/-/g, "").slice(0, 6).toUpperCase();
  const supabase = createSupabaseAdminClient();
  let lockedInDb = false;

  if (supabase) {
    if (!UUID_RE.test(redemptionId)) {
      return NextResponse.json(
        { ok: false, error: "Хүчинтэй UUID redemptionId шаардлагатай." },
        { status: 400 }
      );
    }

    const { data: redRow } = await supabase
      .from("redemptions")
      .select("id, status, points_cost, reward_key, destination")
      .eq("id", redemptionId)
      .maybeSingle();

    if (!redRow) {
      return NextResponse.json(
        { ok: false, error: "Таталтын хүсэлт олдсонгүй." },
        { status: 404 }
      );
    }
    if (redRow.status !== "pending") {
      return NextResponse.json(
        { ok: false, error: `Энэ хүсэлт аль хэдийн '${redRow.status}' төлөвтэй байна.` },
        { status: 409 }
      );
    }

    // Always use authoritative DB reward_key and destination (never trust client body)
    rewardKey = String(redRow.reward_key ?? "").trim();
    destination = String(redRow.destination ?? "").trim();
    if (!isG2BulkRewardKey(rewardKey)) {
      return NextResponse.json(
        { ok: false, error: "Энэ шагнал автомат олголтод ороогүй байна." },
        { status: 400 }
      );
    }
    if (!destination || destination.length > 180) {
      return NextResponse.json(
        { ok: false, error: "Тоглогчийн ID / хүлээн авах хаяг дутуу байна." },
        { status: 400 }
      );
    }

    // Validate destination format BEFORE locking status='processing' or logging spend
    const parsedDest = parseG2BulkDestination(rewardKey, destination);
    if (!parsedDest.ok) {
      return NextResponse.json(
        { ok: false, error: parsedDest.error },
        { status: 400 }
      );
    }

    const dailyCapUsd = getDailySpendCapUsd();
    const startOfUtcDay = new Date();
    startOfUtcDay.setUTCHours(0, 0, 0, 0);

    const { data: spendRows } = await supabase
      .from("g2bulk_spend_log")
      .select("estimated_usd, actual_usd, status")
      .in("status", ["processing", "completed"])
      .gte("created_at", startOfUtcDay.toISOString());

    const spentTodayUsd = (spendRows ?? []).reduce((sum, row) => {
      const val = Number(row.actual_usd ?? row.estimated_usd ?? 0);
      return sum + (Number.isFinite(val) ? val : 0);
    }, 0);

    const estUsd = estimateOrderUsd(Number(redRow.points_cost ?? 0));
    if (spentTodayUsd + estUsd > dailyCapUsd) {
      return NextResponse.json(
        {
          ok: false,
          error: `Өдрийн автомат зарлагын хязгаар ($${dailyCapUsd.toFixed(2)}) хэтэрлээ.`,
        },
        { status: 429 }
      );
    }

    const { data: lockedRow, error: lockErr } = await supabase
      .from("redemptions")
      .update({
        status: "processing",
        delivery_note: `Автомат системээр боловсруулж байна (#CX-${shortRef})`,
      })
      .eq("id", redemptionId)
      .eq("status", "pending")
      .select("id")
      .maybeSingle();

    if (lockErr || !lockedRow) {
      return NextResponse.json(
        { ok: false, error: "Хүсэлт аль хэдийн боловсруулагдаж эхэлсэн байна." },
        { status: 409 }
      );
    }
    lockedInDb = true;

    await supabase.from("g2bulk_spend_log").upsert(
      {
        redemption_id: redemptionId,
        reward_key: rewardKey,
        estimated_usd: estUsd,
        status: "processing",
      },
      { onConflict: "redemption_id" }
    );
  } else {
    if (!isG2BulkRewardKey(rewardKey)) {
      return NextResponse.json(
        { ok: false, error: "Энэ шагнал автомат олголтод ороогүй байна." },
        { status: 400 }
      );
    }
    if (!destination || destination.length > 180) {
      return NextResponse.json(
        { ok: false, error: "Тоглогчийн ID / хүлээн авах хаяг дутуу байна." },
        { status: 400 }
      );
    }
    const parsedDest = parseG2BulkDestination(rewardKey, destination);
    if (!parsedDest.ok) {
      return NextResponse.json(
        { ok: false, error: parsedDest.error },
        { status: 400 }
      );
    }
  }

  try {
    const result = await fulfillRewardWithG2Bulk({
      rewardKey,
      destination,
      redemptionId,
      callbackUrl: resolvePublicCallbackUrl(),
    });

    const actualUsd =
      typeof result.priceUsd === "number" && Number.isFinite(result.priceUsd)
        ? result.priceUsd
        : null;
    const persistedOrderUid =
      String(result.orderUid || "").trim() ||
      (result.orderId !== undefined &&
      result.orderId !== null &&
      String(result.orderId).trim()
        ? String(result.orderId).trim()
        : null);

    if (supabase && lockedInDb) {
      if (result.status === "COMPLETED") {
        const note = result.deliveryNote.slice(0, 200);
        const { data: applied, error: revErr } = await supabase.rpc(
          "review_redemption",
          {
            p_redemption_id: redemptionId,
            p_paid: true,
            p_delivery_note: note,
          }
        );
        if (!revErr && applied) {
          await supabase
            .from("g2bulk_spend_log")
            .update({
              order_uid: persistedOrderUid,
              actual_usd: actualUsd,
              status: "completed",
            })
            .eq("redemption_id", redemptionId);
          after(async () => {
            await notifyPayoutReviewed({
              redemptionId,
              paid: true,
              deliveryNote: note,
            });
          });
        }
      } else if (result.status === "FAILED") {
        const note = result.deliveryNote.slice(0, 200);
        const { data: applied, error: revErr } = await supabase.rpc(
          "review_redemption",
          {
            p_redemption_id: redemptionId,
            p_paid: false,
            p_delivery_note: note,
          }
        );
        if (!revErr && applied) {
          await supabase
            .from("g2bulk_spend_log")
            .update({
              order_uid: persistedOrderUid,
              actual_usd: actualUsd,
              status: "failed",
            })
            .eq("redemption_id", redemptionId);
          after(async () => {
            await notifyPayoutReviewed({
              redemptionId,
              paid: false,
              deliveryNote: note,
            });
          });
        }
      } else {
        await supabase
          .from("redemptions")
          .update({
            status: "processing",
            delivery_note: `Автомат системээр боловсруулж байна (#CX-${shortRef})`,
          })
          .eq("id", redemptionId)
          .eq("status", "processing");
        await supabase
          .from("g2bulk_spend_log")
          .update({
            order_uid: persistedOrderUid,
            actual_usd: actualUsd,
            status: "processing",
          })
          .eq("redemption_id", redemptionId);

        // Fast reconciliation via Next.js after() (+8s & +22s) so users don't wait 24h for Hobby Cron
        if (persistedOrderUid) {
          const orderUid = persistedOrderUid;
          const mapping = G2BULK_REWARD_MAP[rewardKey];
          if (mapping) {
            after(async () => {
              const delays = [8_000, 14_000];
              for (const delayMs of delays) {
                await new Promise((resolve) => setTimeout(resolve, delayMs));
                try {
                  const check =
                    mapping.kind === "product"
                      ? await getG2BulkProductDelivery(orderUid)
                      : await getG2BulkGameOrderStatus({
                          game: mapping.game,
                          orderId: orderUid,
                        });
                  if (check.status === "COMPLETED" || check.status === "FAILED") {
                    const codeText =
                      "deliveryItems" in check &&
                      Array.isArray(check.deliveryItems) &&
                      check.deliveryItems.length > 0
                        ? check.deliveryItems.join(", ")
                        : "";
                    const note =
                      check.status === "COMPLETED"
                        ? codeText
                          ? `Код: ${codeText} (#CX-${shortRef})`
                          : `Автомат системээр олгогдлоо (#CX-${shortRef})`
                        : `Хүсэлт амжилтгүй тул оноо буцаагдлаа (#CX-${shortRef})`;

                    const { data: applied, error: revErr } = await supabase.rpc(
                      "review_redemption",
                      {
                        p_redemption_id: redemptionId,
                        p_paid: check.status === "COMPLETED",
                        p_delivery_note: note.slice(0, 200),
                      }
                    );
                    if (!revErr && applied) {
                      await supabase
                        .from("g2bulk_spend_log")
                        .update({
                          status:
                            check.status === "COMPLETED" ? "completed" : "failed",
                        })
                        .eq("redemption_id", redemptionId);
                      await notifyPayoutReviewed({
                        redemptionId,
                        paid: check.status === "COMPLETED",
                        deliveryNote: note.slice(0, 200),
                      });
                    }
                    break;
                  }
                } catch {
                  // Continue to next poll attempt or user/cron reconciliation
                }
              }
            });
          }
        }
      }
    }

    return NextResponse.json({
      ok: true,
      orderId: result.orderId,
      orderUid: result.orderUid,
      status: result.status,
      priceUsd: result.priceUsd ?? null,
      deliveryItems: result.deliveryItems ?? null,
      deliveryNote: result.deliveryNote,
      finalizedInDb: Boolean(
        supabase &&
          lockedInDb &&
          (result.status === "COMPLETED" || result.status === "FAILED")
      ),
    });
  } catch {
    // Keep status as 'processing' so retries never double-dispatch an uncertain upstream request
    if (supabase && lockedInDb) {
      await supabase
        .from("redemptions")
        .update({
          status: "processing",
          delivery_note: `Дахин шалгах шаардлагатай (#CX-${shortRef})`,
        })
        .eq("id", redemptionId)
        .eq("status", "processing");
      await supabase
        .from("g2bulk_spend_log")
        .update({ status: "processing" })
        .eq("redemption_id", redemptionId);
    }

    return NextResponse.json(
      { ok: false, error: "Автомат захиалга илгээхэд алдаа гарлаа." },
      { status: 502 }
    );
  }
}
