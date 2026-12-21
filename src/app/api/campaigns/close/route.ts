import { NextResponse } from "next/server";
import { verifyAdminRequestAsync } from "@/lib/adminAuth";
import { guardBrowserApiAsync, readJsonWithLimit } from "@/lib/security";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { createSupabaseServerAuthClient } from "@/lib/supabase/serverAuth";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: Request) {
  const blocked = await guardBrowserApiAsync(req, {
    scope: "campaigns-close",
    limit: 15,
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
      { ok: false, error: "Эхлээд нэвтэрч орно уу." },
      { status: 401 }
    );
  }

  const isAdmin = await verifyAdminRequestAsync(req);
  if (!isAdmin) {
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
  }
  const parsed = await readJsonWithLimit<{ taskId?: string }>(req, 2_048);
  if (!parsed.ok) {
    return NextResponse.json(
      { ok: false, error: parsed.error },
      { status: parsed.status }
    );
  }

  const taskId = String(parsed.data.taskId ?? "").trim();
  if (!UUID_RE.test(taskId)) {
    return NextResponse.json(
      { ok: false, error: "Хүчинтэй даалгаврын дугаар шаардлагатай." },
      { status: 400 }
    );
  }

  const { data: task } = await supabaseAdmin
    .from("tasks")
    .select("id, creator_id, quota_total, quota_used, is_active")
    .eq("id", taskId)
    .maybeSingle();

  if (!task) {
    return NextResponse.json(
      { ok: false, error: "Даалгавар олдсонгүй." },
      { status: 404 }
    );
  }
  if (!isAdmin && String(task.creator_id ?? "") !== userId) {
    return NextResponse.json(
      { ok: false, error: "Энэ даалгаврыг хаах эрхгүй байна." },
      { status: 403 }
    );
  }

  const nowIso = new Date().toISOString();
  const { error: updErr } = await supabaseAdmin
    .from("tasks")
    .update({
      is_active: false,
      closes_at: nowIso,
      updated_at: nowIso,
    })
    .eq("id", taskId);

  if (updErr) {
    return NextResponse.json(
      { ok: false, error: "Даалгавар хаахад алдаа гарлаа." },
      { status: 500 }
    );
  }

  return NextResponse.json({
    ok: true,
    unfilledQuota: Math.max(0, Number(task.quota_total ?? 0) - Number(task.quota_used ?? 0)),
  });
}
