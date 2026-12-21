import { after, NextResponse } from "next/server";
import { activateSupabaseOrderByRef } from "@/lib/orderActivation";
import { notifyAdvertiserOrderPaid } from "@/lib/notifications";
import {
  checkQPayPayment,
  getCachedQPayInvoice,
  getQPayPaymentById,
  isQPayConfigured,
  markCachedQPayInvoicePaid,
  verifyQPayCallbackSig,
} from "@/lib/qpay";
import { checkRateLimitDistributed, getClientIp } from "@/lib/security";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

const PAYMENT_REF_RE = /^DAAL-[A-Z0-9]{4,16}$/;

async function handleQPayCallback(req: Request) {
  const ip = getClientIp(req);
  const rl = await checkRateLimitDistributed(`qpay-cb:${ip}`, 60, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Rate limited" },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  if (!isQPayConfigured()) {
    return NextResponse.json(
      { ok: false, error: "QPay not configured" },
      { status: 503 }
    );
  }

  const url = new URL(req.url);
  const ref = (url.searchParams.get("ref") ?? "").trim().toUpperCase();
  const sig = (url.searchParams.get("sig") ?? "").trim();
  const qpayPaymentId = (url.searchParams.get("qpay_payment_id") ?? "").trim();

  if (!PAYMENT_REF_RE.test(ref) || !verifyQPayCallbackSig(ref, sig)) {
    return NextResponse.json(
      { ok: false, error: "Invalid callback signature" },
      { status: 401 }
    );
  }

  const supabase = createSupabaseAdminClient();
  const cached = getCachedQPayInvoice(ref);

  let invoiceId = cached?.invoiceId ?? "";
  let invoiceCandidates: string[] = invoiceId ? [invoiceId] : [];
  let expectedAmountMnt = cached?.amountMnt;
  let orderIdForUpdate: string | null = null;
  let alreadyActivatedMissingPaymentId = false;

  if (supabase) {
    const { data: ord } = await supabase
      .from("advertiser_orders")
      .select(
        "id, status, refund_status, qpay_invoice_id, qpay_invoice_ids, qpay_payment_id, estimated_price_mnt"
      )
      .eq("payment_ref", ref)
      .maybeSingle();
    if (!ord) {
      return NextResponse.json(
        { ok: false, error: "Order not found" },
        { status: 404 }
      );
    }
    orderIdForUpdate = String(ord.id);
    if (ord.status === "refunded" || ord.refund_status === "completed") {
      return NextResponse.json({ ok: true, status: "refunded", ref });
    }

    const isAlreadyActivated =
      ord.status === "live" ||
      ord.status === "completed" ||
      ord.status === "paid_pending_review";

    // P1-3: Only short-circuit already-activated orders if qpay_payment_id is already persisted!
    if (isAlreadyActivated && ord.qpay_payment_id) {
      return NextResponse.json({
        ok: true,
        status: "already_activated",
        ref,
      });
    }
    if (isAlreadyActivated && !ord.qpay_payment_id) {
      alreadyActivatedMissingPaymentId = true;
    }

    const arr = Array.isArray(ord.qpay_invoice_ids)
      ? ord.qpay_invoice_ids.map((x) => String(x)).filter(Boolean)
      : [];
    if (ord.qpay_invoice_id) {
      arr.push(String(ord.qpay_invoice_id));
    }
    if (invoiceId) arr.push(invoiceId);
    invoiceCandidates = Array.from(new Set(arr)).reverse();
    invoiceId = invoiceCandidates[0] ?? "";
    if (!expectedAmountMnt && Number(ord.estimated_price_mnt ?? 0) > 0) {
      expectedAmountMnt = Number(ord.estimated_price_mnt);
    }
  }

  const matchesSenderRef = (senderNo: string | undefined, canonicalRef: string) =>
    Boolean(
      senderNo &&
        (senderNo === canonicalRef || senderNo.startsWith(`${canonicalRef}-R`))
    );

  let paid = false;
  let paidAmount = 0;
  let receipt: Awaited<ReturnType<typeof getQPayPaymentById>>["receipt"];
  let verifiedPaymentId: string | undefined;

  try {
    if (invoiceCandidates.length > 0) {
      let checkedOkCount = 0;
      let lastCandidateErr: unknown = null;
      for (const candidateId of invoiceCandidates) {
        try {
          const checkRes = await checkQPayPayment({
            invoiceId: candidateId,
            senderInvoiceNo: ref,
            expectedAmountMnt,
          });
          checkedOkCount += 1;
          if (checkRes.paid) {
            paid = true;
            paidAmount = checkRes.paidAmount;
            receipt = checkRes.receipt;
            verifiedPaymentId = checkRes.paymentId ?? checkRes.receipt?.paymentId;
            break;
          }
        } catch (candErr) {
          lastCandidateErr = candErr;
        }
      }
      if (!paid && checkedOkCount === 0 && lastCandidateErr) {
        throw lastCandidateErr;
      }
      // If paid via invoice check without a paymentId in rows, verify query qpay_payment_id via QPay API
      if (paid && !verifiedPaymentId && qpayPaymentId) {
        const paymentRes = await getQPayPaymentById(qpayPaymentId);
        if (
          paymentRes.paid &&
          (!paymentRes.senderInvoiceNo ||
            matchesSenderRef(paymentRes.senderInvoiceNo, ref))
        ) {
          verifiedPaymentId = paymentRes.receipt?.paymentId ?? qpayPaymentId;
          receipt = receipt ?? paymentRes.receipt;
        }
      }
    } else if (qpayPaymentId) {
      const paymentRes = await getQPayPaymentById(qpayPaymentId);
      if (
        paymentRes.senderInvoiceNo &&
        !matchesSenderRef(paymentRes.senderInvoiceNo, ref)
      ) {
        return NextResponse.json(
          { ok: false, error: "Payment invoice reference mismatch" },
          { status: 400 }
        );
      }
      if (
        paymentRes.paid &&
        expectedAmountMnt &&
        expectedAmountMnt > 0 &&
        paymentRes.paidAmount < expectedAmountMnt
      ) {
        return NextResponse.json(
          { ok: false, error: "Paid amount is lower than invoice price" },
          { status: 400 }
        );
      }
      paid = paymentRes.paid;
      paidAmount = paymentRes.paidAmount;
      receipt = paymentRes.receipt;
      verifiedPaymentId = paymentRes.paid
        ? (paymentRes.receipt?.paymentId ?? qpayPaymentId)
        : undefined;
    } else {
      return NextResponse.json({
        ok: true,
        status: "pending_verification",
      });
    }
  } catch {
    return NextResponse.json(
      { ok: false, error: "Payment check failed" },
      { status: 502 }
    );
  }

  if (!paid) {
    return NextResponse.json({ ok: true, status: "pending" });
  }

  if (
    expectedAmountMnt &&
    expectedAmountMnt > 0 &&
    paidAmount < expectedAmountMnt
  ) {
    return NextResponse.json(
      { ok: false, error: "Paid amount is lower than invoice price" },
      { status: 400 }
    );
  }

  const finalPaymentId = receipt?.paymentId || verifiedPaymentId || undefined;
  markCachedQPayInvoicePaid(ref, paidAmount, finalPaymentId, receipt);

  if (supabase && orderIdForUpdate) {
    // P1-3: Persist qpay_payment_id & receipt idempotently using `.is("qpay_payment_id", null)`
    // so concurrent callback + check never leave qpay_payment_id = NULL, and fail cleanly on ANY DB error!
    if (finalPaymentId || receipt) {
      const updatePayload: Record<string, unknown> = {
        ...(finalPaymentId ? { qpay_payment_id: finalPaymentId } : {}),
        ...(receipt ? { qpay_receipt: receipt } : {}),
      };
      const baseQuery = supabase
        .from("advertiser_orders")
        .update(updatePayload)
        .eq("id", orderIdForUpdate);
      const { error: payUpdErr } = finalPaymentId
        ? await baseQuery.is("qpay_payment_id", null)
        : await baseQuery;

      if (payUpdErr) {
        if (payUpdErr.code === "23505") {
          return NextResponse.json(
            { ok: false, error: "Payment ID already claimed by another order" },
            { status: 409 }
          );
        }
        console.error("[qpay/callback] Failed to persist qpay_payment_id", {
          orderId: orderIdForUpdate,
          ref,
          code: payUpdErr.code,
        });
        return NextResponse.json(
          { ok: false, error: "Failed to persist payment record" },
          { status: 500 }
        );
      }
    }

    if (alreadyActivatedMissingPaymentId) {
      return NextResponse.json({
        ok: true,
        status: "already_activated",
        backfilledPaymentId: Boolean(finalPaymentId),
        ref,
      });
    }

    const res = await activateSupabaseOrderByRef(ref, paidAmount);
    if (!res.ok) {
      return NextResponse.json(
        { ok: false, error: res.error },
        { status: res.statusCode }
      );
    }
    if (res.status === "activated") {
      after(async () => {
        try {
          const { data: ord } = await supabase
            .from("advertiser_orders")
            .select("contact, org_name, campaign_payload")
            .eq("payment_ref", ref)
            .maybeSingle();
          if (!ord?.contact) return;
          const payloadObj = ord.campaign_payload as { title?: string } | null;
          await notifyAdvertiserOrderPaid({
            contact: String(ord.contact),
            title: String(payloadObj?.title ?? ord.org_name ?? "Захиалга"),
            amountMnt: paidAmount,
            refCode: ref,
          });
        } catch {
          // Non-blocking
        }
      });
    }
  }

  return NextResponse.json({ ok: true, status: "paid", ref, paidAmount });
}

export async function GET(req: Request) {
  return handleQPayCallback(req);
}

export async function POST(req: Request) {
  return handleQPayCallback(req);
}
