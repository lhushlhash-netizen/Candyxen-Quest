import { after, NextResponse } from "next/server";
import { verifyAdminRequestAsync } from "@/lib/adminAuth";
import { notifyEbarimtCancelled } from "@/lib/notifications";
import { cancelQPayEbarimt, isQPayConfigured } from "@/lib/qpay";
import { guardBrowserApiAsync, readJsonWithLimit } from "@/lib/security";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

const PAYMENT_ID_RE = /^[A-Za-z0-9_-]{3,80}$/;

export async function POST(req: Request) {
  const blocked = await guardBrowserApiAsync(req, {
    scope: "qpay-ebarimt-cancel",
    limit: 15,
    windowMs: 60_000,
    maxBytes: 2_048,
  });
  if (blocked) return blocked;

  if (!(await verifyAdminRequestAsync(req))) {
    return NextResponse.json(
      { ok: false, error: "Зөвхөн Админ e-Баримт цуцлах эрхтэй." },
      { status: 401 }
    );
  }

  if (!isQPayConfigured()) {
    return NextResponse.json(
      { ok: false, error: "QPay тохиргоо сервер дээр хийгдээгүй байна." },
      { status: 503 }
    );
  }

  const supabase = createSupabaseAdminClient();
  if (!supabase) {
    return NextResponse.json(
      { ok: false, error: "Өгөгдлийн сангийн холболт алга." },
      { status: 503 }
    );
  }

  const parsed = await readJsonWithLimit<{
    paymentId?: string;
    note?: string;
  }>(req, 2_048);
  if (!parsed.ok) {
    return NextResponse.json(
      { ok: false, error: parsed.error },
      { status: parsed.status }
    );
  }

  const paymentId = String(parsed.data.paymentId ?? "").trim();
  if (!PAYMENT_ID_RE.test(paymentId)) {
    return NextResponse.json(
      { ok: false, error: "Хүчинтэй QPay paymentId шаардлагатай." },
      { status: 400 }
    );
  }

  const cleanNote = String(parsed.data.note ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .trim()
    .slice(0, 200);

  // P1-6: Look up matching advertiser_orders row BEFORE calling QPay
  const { data: order, error: lookupErr } = await supabase
    .from("advertiser_orders")
    .select(
      "id, contact, org_name, payment_ref, campaign_payload, ebarimt_status, qpay_ebarimt_id, ebarimt_ddtd"
    )
    .eq("qpay_payment_id", paymentId)
    .maybeSingle();

  if (lookupErr) {
    return NextResponse.json(
      { ok: false, error: "Захиалга шалгахад өгөгдлийн сангийн алдаа гарлаа." },
      { status: 500 }
    );
  }

  if (!order) {
    return NextResponse.json(
      { ok: false, error: "Энэ paymentId-тай захиалга олдсонгүй." },
      { status: 404 }
    );
  }

  if (order.qpay_ebarimt_id === "ISSUING") {
    return NextResponse.json(
      {
        ok: false,
        error: "Энэ захиалгад e-Баримт одоо үүсгэгдэж байна. Түр хүлээнэ үү.",
      },
      { status: 409 }
    );
  }

  if (order.ebarimt_status === "cancelled") {
    return NextResponse.json(
      { ok: false, error: "Энэ захиалгын e-Баримт аль хэдийн цуцлагдсан байна." },
      { status: 409 }
    );
  }

  if (order.ebarimt_status !== "issued") {
    return NextResponse.json(
      {
        ok: false,
        error: "Энэ захиалгад цуцлах боломжтой идэвхтэй e-Баримт олдсонгүй.",
      },
      { status: 409 }
    );
  }

  try {
    const result = await cancelQPayEbarimt(
      paymentId,
      cleanNote || `Order ${order.payment_ref ?? order.id} eBarimt cancel`
    );

    if (!result.ok) {
      const upperCode = String(result.errorCode ?? result.message).toUpperCase();
      const httpStatus =
        upperCode.includes("NOTSUPPERDED") ||
        upperCode.includes("NOT_SUPPORTED") ||
        result.status === 422
          ? 422
          : result.status === 400
            ? 400
            : result.status === 404
              ? 404
              : result.status === 409
                ? 409
                : 502;

      return NextResponse.json(
        {
          ok: false,
          code: result.errorCode,
          status: result.status,
          error: result.message,
        },
        { status: httpStatus }
      );
    }

    // P0-5 & P0-6: NEVER wipe qpay_ebarimt_id, ebarimt_ddtd, or qpay_ebarimt_data (5-year tax audit trail!)
    const cancelledAtIso = new Date().toISOString();
    const { data: updatedRow, error: dbErr } = await supabase
      .from("advertiser_orders")
      .update({
        ebarimt_status: "cancelled",
        ebarimt_cancelled_at: cancelledAtIso,
        ebarimt_note: cleanNote || "QPay API-аар цуцлагдсан",
        ebarimt_lock_at: null,
      })
      .eq("id", order.id)
      .eq("ebarimt_status", "issued")
      .select("id")
      .maybeSingle();

    if (dbErr || !updatedRow) {
      console.error(
        "[qpay/ebarimt/cancel] CRITICAL: QPay cancelled eBarimt but DB sync failed",
        {
          orderId: order.id,
          paymentId,
          ebarimtId: order.qpay_ebarimt_id,
          ddtd: order.ebarimt_ddtd,
          code: dbErr?.code ?? "NO_ROWS_UPDATED",
        }
      );
      return NextResponse.json(
        {
          ok: false,
          code: "DB_SYNC_FAILED",
          ebarimtId: order.qpay_ebarimt_id
            ? String(order.qpay_ebarimt_id)
            : undefined,
          ddtd: order.ebarimt_ddtd ? String(order.ebarimt_ddtd) : undefined,
          error:
            "e-Баримт QPay дээр цуцлагдсан боловч өгөгдлийн сан шинэчлэхэд алдаа гарлаа. Гараар төлөв шинэчилнэ үү.",
        },
        { status: 500 }
      );
    }

    // P2 #20: Non-blocking email notification
    const contactStr = String(order.contact ?? "").trim();
    const payloadObj = (order.campaign_payload ?? {}) as { title?: string };
    const orderTitle = String(payloadObj?.title ?? order.org_name ?? "Захиалга");
    if (contactStr.includes("@")) {
      after(async () => {
        try {
          await notifyEbarimtCancelled({
            contact: contactStr,
            title: orderTitle,
            refCode: String(order.payment_ref ?? order.id),
            ddtd: order.ebarimt_ddtd ? String(order.ebarimt_ddtd) : undefined,
            ebarimtId: order.qpay_ebarimt_id
              ? String(order.qpay_ebarimt_id)
              : undefined,
            note: cleanNote || "QPay API-аар цуцлагдсан",
          });
        } catch {
          // Non-blocking
        }
      });
    }

    return NextResponse.json({
      ok: true,
      status: result.status,
      cancelledAt: cancelledAtIso,
      message: result.message,
    });
  } catch (err) {
    console.error("[qpay/ebarimt/cancel] Unexpected error", {
      paymentId,
      error: err instanceof Error ? err.message : "unknown",
    });
    return NextResponse.json(
      {
        ok: false,
        error: "QPay eBarimt цуцлах хүсэлт илгээхэд серверийн алдаа гарлаа.",
      },
      { status: 502 }
    );
  }
}
