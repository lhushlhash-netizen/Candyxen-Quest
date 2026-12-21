import { NextResponse } from "next/server";
import { verifyAdminRequestAsync } from "@/lib/adminAuth";
import { SITE_URL } from "@/lib/config";
import { sanitizeQPayInvoiceDescription } from "@/lib/ebarimt";
import {
  cancelQPayInvoice,
  checkQPayPayment,
  createQPayInvoice,
  getCachedQPayInvoice,
  isQPayConfigured,
} from "@/lib/qpay";
import { guardBrowserApiAsync, readJsonWithLimit } from "@/lib/security";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { createSupabaseServerAuthClient } from "@/lib/supabase/serverAuth";

const PAYMENT_REF_RE = /^DAAL-[A-Z0-9]{4,16}$/;
const INVOICE_CACHE_REUSE_TTL_MS = 12 * 60 * 1000;

export async function POST(req: Request) {
  const blocked = await guardBrowserApiAsync(req, {
    scope: "qpay-invoice",
    limit: 15,
    windowMs: 60_000,
    maxBytes: 4_096,
  });
  if (blocked) return blocked;

  if (!isQPayConfigured()) {
    return NextResponse.json(
      { ok: false, error: "QPay тохиргоо сервер дээр хийгдээгүй байна." },
      { status: 503 }
    );
  }

  // P1-10: Fail closed when Supabase admin client is unavailable
  const supabase = createSupabaseAdminClient();
  if (!supabase) {
    return NextResponse.json(
      { ok: false, error: "Өгөгдлийн сангийн холболт түр ажиллахгүй байна." },
      { status: 503 }
    );
  }

  // Require authenticated user OR verified admin session before creating any QPay invoice
  const isAdmin = await verifyAdminRequestAsync(req);
  const supabaseAuth = await createSupabaseServerAuthClient();
  let callerUserId: string | null = null;
  if (supabaseAuth) {
    const { data: userData } = await supabaseAuth.auth.getUser();
    callerUserId = userData?.user?.id ?? null;
  }

  if (!isAdmin && !callerUserId) {
    return NextResponse.json(
      { ok: false, error: "Нэхэмжлэх үүсгэхийн тулд эхлээд нэвтэрч орно уу." },
      { status: 401 }
    );
  }

  const parsed = await readJsonWithLimit<{
    paymentRef?: string;
    forceRefresh?: boolean;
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
  const forceRefresh = Boolean(parsed.data.forceRefresh);
  if (!PAYMENT_REF_RE.test(paymentRef)) {
    return NextResponse.json(
      { ok: false, error: "Нэхэмжлэлийн код буруу байна." },
      { status: 400 }
    );
  }

  if (!isAdmin && callerUserId) {
    const { data: callerProf } = await supabase
      .from("profiles")
      .select("is_banned, deleted_at")
      .eq("id", callerUserId)
      .maybeSingle();
    if (!callerProf || callerProf.is_banned || callerProf.deleted_at) {
      return NextResponse.json(
        { ok: false, error: "Таны бүртгэл түр хязгаарлагдсан байна." },
        { status: 403 }
      );
    }
  }

  const { data: order } = await supabase
    .from("advertiser_orders")
    .select(
      "id, creator_id, org_name, campaign_payload, status, estimated_price_mnt, qpay_invoice_id, qpay_invoice_ids"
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
      { ok: false, error: "Энэ захиалгын нэхэмжлэх үүсгэх эрхгүй байна." },
      { status: 403 }
    );
  }

  if (
    order.status === "live" ||
    order.status === "completed" ||
    order.status === "paid_pending_review"
  ) {
    return NextResponse.json(
      { ok: false, error: "Энэ захиалгын төлбөр аль хэдийн баталгаажсан." },
      { status: 409 }
    );
  }
  if (order.status !== "awaiting_payment") {
    return NextResponse.json(
      { ok: false, error: "Захиалга төлбөр хүлээх төлөвт биш байна." },
      { status: 409 }
    );
  }

  const authoritativeAmount = Math.round(Number(order.estimated_price_mnt ?? 0));
  const authoritativeOrderId = String(order.id);
  const existingInvoiceIds: string[] = Array.isArray(order.qpay_invoice_ids)
    ? order.qpay_invoice_ids.map((id) => String(id)).filter(Boolean)
    : [];
  const currentDbInvoiceId = order.qpay_invoice_id
    ? String(order.qpay_invoice_id).trim()
    : "";
  if (currentDbInvoiceId && !existingInvoiceIds.includes(currentDbInvoiceId)) {
    existingInvoiceIds.push(currentDbInvoiceId);
  }

  if (
    !Number.isFinite(authoritativeAmount) ||
    authoritativeAmount < 100 ||
    authoritativeAmount > 50_000_000
  ) {
    return NextResponse.json(
      { ok: false, error: "Төлбөрийн дүн буруу байна (100 – 50,000,000 ₮)." },
      { status: 400 }
    );
  }

  // P1-5: Reuse unexpired cached invoice matching DB's active qpay_invoice_id unless forceRefresh requested
  if (!forceRefresh && currentDbInvoiceId) {
    const cached = getCachedQPayInvoice(paymentRef);
    const cachedAgeMs = cached?.createdAt
      ? Date.now() - new Date(cached.createdAt).getTime()
      : Infinity;
    if (
      cached &&
      !cached.paid &&
      cached.invoiceId === currentDbInvoiceId &&
      cached.amountMnt === authoritativeAmount &&
      cached.qrImage &&
      Number.isFinite(cachedAgeMs) &&
      cachedAgeMs < INVOICE_CACHE_REUSE_TTL_MS
    ) {
      return NextResponse.json({
        ok: true,
        reused: true,
        invoice: {
          invoiceId: cached.invoiceId,
          senderInvoiceNo: paymentRef,
          amountMnt: cached.amountMnt,
          qrImage: cached.qrImage,
          qrText: cached.qrText,
          shortUrl: cached.shortUrl,
          urls: cached.urls,
        },
      });
    }
  }

  // P1-4: Always derive invoice_description from authoritative DB order title/org_name (never raw client text)
  const cPayload = (order.campaign_payload ?? {}) as { title?: unknown };
  const rawTitle =
    typeof cPayload.title === "string" && cPayload.title.trim()
      ? cPayload.title.trim()
      : String(order.org_name ?? "").trim();
  const authoritativeDescription = sanitizeQPayInvoiceDescription(
    rawTitle ? `CANDYXEN ${rawTitle}` : `CANDYXEN Quest ${paymentRef}`,
    `CANDYXEN Quest ${paymentRef}`
  );

  // Always use authoritative server SITE_URL — never trust client Origin header
  const callbackBaseUrl = SITE_URL.replace(/\/+$/, "");

  try {
    // P1-5: Before cancelling a prior DB invoice (e.g. cold serverless instance without cache),
    // verify it wasn't already paid so we never cancel/re-invoice a completed payment.
    if (currentDbInvoiceId) {
      const preCheck = await checkQPayPayment({
        invoiceId: currentDbInvoiceId,
        senderInvoiceNo: paymentRef,
        expectedAmountMnt: authoritativeAmount,
      }).catch(() => null);
      if (preCheck?.paid) {
        return NextResponse.json(
          {
            ok: false,
            code: "ALREADY_PAID",
            error:
              "Энэ захиалгын төлбөр QPay дээр аль хэдийн хийгдсэн байна. Хуудсыг шинэчилж төлөвийг шалгана уу.",
          },
          { status: 409 }
        );
      }
      await cancelQPayInvoice(currentDbInvoiceId).catch(() => false);
    }

    const attemptNumber = existingInvoiceIds.length + 1;
    const uniqueSuffix = Date.now().toString(36).slice(-4).toUpperCase();
    const qpaySenderInvoiceNo =
      existingInvoiceIds.length === 0
        ? paymentRef
        : `${paymentRef}-R${attemptNumber}-${uniqueSuffix}`;

    const invoice = await createQPayInvoice({
      senderInvoiceNo: qpaySenderInvoiceNo,
      callbackRef: paymentRef,
      amountMnt: authoritativeAmount,
      description: authoritativeDescription,
      orderId: authoritativeOrderId,
      callbackBaseUrl,
      forceNew: true,
    });

    // Keep up to 50 historical invoice IDs so earlier scanned QR payments are never orphaned
    const nextInvoiceIds = Array.from(
      new Set([...existingInvoiceIds, invoice.invoiceId])
    ).slice(-50);

    const { error: updErr } = await supabase
      .from("advertiser_orders")
      .update({
        qpay_invoice_id: invoice.invoiceId,
        qpay_invoice_ids: nextInvoiceIds,
      })
      .eq("id", authoritativeOrderId);

    if (updErr) {
      console.error("[qpay/invoice] Failed to persist invoice ID", {
        orderId: authoritativeOrderId,
        invoiceId: invoice.invoiceId,
        code: updErr.code,
      });
      await cancelQPayInvoice(invoice.invoiceId).catch(() => false);
      return NextResponse.json(
        {
          ok: false,
          error:
            "Нэхэмжлэхийг өгөгдлийн санд бүртгэж чадсангүй. Дахин оролдоно уу.",
        },
        { status: 500 }
      );
    }

    return NextResponse.json({
      ok: true,
      invoice: {
        invoiceId: invoice.invoiceId,
        senderInvoiceNo: paymentRef,
        amountMnt: invoice.amountMnt,
        qrImage: invoice.qrImage,
        qrText: invoice.qrText,
        shortUrl: invoice.shortUrl,
        urls: invoice.urls,
      },
    });
  } catch (err) {
    console.error("[qpay/invoice] Invoice creation failed", {
      paymentRef,
      error: err instanceof Error ? err.message : "unknown",
    });
    return NextResponse.json(
      {
        ok: false,
        error: "Нэхэмжлэх үүсгэж чадсангүй. Түр хүлээгээд дахин оролдоно уу.",
      },
      { status: 502 }
    );
  }
}
