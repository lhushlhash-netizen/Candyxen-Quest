import { NextResponse } from "next/server";
import { verifyAdminRequestAsync } from "@/lib/adminAuth";
import { getCachedQPayInvoice } from "@/lib/qpay";
import { checkRateLimitDistributed, getClientIp } from "@/lib/security";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { createSupabaseServerAuthClient } from "@/lib/supabase/serverAuth";

const PAYMENT_REF_RE = /^DAAL-[A-Z0-9]{4,16}$/;

export async function GET(req: Request) {
  const ip = getClientIp(req);
  const rl = await checkRateLimitDistributed(`qpay-status:${ip}`, 90, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Rate limited" },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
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
      { ok: false, error: "Эхлээд нэвтэрч орно уу." },
      { status: 401, headers: { "Cache-Control": "no-store, private" } }
    );
  }

  const url = new URL(req.url);
  const ref = (url.searchParams.get("ref") ?? "").trim().toUpperCase();
  if (!PAYMENT_REF_RE.test(ref)) {
    return NextResponse.json(
      { ok: false, error: "Invalid payment reference" },
      { status: 400 }
    );
  }

  const supabase = createSupabaseAdminClient();
  if (!supabase) {
    return NextResponse.json(
      { ok: true, paid: false, paidAmount: 0, source: "pending" },
      { headers: { "Cache-Control": "no-store, private" } }
    );
  }

  const { data: order } = await supabase
    .from("advertiser_orders")
    .select(
      "creator_id, status, estimated_price_mnt, qpay_payment_id, qpay_receipt"
    )
    .eq("payment_ref", ref)
    .maybeSingle();

  if (!order) {
    return NextResponse.json(
      { ok: false, error: "Захиалга олдсонгүй." },
      { status: 404, headers: { "Cache-Control": "no-store, private" } }
    );
  }
  if (!isAdmin && String(order.creator_id ?? "") !== callerUserId) {
    return NextResponse.json(
      { ok: false, error: "Хандах эрхгүй байна." },
      { status: 403, headers: { "Cache-Control": "no-store, private" } }
    );
  }

  if (
    order.status === "live" ||
    order.status === "completed" ||
    order.status === "paid_pending_review"
  ) {
    const cached = getCachedQPayInvoice(ref);
    return NextResponse.json(
      {
        ok: true,
        paid: true,
        orderStatus: order.status,
        paidAmount: Number(order.estimated_price_mnt ?? 0),
        paymentId: order.qpay_payment_id ?? cached?.paymentId,
        receipt: order.qpay_receipt ?? cached?.receipt,
        source: "database",
      },
      { headers: { "Cache-Control": "no-store, private" } }
    );
  }

  return NextResponse.json(
    { ok: true, paid: false, paidAmount: 0, source: "pending" },
    { headers: { "Cache-Control": "no-store, private" } }
  );
}
