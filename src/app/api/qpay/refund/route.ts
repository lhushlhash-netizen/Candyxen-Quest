import { NextResponse } from "next/server";
import { verifyAdminRequestAsync } from "@/lib/adminAuth";
import {
  getQPayPaymentById,
  isQPayConfigured,
  refundQPayPayment,
} from "@/lib/qpay";
import { guardBrowserApiAsync, readJsonWithLimit } from "@/lib/security";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

const PAYMENT_ID_RE = /^[A-Za-z0-9_-]{3,80}$/;
const RECEIPT_REFUND_GUARD =
  "and(ebarimt_lock_at.is.null,or(and(or(ebarimt_status.is.null,ebarimt_status.eq.none),qpay_ebarimt_id.is.null),and(ebarimt_status.eq.cancelled,or(qpay_ebarimt_id.is.null,qpay_ebarimt_id.neq.ISSUING))))";
const REFUND_LOCK_TTL_MS = 120_000;

async function finalizeRefundedOrderAssets(
  supabase: NonNullable<ReturnType<typeof createSupabaseAdminClient>>,
  ordRow: {
    id: unknown;
    package_type?: unknown;
    published_task_id?: unknown;
  }
) {
  if (ordRow.published_task_id) {
    const taskId = String(ordRow.published_task_id);
    const nowIso = new Date().toISOString();
    const [{ data: taskRow }, { count: pendingCount, error: pendingErr }] =
      await Promise.all([
        supabase
          .from("tasks")
          .select("quota_total, quota_used")
          .eq("id", taskId)
          .maybeSingle(),
        supabase
          .from("task_submissions")
          .select("id", { count: "exact", head: true })
          .eq("task_id", taskId)
          .eq("status", "pending"),
      ]);
    if (taskRow) {
      const taskUpdatePayload: Record<string, unknown> = {
        is_active: false,
        closes_at: nowIso,
        updated_at: nowIso,
      };
      if (!pendingErr && typeof pendingCount === "number") {
        taskUpdatePayload.quota_total = Math.min(
          Math.max(0, Number(taskRow.quota_total ?? 0)),
          Math.max(0, Number(taskRow.quota_used ?? 0)) +
            Math.max(0, pendingCount)
        );
      } else {
        console.error(
          "[qpay/refund] Failed to count pending submissions in finalizeRefundedOrderAssets; preserving quota_total",
          { taskId, orderId: ordRow.id, code: pendingErr?.code }
        );
      }
      await supabase.from("tasks").update(taskUpdatePayload).eq("id", taskId);
    }
  }

  if (ordRow.package_type === "banner") {
    const { data: bannerRow } = await supabase
      .from("site_settings")
      .select("value")
      .eq("key", "sponsor_banner")
      .maybeSingle();
    const curBanner = (bannerRow?.value ?? null) as Record<
      string,
      unknown
    > | null;
    if (
      curBanner?.enabled &&
      String(curBanner.orderId ?? "") === String(ordRow.id)
    ) {
      await supabase.from("site_settings").upsert({
        key: "sponsor_banner",
        value: { ...curBanner, enabled: false },
      });
    }
  }
}

/**
 * Admin-only QPay V2 Refund endpoint (`DELETE /v2/payment/refund/{id}`).
 * Note: QPay V2 only allows API auto-refunds for full CARD payments;
 * P2P bank transfers must be returned via bank statement matching strictly
 * to the original sender bank account.
 */
export async function POST(req: Request) {
  const blocked = await guardBrowserApiAsync(req, {
    scope: "qpay-refund",
    limit: 10,
    windowMs: 60_000,
    maxBytes: 2_048,
  });
  if (blocked) return blocked;

  if (!(await verifyAdminRequestAsync(req))) {
    return NextResponse.json(
      { ok: false, error: "Зөвхөн Админ эрхтэй хэрэглэгч гүйцэтгэнэ." },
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
      { ok: false, error: "Зөв QPay payment_id оруулна уу." },
      { status: 400 }
    );
  }

  const { data: ordRow, error: fetchErr } = await supabase
    .from("advertiser_orders")
    .select(
      "id, status, refund_status, refund_lock_at, ebarimt_status, qpay_ebarimt_id, ebarimt_lock_at, package_type, estimated_price_mnt, published_task_id"
    )
    .eq("qpay_payment_id", paymentId)
    .maybeSingle();

  if (fetchErr) {
    return NextResponse.json(
      { ok: false, error: "Захиалга шалгахад өгөгдлийн сангийн алдаа гарлаа." },
      { status: 500 }
    );
  }

  if (!ordRow) {
    return NextResponse.json(
      { ok: false, error: "Энэ QPay payment_id-тай захиалга олдсонгүй." },
      { status: 404 }
    );
  }

  if (
    ordRow.status === "refunded" ||
    ordRow.refund_status === "completed"
  ) {
    return NextResponse.json(
      { ok: false, error: "Энэ төлбөр аль хэдийн буцаагдсан байна." },
      { status: 409 }
    );
  }

  const refundLockMs = ordRow.refund_lock_at
    ? new Date(String(ordRow.refund_lock_at)).getTime()
    : NaN;
  const isStaleRefundLock =
    ordRow.refund_status === "processing" &&
    (!ordRow.refund_lock_at ||
      !Number.isFinite(refundLockMs) ||
      refundLockMs <= Date.now() - REFUND_LOCK_TTL_MS);

  if (ordRow.refund_status === "processing" && !isStaleRefundLock) {
    return NextResponse.json(
      {
        ok: false,
        code: "REFUND_IN_PROGRESS",
        error: "Энэ төлбөрийн буцаалт одоо хийгдэж байна.",
      },
      { status: 409 }
    );
  }

  if (
    ordRow.status !== "live" &&
    ordRow.status !== "completed" &&
    ordRow.status !== "paid_pending_review"
  ) {
    return NextResponse.json(
      {
        ok: false,
        error: "Төлбөр баталгаажаагүй захиалгад QPay буцаалт хийх боломжгүй.",
      },
      { status: 409 }
    );
  }

  // Reconcile stale 'processing' lock against QPay before retrying refund
  if (isStaleRefundLock) {
    try {
      const paymentInfo = await getQPayPaymentById(paymentId);
      if (paymentInfo.paymentStatus !== "REFUNDED" && paymentInfo.paymentStatus !== "PAID") {
        return NextResponse.json(
          {
            ok: false,
            code: "REFUND_RECONCILE_UNCONFIRMED",
            error:
              "QPay-ийн төлбөрийн төлөвийг баталгаажуулж чадсангүй. Аюулгүй байдлын үүднээс буцаалтыг дахин илгээсэнгүй.",
          },
          { status: 502 }
        );
      }

      if (paymentInfo.paymentStatus === "REFUNDED") {
        const { data: reconciledRow, error: reconcileErr } = await supabase
          .from("advertiser_orders")
          .update({
            status: "refunded",
            refund_status: "completed",
            refund_lock_at: null,
            refund_mode: "bank",
            refunded_mnt: Number(ordRow.estimated_price_mnt ?? 0),
            refund_note: String(
              parsed.data.note ?? "QPay API Card Refund (reconciled)"
            ).slice(0, 400),
          })
          .eq("id", ordRow.id)
          .eq("refund_status", "processing")
          .select("id")
          .maybeSingle();
        if (reconciledRow) {
          await finalizeRefundedOrderAssets(supabase, ordRow);
          return NextResponse.json({
            ok: true,
            reconciled: true,
            message: "QPay дээр аль хэдийн буцаагдсан болохыг баталгаажуулан хаалаа.",
          });
        }
        return NextResponse.json(
          {
            ok: false,
            code: reconcileErr ? "DB_SYNC_FAILED" : "ALREADY_REFUNDED",
            error: reconcileErr
              ? "QPay дээр буцаагдсан боловч өгөгдлийн санг шинэчилж чадсангүй. Гараар шалгана уу."
              : "Энэ захиалгын төлөв аль хэдийн өөрчлөгдсөн эсвэл буцаагдсан байна.",
          },
          { status: reconcileErr ? 500 : 409 }
        );
      }
    } catch {
      return NextResponse.json(
        {
          ok: false,
          code: "REFUND_RECONCILE_FAILED",
          error:
            "Өмнөх буцаалтын түгжээг QPay-ээс шалгаж чадсангүй. Түр хүлээгээд дахин оролдоно уу.",
        },
        { status: 502 }
      );
    }
  }

  // Permit only a confirmed cancellation or a clean, unissued receipt state.
  const receiptAllowsRefund =
    ordRow.ebarimt_lock_at == null &&
    (ordRow.ebarimt_status === "cancelled"
      ? ordRow.qpay_ebarimt_id !== "ISSUING"
      : (ordRow.ebarimt_status == null || ordRow.ebarimt_status === "none") &&
        ordRow.qpay_ebarimt_id == null);
  if (!receiptAllowsRefund) {
    return NextResponse.json(
      {
        ok: false,
        code: "EBARIMT_MUST_CANCEL_FIRST",
        error:
          "Энэ захиалгад e-Баримт олгогдсон (эсвэл үүсгэгдэж) байна. Буцаалт хийхийн өмнө эхлээд e-Баримтыг цуцална уу.",
      },
      { status: 409 }
    );
  }

  // P1-7: Acquire atomic DB lock (`refund_status = 'processing'`, `refund_lock_at = now()`) using a single PostgREST composite filter
  const prevRefundStatus = isStaleRefundLock ? null : (ordRow.refund_status ?? null);
  const nowIso = new Date().toISOString();
  const staleRefundCutoffIso = new Date(
    Date.now() - REFUND_LOCK_TTL_MS
  ).toISOString();

  const refundStateGuard = isStaleRefundLock
    ? `and(refund_status.eq.processing,or(refund_lock_at.is.null,refund_lock_at.lte.${staleRefundCutoffIso}))`
    : "or(refund_status.is.null,refund_status.eq.none,refund_status.eq.requested)";
  const { data: lockedOrder, error: lockErr } = await supabase
    .from("advertiser_orders")
    .update({ refund_status: "processing", refund_lock_at: nowIso })
    .eq("id", ordRow.id)
    .in("status", ["live", "completed", "paid_pending_review"])
    .or(`and(${refundStateGuard},${RECEIPT_REFUND_GUARD})`)
    .select("id")
    .maybeSingle();

  if (lockErr || !lockedOrder) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Буцаалтын түгжээ авч чадсангүй — өөр үйлдэл эсвэл e-Баримт зэрэг хийгдэж байна.",
      },
      { status: 409 }
    );
  }

  let pausedTaskId: string | null = null;
  let taskWasActive = false;

  const releaseProcessingLock = async () => {
    if (pausedTaskId && taskWasActive) {
      await supabase
        .from("tasks")
        .update({ is_active: true })
        .eq("id", pausedTaskId);
    }
    await supabase
      .from("advertiser_orders")
      .update({ refund_status: prevRefundStatus, refund_lock_at: null })
      .eq("id", ordRow.id)
      .eq("refund_status", "processing");
  };

  // P1-7: Pause linked task while processing & reject 100% full refund if quota_used > 0 or pending submissions exist
  if (ordRow.published_task_id) {
    const taskId = String(ordRow.published_task_id);
    const { data: pausedTask, error: pauseErr } = await supabase
      .from("tasks")
      .update({ is_active: false })
      .eq("id", taskId)
      .eq("is_active", true)
      .select("id")
      .maybeSingle();

    if (pauseErr) {
      await releaseProcessingLock();
      return NextResponse.json(
        { ok: false, code: "CAMPAIGN_PAUSE_FAILED", error: "Кампанит ажлыг түр зогсоож чадсангүй." },
        { status: 500 }
      );
    }
    if (pausedTask) {
      pausedTaskId = taskId;
      taskWasActive = true;
    }

    const { data: freshTask, error: freshTaskErr } = await supabase
      .from("tasks")
      .select("quota_used, is_active")
      .eq("id", taskId)
      .maybeSingle();
    const { count: pendingCount, error: pendingErr } = await supabase
      .from("task_submissions")
      .select("id", { count: "exact", head: true })
      .eq("task_id", taskId)
      .eq("status", "pending");

    if (
      freshTaskErr ||
      pendingErr ||
      freshTask?.is_active !== false ||
      typeof pendingCount !== "number"
    ) {
      await releaseProcessingLock();
      console.error(
        "[qpay/refund] Failed to verify quota_used / pendingCount before full QPay refund",
        {
          orderId: ordRow.id,
          taskId,
          freshTaskErr: freshTaskErr?.code,
          pendingErr: pendingErr?.code,
        }
      );
      return NextResponse.json(
        {
          ok: false,
          error:
            "Даалгаврын гүйцэтгэлийн тоог шалгаж чадсангүй тул аюулгүй байдлын үүднээс буцаалтыг түр зогсоолоо.",
        },
        { status: 500 }
      );
    }

    if (Number(freshTask.quota_used ?? 0) > 0 || pendingCount > 0) {
      await releaseProcessingLock();
      return NextResponse.json(
        {
          ok: false,
          code: "PARTIAL_COMPLETION_USE_BANK_REFUND",
          error:
            "Энэ кампанит ажилд оролцогчид аль хэдийн гүйцэтгэл хийсэн (quota_used / pending > 0) тул 100% бүтэн QPay буцаалт хийх боломжгүй. Хэсэгчилсэн банкны буцаалтын горимыг ашиглана уу.",
        },
        { status: 409 }
      );
    }
  }

  try {
    const res = await refundQPayPayment(paymentId, parsed.data.note);
    if (!res.ok) {
      if (res.definitiveRejection) {
        await releaseProcessingLock();
      } else {
        console.error(
          "[qpay/refund] Ambiguous QPay refund response; preserving processing lock for reconciliation",
          { orderId: ordRow.id, paymentId, status: res.status }
        );
      }
      return NextResponse.json(
        {
          ok: false,
          code: res.definitiveRejection
            ? "QPAY_REFUND_REJECTED"
            : "QPAY_REFUND_OUTCOME_UNKNOWN",
          error: res.message,
          message: res.message,
        },
        {
          status: res.definitiveRejection
            ? res.status
            : 502,
        }
      );
    }

    const { data: finalizedRow, error: finalUpdErr } = await supabase
      .from("advertiser_orders")
      .update({
        status: "refunded",
        refund_status: "completed",
        refund_lock_at: null,
        refund_mode: "bank",
        refunded_mnt: Number(ordRow.estimated_price_mnt ?? 0),
        refund_note: String(parsed.data.note ?? "QPay API Card Refund").slice(
          0,
          400
        ),
      })
      .eq("id", ordRow.id)
      .eq("refund_status", "processing")
      .select("id")
      .maybeSingle();

    if (finalUpdErr || !finalizedRow) {
      console.error(
        "[qpay/refund] CRITICAL: QPay refunded payment but DB update failed",
        {
          orderId: ordRow.id,
          paymentId,
          code: finalUpdErr?.code ?? "NO_ROWS_UPDATED",
        }
      );
      return NextResponse.json(
        {
          ok: false,
          code: "DB_SYNC_FAILED",
          paymentId,
          error:
            "QPay буцаалт амжилттай болсон ч өгөгдлийн сан шинэчлэхэд алдаа гарлаа. Гараар шалгана уу.",
        },
        { status: 500 }
      );
    }

    await finalizeRefundedOrderAssets(supabase, ordRow);

    return NextResponse.json({ ok: true, message: res.message });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "QPAY_REFUND_ERROR";
    console.error(
      "[qpay/refund] QPay refund outcome is ambiguous; preserving processing lock for reconciliation",
      { orderId: ordRow.id, paymentId, error: msg.slice(0, 240) }
    );
    return NextResponse.json(
      {
        ok: false,
        code: "QPAY_REFUND_OUTCOME_UNKNOWN",
        error:
          "QPay буцаалтын төлөвийг баталгаажуулж чадсангүй. Давхар буцаалтаас сэргийлж түгжээг хадгаллаа; дахин оролдохын өмнө QPay дээрх төлөвийг шалгана уу.",
      },
      { status: 502 }
    );
  }
}
