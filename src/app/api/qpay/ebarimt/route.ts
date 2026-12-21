import { after, NextResponse } from "next/server";
import { verifyAdminRequestAsync } from "@/lib/adminAuth";
import {
  mapEbarimtDataFromRow,
  mapEbarimtStatusFromRow,
  mapQPayEbarimtError,
  validateEbarimtReceiver,
} from "@/lib/ebarimt";
import { notifyEbarimtIssued } from "@/lib/notifications";
import { createQPayEbarimt, isQPayConfigured } from "@/lib/qpay";
import {
  checkRateLimitDistributed,
  getClientIp,
  guardBrowserApiAsync,
  readJsonWithLimit,
} from "@/lib/security";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { createSupabaseServerAuthClient } from "@/lib/supabase/serverAuth";

const PAYMENT_REF_RE = /^DAAL-[A-Z0-9]{4,16}$/;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EBARIMT_LOCK_TTL_MS = 90_000;

/**
 * Authenticated GET /api/qpay/ebarimt?orderId=<uuid> (or ?paymentRef=DAAL-...)
 * Returns persisted full eBarimt 3.0 receipt (DDTD, QR data, lottery, VAT, city tax, status, timestamps)
 * so refreshing or revisiting /advertise/manage always displays the full receipt.
 */
export async function GET(req: Request) {
  const ip = getClientIp(req);
  const rl = await checkRateLimitDistributed(`qpay-ebarimt-get:${ip}`, 60, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Хэт олон хүсэлт илгээлээ. Түр хүлээнэ үү." },
      {
        status: 429,
        headers: {
          "Retry-After": String(rl.retryAfterSec),
          "Cache-Control": "no-store, private",
        },
      }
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
      { ok: false, error: "e-Баримт харахын тулд эхлээд нэвтэрч орно уу." },
      { status: 401, headers: { "Cache-Control": "no-store, private" } }
    );
  }

  const url = new URL(req.url);
  const orderId = (url.searchParams.get("orderId") ?? "").trim();
  const paymentRef = (url.searchParams.get("paymentRef") ?? "")
    .trim()
    .toUpperCase();

  if (!UUID_RE.test(orderId) && !PAYMENT_REF_RE.test(paymentRef)) {
    return NextResponse.json(
      { ok: false, error: "Хүчинтэй orderId эсвэл paymentRef шаардлагатай." },
      { status: 400, headers: { "Cache-Control": "no-store, private" } }
    );
  }

  const supabase = createSupabaseAdminClient();
  if (!supabase) {
    return NextResponse.json(
      { ok: false, error: "Өгөгдлийн сангийн холболт алга." },
      { status: 503, headers: { "Cache-Control": "no-store, private" } }
    );
  }

  const baseSelect = supabase
    .from("advertiser_orders")
    .select(
      "id, creator_id, payment_ref, status, refund_status, estimated_price_mnt, qpay_payment_id, ebarimt_status, qpay_ebarimt_id, ebarimt_ddtd, qpay_ebarimt_data, ebarimt_issued_at, ebarimt_cancelled_at, ebarimt_note"
    );

  const { data: order } = UUID_RE.test(orderId)
    ? await baseSelect.eq("id", orderId).maybeSingle()
    : await baseSelect.eq("payment_ref", paymentRef).maybeSingle();

  if (!order) {
    return NextResponse.json(
      { ok: false, error: "Захиалга олдсонгүй." },
      { status: 404, headers: { "Cache-Control": "no-store, private" } }
    );
  }

  if (!isAdmin && String(order.creator_id ?? "") !== callerUserId) {
    return NextResponse.json(
      { ok: false, error: "Энэ захиалгын e-Баримтыг харах эрхгүй байна." },
      { status: 403, headers: { "Cache-Control": "no-store, private" } }
    );
  }

  const ebarimtStatus = mapEbarimtStatusFromRow(
    order.ebarimt_status,
    order.qpay_ebarimt_id
  );
  const receipt = mapEbarimtDataFromRow(
    order.qpay_ebarimt_data,
    order.qpay_ebarimt_id,
    order.ebarimt_ddtd
  );
  const isPaidStatus =
    order.status === "live" ||
    order.status === "completed" ||
    order.status === "paid_pending_review";
  const isRefundBlocked =
    order.status === "refunded" ||
    order.refund_status === "requested" ||
    order.refund_status === "processing" ||
    order.refund_status === "completed";

  return NextResponse.json(
    {
      ok: true,
      orderId: String(order.id),
      paymentRef: order.payment_ref ? String(order.payment_ref) : undefined,
      ebarimtStatus,
      ebarimtId:
        order.qpay_ebarimt_id && order.qpay_ebarimt_id !== "ISSUING"
          ? String(order.qpay_ebarimt_id)
          : undefined,
      ddtd: order.ebarimt_ddtd ? String(order.ebarimt_ddtd) : receipt?.ddtd,
      ebarimt: receipt,
      issuedAt: order.ebarimt_issued_at
        ? String(order.ebarimt_issued_at)
        : undefined,
      cancelledAt: order.ebarimt_cancelled_at
        ? String(order.ebarimt_cancelled_at)
        : undefined,
      note: order.ebarimt_note ? String(order.ebarimt_note) : undefined,
      canIssue: Boolean(
        isPaidStatus &&
          !isRefundBlocked &&
          order.qpay_payment_id &&
          ebarimtStatus === "none"
      ),
    },
    { headers: { "Cache-Control": "no-store, private" } }
  );
}

export async function POST(req: Request) {
  const blocked = await guardBrowserApiAsync(req, {
    scope: "qpay-ebarimt",
    limit: 15,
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
      { ok: false, error: "e-Баримт үүсгэхийн тулд эхлээд нэвтэрч орно уу." },
      { status: 401 }
    );
  }

  const parsed = await readJsonWithLimit<{
    orderId?: string;
    paymentRef?: string;
    receiverType?: "CITIZEN" | "COMPANY";
    receiver?: string;
  }>(req, 4_096);
  if (!parsed.ok) {
    return NextResponse.json(
      { ok: false, error: parsed.error },
      { status: parsed.status }
    );
  }

  const orderIdInput = String(parsed.data.orderId ?? "").trim();
  const paymentRef = String(parsed.data.paymentRef ?? "")
    .trim()
    .toUpperCase();
  if (!UUID_RE.test(orderIdInput) && !PAYMENT_REF_RE.test(paymentRef)) {
    return NextResponse.json(
      { ok: false, error: "Хүчинтэй paymentRef эсвэл orderId шаардлагатай." },
      { status: 400 }
    );
  }

  const receiverType: "CITIZEN" | "COMPANY" =
    parsed.data.receiverType === "COMPANY" ? "COMPANY" : "CITIZEN";
  const receiverCheck = validateEbarimtReceiver(
    receiverType,
    parsed.data.receiver
  );
  if (!receiverCheck.ok) {
    return NextResponse.json(
      { ok: false, error: receiverCheck.error ?? "Хүлээн авагчийн мэдээлэл буруу байна." },
      { status: 400 }
    );
  }
  const normalizedReceiver = receiverCheck.normalizedReceiver;

  const supabase = createSupabaseAdminClient();
  if (!supabase) {
    return NextResponse.json(
      { ok: false, error: "Өгөгдлийн сангийн холболт алга." },
      { status: 503 }
    );
  }

  if (!isAdmin && callerUserId) {
    const { data: prof } = await supabase
      .from("profiles")
      .select("is_banned, deleted_at")
      .eq("id", callerUserId)
      .maybeSingle();
    if (!prof || prof.is_banned || prof.deleted_at) {
      return NextResponse.json(
        { ok: false, error: "Таны бүртгэл түр хязгаарлагдсан байна." },
        { status: 403 }
      );
    }
  }

  const baseSelect = supabase
    .from("advertiser_orders")
    .select(
      "id, creator_id, contact, org_name, payment_ref, campaign_payload, status, refund_status, ebarimt_status, qpay_payment_id, qpay_ebarimt_id, ebarimt_ddtd, qpay_ebarimt_data, ebarimt_lock_at, ebarimt_issued_at"
    );

  const { data: order } = UUID_RE.test(orderIdInput)
    ? await baseSelect.eq("id", orderIdInput).maybeSingle()
    : await baseSelect.eq("payment_ref", paymentRef).maybeSingle();

  if (!order) {
    return NextResponse.json(
      { ok: false, error: "Захиалга олдсонгүй." },
      { status: 404 }
    );
  }
  if (!isAdmin && String(order.creator_id ?? "") !== callerUserId) {
    return NextResponse.json(
      { ok: false, error: "Энэ захиалгын e-Баримт үүсгэх эрхгүй байна." },
      { status: 403 }
    );
  }
  if (
    order.status === "refunded" ||
    order.refund_status === "requested" ||
    order.refund_status === "processing" ||
    order.refund_status === "completed"
  ) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Буцаалт хүссэн эсвэл буцаагдсан захиалгад e-Баримт үүсгэх боломжгүй.",
      },
      { status: 409 }
    );
  }
  if (
    (order.status !== "live" &&
      order.status !== "completed" &&
      order.status !== "paid_pending_review") ||
    !order.qpay_payment_id
  ) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Энэ төлбөр хараахан баталгаажаагүй эсвэл QPay гүйлгээний дугаар бүртгэгдээгүй тул e-Баримт үүсгэх боломжгүй.",
      },
      { status: 409 }
    );
  }

  // P0-5: Block automatic re-issue on cancelled e-Barimt (preserve audit trail)
  if (order.ebarimt_status === "cancelled") {
    return NextResponse.json(
      {
        ok: false,
        code: "EBARIMT_ALREADY_CANCELLED",
        error:
          "Энэ захиалгын e-Баримт өмнө нь цуцлагдсан тул дахин автоматаар үүсгэх боломжгүй.",
      },
      { status: 409 }
    );
  }

  // Already issued -> return persisted receipt alongside 409 so client can render it immediately
  if (
    order.ebarimt_status === "issued" ||
    (order.qpay_ebarimt_id && order.qpay_ebarimt_id !== "ISSUING")
  ) {
    const persistedReceipt = mapEbarimtDataFromRow(
      order.qpay_ebarimt_data,
      order.qpay_ebarimt_id,
      order.ebarimt_ddtd
    );
    return NextResponse.json(
      {
        ok: false,
        code: "EBARIMT_ALREADY_ISSUED",
        existingEbarimtId: String(order.qpay_ebarimt_id ?? ""),
        ddtd: order.ebarimt_ddtd
          ? String(order.ebarimt_ddtd)
          : persistedReceipt?.ddtd,
        ebarimt: persistedReceipt,
        issuedAt: order.ebarimt_issued_at
          ? String(order.ebarimt_issued_at)
          : undefined,
        error: `Энэ захиалгад e-Баримт аль хэдийн олгогдсон байна (#${order.ebarimt_ddtd ?? order.qpay_ebarimt_id}).`,
      },
      { status: 409 }
    );
  }

  // A timeout does not prove the provider did not issue a receipt.
  if (order.qpay_ebarimt_id === "ISSUING") {
    const lockTimeMs = Date.parse(String(order.ebarimt_lock_at ?? ""));
    const needsReview = !Number.isFinite(lockTimeMs) ||
      lockTimeMs <= Date.now() - EBARIMT_LOCK_TTL_MS;
    return NextResponse.json(
      {
        ok: false,
        code: "EBARIMT_ISSUING_LOCKED",
        error: needsReview
          ? "e-Баримтын төлөв тодорхойгүй байна. Операторт хандаж шалгуулна уу."
          : "e-Баримт одоо үүсгэгдэж байна. Түр хүлээнэ үү.",
      },
      { status: 409 }
    );
  }

  const nowIso = new Date().toISOString();
  const { data: claimedLock } = await supabase
    .from("advertiser_orders")
    .update({ qpay_ebarimt_id: "ISSUING", ebarimt_lock_at: nowIso })
    .eq("id", order.id)
    .is("qpay_ebarimt_id", null)
    .is("ebarimt_lock_at", null)
    .eq("ebarimt_status", "none")
    .in("status", ["live", "completed", "paid_pending_review"])
    .or("refund_status.is.null,refund_status.eq.none")
    .select("id")
    .maybeSingle();

  if (!claimedLock) {
    return NextResponse.json(
      {
        ok: false,
        error: "e-Баримт аль хэдийн үүсгэгдэж байна эсвэл олгогдсон байна.",
      },
      { status: 409 }
    );
  }

  try {
    const ebarimt = await createQPayEbarimt({
      paymentId: String(order.qpay_payment_id),
      receiverType,
      receiver: normalizedReceiver,
    });

    const issuedAtIso = new Date().toISOString();
    const persistedPayload = {
      id: ebarimt.id,
      ddtd: ebarimt.ddtd,
      barimtStatus: ebarimt.barimtStatus,
      barimtStatusDate: ebarimt.barimtStatusDate,
      status: ebarimt.status,
      receiverType: ebarimt.receiverType,
      receiver: ebarimt.receiver,
      districtCode: ebarimt.districtCode,
      merchantTin: ebarimt.merchantTin,
      merchantRegisterNo: ebarimt.merchantRegisterNo,
      taxType: ebarimt.taxType,
      lottery: ebarimt.lottery,
      qrData: ebarimt.qrData,
      amount: ebarimt.amount,
      vatAmount: ebarimt.vatAmount,
      cityTaxAmount: ebarimt.cityTaxAmount,
      raw: ebarimt.raw,
    };

    // P0-4 & P0-6: Re-verify non-refunded active status + ISSUING lock atomically on save and check { error, data }
    const { data: savedRow, error: saveErr } = await supabase
      .from("advertiser_orders")
      .update({
        qpay_ebarimt_id: String(ebarimt.id),
        ebarimt_ddtd: ebarimt.ddtd ?? null,
        qpay_ebarimt_data: persistedPayload,
        ebarimt_status: "issued",
        ebarimt_issued_at: issuedAtIso,
        ebarimt_lock_at: null,
      })
      .eq("id", order.id)
      .eq("qpay_ebarimt_id", "ISSUING")
      .in("status", ["live", "completed", "paid_pending_review"])
      .or("refund_status.is.null,refund_status.eq.none")
      .select("id")
      .maybeSingle();

    if (saveErr) {
      console.error(
        "[qpay/ebarimt] CRITICAL: QPay eBarimt issued but DB update failed",
        {
          orderId: order.id,
          ebarimtId: ebarimt.id,
          ddtd: ebarimt.ddtd,
          code: saveErr.code,
          message: saveErr.message,
        }
      );
      return NextResponse.json(
        {
          ok: false,
          code: "DB_SYNC_FAILED",
          ebarimtId: ebarimt.id,
          ddtd: ebarimt.ddtd,
          error: `e-Баримт QPay дээр үүссэн (#${ebarimt.ddtd ?? ebarimt.id}) боловч системд хадгалахад алдаа гарлаа. Операторт мэдэгдэнэ үү.`,
        },
        { status: 500 }
      );
    }

    if (!savedRow) {
      console.warn(
        "[qpay/ebarimt] Race detected: order transitioned to refunded while eBarimt was issuing",
        {
          orderId: order.id,
          ebarimtId: ebarimt.id,
          ddtd: ebarimt.ddtd,
        }
      );
      return NextResponse.json(
        {
          ok: false,
          code: "REFUND_RACE_CONFLICT",
          ebarimtId: ebarimt.id,
          ddtd: ebarimt.ddtd,
          error:
            "Захиалгын төлөв буцаалт руу шилжсэн тул e-Баримтыг баталгаажуулж чадсангүй. Админд хандаж шалгуулна уу.",
        },
        { status: 409 }
      );
    }

    // P2 #20: Non-blocking transactional email receipt notification
    const contactStr = String(order.contact ?? "").trim();
    const payloadObj = (order.campaign_payload ?? {}) as { title?: string };
    const orderTitle = String(payloadObj?.title ?? order.org_name ?? "Захиалга");
    const refLabel = String(order.payment_ref ?? order.id);

    if (contactStr.includes("@")) {
      after(async () => {
        try {
          await notifyEbarimtIssued({
            contact: contactStr,
            title: orderTitle,
            refCode: refLabel,
            ddtd: ebarimt.ddtd,
            ebarimtId: ebarimt.id,
            lottery: ebarimt.lottery,
            amountMnt: ebarimt.amount,
            vatAmountMnt: ebarimt.vatAmount,
            receiverType: ebarimt.receiverType,
            receiver: ebarimt.receiver,
          });
        } catch {
          // Non-blocking
        }
      });
    }

    const clientReceipt = {
      id: ebarimt.id,
      ddtd: ebarimt.ddtd,
      barimtStatus: ebarimt.barimtStatus,
      barimtStatusDate: ebarimt.barimtStatusDate,
      status: ebarimt.status,
      receiverType: ebarimt.receiverType,
      receiver: ebarimt.receiver,
      districtCode: ebarimt.districtCode,
      merchantTin: ebarimt.merchantTin,
      merchantRegisterNo: ebarimt.merchantRegisterNo,
      taxType: ebarimt.taxType,
      lottery: ebarimt.lottery,
      qrData: ebarimt.qrData,
      amount: ebarimt.amount,
      vatAmount: ebarimt.vatAmount,
      cityTaxAmount: ebarimt.cityTaxAmount,
    };

    return NextResponse.json({
      ok: true,
      issuedAt: issuedAtIso,
      ebarimt: clientReceipt,
    });
  } catch (err) {
    const mapped = mapQPayEbarimtError(err);
    console.error("[qpay/ebarimt] QPay eBarimt issuance failed", {
      orderId: order.id,
      paymentRef: order.payment_ref,
      code: mapped.code,
      detail: err instanceof Error ? err.message.slice(0, 240) : "unknown",
    });

    // Keep ISSUING on failures that do not prove the provider outcome.
    if (mapped.alreadyCreated) {
      // EBARIMT_ALREADY_CREATED: keep order blocked as 'issued' until admin verifies/cancels on ebarimt.mn
      const { error: alreadyUnlockErr } = await supabase
        .from("advertiser_orders")
        .update({
          ebarimt_status: "issued",
          qpay_ebarimt_id: "ALREADY_CREATED_QPAY",
          ebarimt_lock_at: null,
          ebarimt_note:
            "QPay: EBARIMT_ALREADY_CREATED — оператор баталгаажуулах шаардлагатай",
        })
        .eq("id", order.id)
        .eq("qpay_ebarimt_id", "ISSUING");
      if (alreadyUnlockErr) {
        console.error(
          "[qpay/ebarimt] Failed to clear ISSUING lock after EBARIMT_ALREADY_CREATED",
          {
            orderId: order.id,
            code: alreadyUnlockErr.code,
          }
        );
      }
    }

    return NextResponse.json(
      { ok: false, code: mapped.code, error: mapped.message },
      { status: mapped.status }
    );
  }
}
