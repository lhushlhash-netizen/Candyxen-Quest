import { after, NextResponse } from "next/server";
import { verifyAdminRequestAsync } from "@/lib/adminAuth";
import {
  G2BULK_REWARD_MAP,
  getG2BulkGameOrderStatus,
  getG2BulkProductDelivery,
  isG2BulkConfigured,
} from "@/lib/g2bulk";
import { notifyPayoutReviewed } from "@/lib/notifications";
import { guardBrowserApiAsync, readJsonWithLimit } from "@/lib/security";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: Request) {
  const blocked = await guardBrowserApiAsync(req, {
    scope: "int-track",
    limit: 30,
    windowMs: 60_000,
    maxBytes: 2_048,
  });
  if (blocked) return new NextResponse(null, { status: 404 });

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
    kind?: "game" | "product";
    orderId?: string | number;
    game?: string;
  }>(req, 2_048);
  if (!parsed.ok) {
    return NextResponse.json(
      { ok: false, error: parsed.error },
      { status: parsed.status }
    );
  }

  // Lookup by redemptionId and auto-finalize via review_redemption if COMPLETED / FAILED
  if (parsed.data.redemptionId) {
    const redemptionId = String(parsed.data.redemptionId).trim();
    if (!UUID_RE.test(redemptionId)) {
      return NextResponse.json(
        { ok: false, error: "Хүчинтэй redemptionId шаардлагатай." },
        { status: 400 }
      );
    }
    const supabase = createSupabaseAdminClient();
    if (!supabase) {
      return NextResponse.json(
        { ok: false, error: "Өгөгдлийн сангийн холболт алга." },
        { status: 503 }
      );
    }
    const { data: spendLog } = await supabase
      .from("g2bulk_spend_log")
      .select("order_uid, reward_key, status")
      .eq("redemption_id", redemptionId)
      .maybeSingle();

    const orderUid = String(spendLog?.order_uid ?? "").trim();
    const rewardKey = String(spendLog?.reward_key ?? "").trim();
    const mapping = G2BULK_REWARD_MAP[rewardKey];
    if (!orderUid || !mapping) {
      return NextResponse.json(
        { ok: false, error: "Нийлүүлэгчийн захиалгын дугаар олдсонгүй." },
        { status: 404 }
      );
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

        const { data: applied, error: revErr } = await supabase.rpc(
          "review_redemption",
          {
            p_redemption_id: redemptionId,
            p_paid: res.status === "COMPLETED",
            p_delivery_note: note.slice(0, 200),
          }
        );
        if (!revErr && applied) {
          await supabase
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
          status: res.status,
          deliveryNote: note.slice(0, 200),
          finalizedInDb: Boolean(!revErr),
        });
      }

      return NextResponse.json({
        ok: true,
        status: res.status,
        deliveryNote: "Одоогоор боловсруулагдаж байна.",
      });
    } catch {
      return NextResponse.json(
        { ok: false, error: "Захиалгын төлөв шалгаж чадсангүй." },
        { status: 502 }
      );
    }
  }

  const orderId = parsed.data.orderId;
  if (!orderId) {
    return NextResponse.json(
      { ok: false, error: "orderId эсвэл redemptionId шаардлагатай." },
      { status: 400 }
    );
  }

  try {
    if (parsed.data.kind === "product") {
      const data = await getG2BulkProductDelivery(orderId);
      return NextResponse.json({ ok: true, kind: "product", data });
    }
    const game = String(parsed.data.game ?? "mlbb_br").trim();
    const data = await getG2BulkGameOrderStatus({ game, orderId });
    return NextResponse.json({ ok: true, kind: "game", data });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Захиалгын төлөв шалгаж чадсангүй." },
      { status: 502 }
    );
  }
}
