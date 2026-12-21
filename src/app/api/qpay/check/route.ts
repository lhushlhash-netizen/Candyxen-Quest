import { NextResponse } from "next/server";
import { verifyAdminRequestAsync } from "@/lib/adminAuth";
import { activateSupabaseOrderByRef } from "@/lib/orderActivation";
import {
  checkQPayPayment,
  getCachedQPayInvoice,
  isQPayConfigured,
  type QPayPaymentReceipt,
} from "@/lib/qpay";
import { guardBrowserApiAsync, readJsonWithLimit } from "@/lib/security";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { createSupabaseServerAuthClient } from "@/lib/supabase/serverAuth";

const PAYMENT_REF_RE = /^DAAL-[A-Z0-9]{4,16}$/;

export async function POST(req: Request) {
  const blocked = await guardBrowserApiAsync(req, {
    scope: "qpay-check",
    limit: 20,
    windowMs: 60_000,
    maxBytes: 4_096,
  });
  if (blocked) return blocked;

  if (!isQPayConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Төлбөрийн систем түр ажиллахгүй байна." },
      { status: 503 }
    );
  }

  const isAdmin = await verifyAdminRequestAsync(req);
  const supabaseAuth = await createSupabaseServerAuthClient();
  let callerUserId: string | null = null;
  if (supabaseAuth) {
    const { data: userData } = await supabaseAuth.auth.getUser();
    callerUserId = userData?.user?.id ?? null;
  }
  if (!isAdmin && !callerUserId) {
    return NextResponse.json(
      { ok: false, error: "Төлбөр шалгахын тулд эхлээд нэвтэрч орно уу." },
      { status: 401 }
    );
  }

  const parsed = await readJsonWithLimit<{
    paymentRef?: string;
  }>(req, 4_096);
  if (!parsed.ok) {
    return NextResponse.json(
      { ok: false, error: parsed.error },
      { status: parsed.status }
    );
  }

  const paymentRef = String(parsed.data.paymentRef ?? "")
    .trim()
    .toUpperCase();
  if (!PAYMENT_REF_RE.test(paymentRef)) {
    return NextResponse.json(
      { ok: false, error: "Хүчинтэй paymentRef шаардлагатай." },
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

  const { data: order } = await supabase
    .from("advertiser_orders")
    .select(
      "id, creator_id, status, refund_status, estimated_price_mnt, qpay_invoice_id, qpay_invoice_ids, qpay_payment_id, qpay_receipt"
    )
    .eq("payment_ref", paymentRef)
    .maybeSingle();

  if (!order) {
    return NextResponse.json(
      { ok: false, error: "Захиалга олдсонгүй." },
      { status: 404 }
    );
  }

  if (!isAdmin && String(order.creator_id ?? "") !== callerUserId) {
    return NextResponse.json(
      { ok: false, error: "Энэ захиалгыг шалгах эрхгүй байна." },
      { status: 403 }
    );
  }

  const persistedPaymentId = order.qpay_payment_id
    ? String(order.qpay_payment_id)
    : undefined;
  const persistedReceipt =
    (order.qpay_receipt as QPayPaymentReceipt | null) ?? undefined;

  if (order.status === "refunded" || order.refund_status === "completed") {
    return NextResponse.json(
      { ok: false, error: "Энэ захиалга буцаагдсан байна." },
      { status: 409 }
    );
  }

  const cached = getCachedQPayInvoice(paymentRef);
  const rawIds = Array.isArray(order.qpay_invoice_ids)
    ? order.qpay_invoice_ids.map((x) => String(x)).filter(Boolean)
    : [];
  if (order.qpay_invoice_id) rawIds.push(String(order.qpay_invoice_id));
  if (cached?.invoiceId) rawIds.push(cached.invoiceId);
  const invoiceCandidates = Array.from(new Set(rawIds)).reverse();
  const expectedAmountMnt = Number(order.estimated_price_mnt ?? 0);

  const isAlreadyActivated =
    order.status === "live" ||
    order.status === "completed" ||
    order.status === "paid_pending_review";

  // P1-3: If already activated AND qpay_payment_id is present, return immediately.
  // If already activated BUT qpay_payment_id is NULL, allow idempotent QPay backfill!
  if (isAlreadyActivated && persistedPaymentId) {
    return NextResponse.json({
      ok: true,
      paid: true,
      activated: true,
      orderStatus: order.status,
      paidAmount: expectedAmountMnt,
      paymentId: persistedPaymentId,
      receipt: persistedReceipt ?? cached?.receipt,
    });
  }

  if (!isAlreadyActivated && order.status !== "awaiting_payment") {
    return NextResponse.json(
      { ok: false, error: "Энэ захиалга төлбөр хүлээгдэж буй төлөвт биш байна." },
      { status: 409 }
    );
  }

  if (invoiceCandidates.length === 0 || expectedAmountMnt <= 0) {
    if (isAlreadyActivated) {
      return NextResponse.json({
        ok: true,
        paid: true,
        activated: true,
        orderStatus: order.status,
        paidAmount: expectedAmountMnt,
        paymentId: cached?.paymentId,
        receipt: persistedReceipt ?? cached?.receipt,
      });
    }
    return NextResponse.json(
      { ok: false, error: "Энэ захиалгын нэхэмжлэх үүсээгүй байна." },
      { status: 409 }
    );
  }

  try {
    let status: Awaited<ReturnType<typeof checkQPayPayment>> = {
      paid: false,
      paidAmount: 0,
      invoiceId: invoiceCandidates[0] ?? "",
      rows: [],
    };
    let checkedOkCount = 0;
    let lastCandidateErr: unknown = null;
    for (const candidateId of invoiceCandidates) {
      try {
        const checkRes = await checkQPayPayment({
          invoiceId: candidateId,
          senderInvoiceNo: paymentRef,
          expectedAmountMnt,
        });
        checkedOkCount += 1;
        if (checkRes.paid) {
          status = checkRes;
          break;
        }
      } catch (candErr) {
        lastCandidateErr = candErr;
      }
    }
    if (!status.paid && checkedOkCount === 0 && lastCandidateErr) {
      throw lastCandidateErr;
    }

    if (status.paid) {
      if (status.paidAmount < expectedAmountMnt) {
        return NextResponse.json(
          { ok: false, error: "Төлсөн дүн захиалгын дүнд хүрэхгүй байна." },
          { status: 409 }
        );
      }

      const finalPaymentId =
        status.paymentId ?? persistedPaymentId ?? cached?.paymentId;
      const finalReceipt =
        status.receipt ?? persistedReceipt ?? cached?.receipt;

      // Reject replay if this QPay payment_id is already attached to another order
      if (finalPaymentId) {
        const { data: existingOrder } = await supabase
          .from("advertiser_orders")
          .select("id")
          .eq("qpay_payment_id", finalPaymentId)
          .neq("id", order.id)
          .limit(1)
          .maybeSingle();

        if (existingOrder) {
          return NextResponse.json(
            {
              ok: false,
              error: "Энэ төлбөр аль хэдийн өөр захиалгад ашиглагдсан байна.",
            },
            { status: 409 }
          );
        }
      }

      // P1-3: Persist qpay_payment_id idempotently even if callback already activated the order
      if (finalPaymentId || finalReceipt) {
        const updatePayload: Record<string, unknown> = {
          ...(finalPaymentId ? { qpay_payment_id: finalPaymentId } : {}),
          ...(finalReceipt ? { qpay_receipt: finalReceipt } : {}),
        };
        const baseQuery = supabase
          .from("advertiser_orders")
          .update(updatePayload)
          .eq("id", order.id);
        const { error: updErr } = finalPaymentId
          ? await baseQuery.is("qpay_payment_id", null)
          : await baseQuery;

        if (updErr) {
          if (updErr.code === "23505") {
            return NextResponse.json(
              {
                ok: false,
                error: "Энэ төлбөр аль хэдийн өөр захиалгад ашиглагдсан байна.",
              },
              { status: 409 }
            );
          }
          console.error("[qpay/check] Failed to persist qpay_payment_id", {
            orderId: order.id,
            paymentRef,
            code: updErr.code,
          });
          return NextResponse.json(
            {
              ok: false,
              error: "Төлбөрийн мэдээлэл хадгалахад алдаа гарлаа. Дахин оролдоно уу.",
            },
            { status: 500 }
          );
        }
      }

      if (isAlreadyActivated) {
        return NextResponse.json({
          ok: true,
          paid: true,
          activated: true,
          orderStatus: order.status,
          paidAmount: status.paidAmount,
          paymentId: finalPaymentId,
          receipt: finalReceipt,
        });
      }

      const res = await activateSupabaseOrderByRef(
        paymentRef,
        status.paidAmount
      );

      return NextResponse.json({
        ok: true,
        paid: true,
        paidAmount: status.paidAmount,
        paymentId: finalPaymentId,
        receipt: finalReceipt,
        activated: res.ok,
        orderStatus: res.ok ? res.orderStatus : undefined,
      });
    }

    if (isAlreadyActivated) {
      return NextResponse.json({
        ok: true,
        paid: true,
        activated: true,
        orderStatus: order.status,
        paidAmount: expectedAmountMnt,
        paymentId: cached?.paymentId,
        receipt: persistedReceipt ?? cached?.receipt,
      });
    }

    return NextResponse.json({
      ok: true,
      paid: false,
      paidAmount: 0,
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Төлбөр шалгаж чадсангүй. Түр хүлээгээд дахин оролдоно уу." },
      { status: 502 }
    );
  }
}
