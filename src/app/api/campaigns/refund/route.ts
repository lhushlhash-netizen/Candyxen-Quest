import { NextResponse } from "next/server";
import { verifyAdminRequestAsync } from "@/lib/adminAuth";
import { guardBrowserApiAsync, readJsonWithLimit } from "@/lib/security";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { createSupabaseServerAuthClient } from "@/lib/supabase/serverAuth";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: Request) {
  const blocked = await guardBrowserApiAsync(req, {
    scope: "campaigns-refund",
    limit: 10,
    windowMs: 60_000,
    maxBytes: 4_096,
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
      { ok: false, error: "Эхлээд нэвтэрч орно уу." },
      { status: 401 }
    );
  }

  const isAdmin = await verifyAdminRequestAsync(req);
  const { data: prof } = await supabaseAdmin
    .from("profiles")
    .select("is_banned, deleted_at")
    .eq("id", userId)
    .maybeSingle();
  if (!prof || prof.is_banned || prof.deleted_at) {
    return NextResponse.json(
      { ok: false, error: "Таны бүртгэл түр хязгаарлагдсан байна." },
      { status: 403 }
    );
  }

  const parsed = await readJsonWithLimit<{
    orderId?: string;
    taskId?: string;
    refundMode?: "points" | "bank";
    bankDetails?: string;
    reason?: string;
  }>(req, 4_096);
  if (!parsed.ok) {
    return NextResponse.json(
      { ok: false, error: parsed.error },
      { status: parsed.status }
    );
  }

  const orderId = String(parsed.data.orderId ?? "").trim();
  const taskId = String(parsed.data.taskId ?? "").trim();
  const reason = String(parsed.data.reason ?? "").trim().slice(0, 300);
  const bankDetails = String(parsed.data.bankDetails ?? "").trim().slice(0, 160);
  const refundMode: "points" | "bank" =
    parsed.data.refundMode === "points" ? "points" : "bank";

  if (!UUID_RE.test(orderId) && !UUID_RE.test(taskId)) {
    return NextResponse.json(
      { ok: false, error: "Хүчинтэй захиалга эсвэл даалгаврын ID шаардлагатай." },
      { status: 400 }
    );
  }

  let resolvedOrderId = orderId;
  if (!UUID_RE.test(resolvedOrderId)) {
    const { data: ordByTask } = await supabaseAdmin
      .from("advertiser_orders")
      .select("id, creator_id")
      .eq("published_task_id", taskId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!ordByTask) {
      return NextResponse.json(
        { ok: false, error: "Захиалга олдсонгүй." },
        { status: 404 }
      );
    }
    if (!isAdmin && String(ordByTask.creator_id ?? "") !== userId) {
      return NextResponse.json(
        { ok: false, error: "Энэ захиалгыг цуцлах эрхгүй байна." },
        { status: 403 }
      );
    }
    resolvedOrderId = String(ordByTask.id);
  }

  const { data: rpcRes, error: rpcErr } = await supabaseAdmin.rpc(
    "refund_campaign_order_atomic",
    {
      p_order_id: resolvedOrderId,
      p_actor_id: userId,
      p_is_admin: isAdmin,
      p_refund_mode: refundMode,
      p_reason: reason,
      p_bank_details: bankDetails || null,
    }
  );

  if (rpcErr || !rpcRes || typeof rpcRes !== "object") {
    return NextResponse.json(
      { ok: false, error: "Буцаалтын хүсэлт бүртгэж чадсангүй." },
      { status: 500 }
    );
  }

  const res = rpcRes as {
    ok?: boolean;
    code?: string;
    error?: string;
    mode?: "points" | "bank";
    refunded_points?: number;
    refunded_mnt?: number;
    remaining?: number;
    quota_total?: number;
  };

  if (!res.ok) {
    const status =
      res.code === "NOT_FOUND"
        ? 404
        : res.code === "FORBIDDEN"
          ? 403
          : res.code === "ALREADY_REFUNDED" ||
              res.code === "EBARIMT_ISSUING_LOCKED"
            ? 409
            : 400;
    return NextResponse.json(
      { ok: false, code: res.code, error: res.error ?? "Буцаалт хийх боломжгүй." },
      { status }
    );
  }

  const finalMode = res.mode === "points" ? "points" : "bank";
  const refundedPoints = Number(res.refunded_points ?? 0);
  const refundedMnt = Number(res.refunded_mnt ?? 0);

  return NextResponse.json({
    ok: true,
    mode: finalMode,
    refundedPoints,
    refundedMnt,
    message:
      finalMode === "points"
        ? `Захиалга хаагдаж +${refundedPoints.toLocaleString("en-US")} оноо хэтэвчинд буцаагдлаа.`
        : `Захиалга хаагдаж ${refundedMnt.toLocaleString("en-US")}₮ буцаалтын хүсэлт админд илгээгдлээ.`,
  });
}
