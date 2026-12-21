import { after, NextResponse } from "next/server";
import {
  G2BULK_REWARD_MAP,
  getG2BulkGameOrderStatus,
  getG2BulkProductDelivery,
  isG2BulkConfigured,
} from "@/lib/g2bulk";
import { notifyPayoutReviewed } from "@/lib/notifications";
import { guardBrowserApiAsync, readJsonWithLimit } from "@/lib/security";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { createSupabaseServerAuthClient } from "@/lib/supabase/serverAuth";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: Request) {
  const blocked = await guardBrowserApiAsync(req, {
    scope: "redemption-check-status",
    limit: 12,
    windowMs: 60_000,
    maxBytes: 2_048,
  });
  if (blocked) return blocked;

  const supabaseAuth = await createSupabaseServerAuthClient();
  const supabaseAdmin = createSupabaseAdminClient();
  if (!supabaseAuth || !supabaseAdmin) {
    return NextResponse.json(
      { ok: false, error: "Үйлчилгээ түр ажиллахгүй байна." },
      { status: 503 }
    );
  }

  const { data: userData } = await supabaseAuth.auth.getUser();
  const userId = userData?.user?.id;
  if (!userId) {
    return NextResponse.json(
      { ok: false, error: "Нэвтрэх шаардлагатай." },
      { status: 401 }
    );
  }

  const parsed = await readJsonWithLimit<{ redemptionId?: string }>(req, 2_048);
  if (!parsed.ok) {
    return NextResponse.json(
      { ok: false, error: parsed.error },
      { status: parsed.status }
    );
  }

  const redemptionId = String(parsed.data.redemptionId ?? "").trim();
  if (!UUID_RE.test(redemptionId)) {
    return NextResponse.json(
      { ok: false, error: "Хүчинтэй хүсэлтийн дугаар шаардлагатай." },
      { status: 400 }
    );
  }

  const { data: red } = await supabaseAdmin
    .from("redemptions")
    .select("id, user_id, reward_key, status, created_at, delivery_note")
    .eq("id", redemptionId)
    .maybeSingle();

  if (!red || String(red.user_id) !== userId) {
    return NextResponse.json(
      { ok: false, error: "Хүсэлт олдсонгүй." },
      { status: 404 }
    );
  }

  if (red.status !== "processing") {
    return NextResponse.json({
      ok: true,
      status: red.status,
      deliveryNote: red.delivery_note ?? null,
    });
  }

  const { data: spendLog } = await supabaseAdmin
    .from("g2bulk_spend_log")
    .select("order_uid, reward_key, status, created_at")
    .eq("redemption_id", redemptionId)
    .maybeSingle();

  const dispatchTimestamp = spendLog?.created_at ?? red.created_at;
  const ageMs = Date.now() - new Date(String(dispatchTimestamp)).getTime();
  if (Number.isFinite(ageMs) && ageMs < 20_000) {
    return NextResponse.json({
      ok: true,
      status: "processing",
      message: "Захиалга дөнгөж илгээгдсэн байна. 20 секундийн дараа шалгана уу.",
    });
  }

  if (!isG2BulkConfigured()) {
    return NextResponse.json({
      ok: true,
      status: "processing",
      message: "Төлөв шалгагч түр хүлээлгэж байна.",
    });
  }

  const orderUid = String(spendLog?.order_uid ?? "").trim();
  const rewardKey = String(spendLog?.reward_key ?? red.reward_key ?? "").trim();
  const mapping = G2BULK_REWARD_MAP[rewardKey];
  if (!orderUid || !mapping) {
    return NextResponse.json({
      ok: true,
      status: "processing",
      message: "Одоогоор боловсруулж байна.",
    });
  }

  try {
    const res =
      mapping.kind === "product"
        ? await getG2BulkProductDelivery(orderUid)
        : await getG2BulkGameOrderStatus({
            game: mapping.game,
            orderId: orderUid,
          });

    if (res.status === "COMPLETED" || res.status === "FAILED") {
      const shortRef = redemptionId.replace(/-/g, "").slice(0, 6).toUpperCase();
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

      const { data: applied, error: revErr } = await supabaseAdmin.rpc(
        "review_redemption",
        {
          p_redemption_id: redemptionId,
          p_paid: res.status === "COMPLETED",
          p_delivery_note: note.slice(0, 200),
        }
      );
      if (revErr) {
        return NextResponse.json(
          { ok: false, error: "Төлөв шинэчилж чадсангүй. Түр хүлээнэ үү." },
          { status: 500 }
        );
      }
      if (applied) {
        await supabaseAdmin
          .from("g2bulk_spend_log")
          .update({ status: res.status === "COMPLETED" ? "completed" : "failed" })
          .eq("redemption_id", redemptionId);
        after(async () => {
          await notifyPayoutReviewed({
            redemptionId,
            paid: res.status === "COMPLETED",
            deliveryNote: note.slice(0, 200),
          });
        });
      }

      return NextResponse.json({
        ok: true,
        status: res.status === "COMPLETED" ? "paid" : "refunded",
        deliveryNote: note.slice(0, 200),
      });
    }

    return NextResponse.json({
      ok: true,
      status: "processing",
      message: "Захиалга боловсруулагдаж байна. Түр хүлээгээд дахин шалгана уу.",
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Төлөв шалгаж чадсангүй. Түр хүлээнэ үү." },
      { status: 502 }
    );
  }
}
