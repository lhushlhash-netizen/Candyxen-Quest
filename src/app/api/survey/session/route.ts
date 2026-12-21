import { NextResponse } from "next/server";
import { guardBrowserApiAsync, readJsonWithLimit } from "@/lib/security";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { createSupabaseServerAuthClient } from "@/lib/supabase/serverAuth";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: Request) {
  const blocked = await guardBrowserApiAsync(req, {
    scope: "survey-session",
    limit: 30,
    windowMs: 60_000,
    maxBytes: 2_048,
  });
  if (blocked) return blocked;

  const supabaseAuth = await createSupabaseServerAuthClient();
  const supabaseAdmin = createSupabaseAdminClient();
  if (!supabaseAuth || !supabaseAdmin) {
    return NextResponse.json(
      { ok: false, error: "Серверийн тохиргоо дутуу байна." },
      { status: 503 }
    );
  }

  const { data: authData } = await supabaseAuth.auth.getUser();
  const user = authData?.user;
  if (!user) {
    return NextResponse.json(
      { ok: false, error: "Судалгаа эхлүүлэхийн тулд нэвтэрч орно уу." },
      { status: 401 }
    );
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
      { ok: false, error: "Хүчинтэй судалгаа олдсонгүй." },
      { status: 400 }
    );
  }

  const [{ data: profile }, { data: task }, { data: existingSub }] =
    await Promise.all([
      supabaseAdmin
        .from("profiles")
        .select(
          "is_banned, deleted_at, trust_score, age_group, occupation, phone, location, onboarding_completed"
        )
        .eq("id", user.id)
        .maybeSingle(),
      supabaseAdmin
        .from("tasks")
        .select(
          "id, title, creator_id, is_active, closes_at, quota_used, quota_total, target_age_group, target_occupation, questions"
        )
        .eq("id", taskId)
        .maybeSingle(),
      supabaseAdmin
        .from("task_submissions")
        .select("id")
        .eq("user_id", user.id)
        .eq("task_id", taskId)
        .limit(1)
        .maybeSingle(),
    ]);

  if (!profile || profile.is_banned || profile.deleted_at) {
    return NextResponse.json(
      { ok: false, error: "Таны бүртгэл түр хязгаарлагдсан байна." },
      { status: 403 }
    );
  }
  const isOnboarded = Boolean(
    profile.onboarding_completed === true ||
      (profile.phone && profile.age_group && profile.occupation && profile.location)
  );
  if (!isOnboarded) {
    return NextResponse.json(
      {
        ok: false,
        code: "ONBOARDING_REQUIRED",
        error: "Эхлээд бүртгэлийн мэдээллээ бүрэн бөглөнө үү.",
      },
      { status: 403 }
    );
  }
  if (Number(profile.trust_score ?? 100) < 60) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Чанарын хяналтын систем түр хязгаарлалт хийсэн тул судалгаа бөглөх эрх түр хаалттай байна.",
      },
      { status: 403 }
    );
  }

  const isExpired =
    task?.closes_at &&
    new Date(String(task.closes_at)).getTime() <= Date.now();
  const isFull =
    task && Number(task.quota_used ?? 0) >= Number(task.quota_total ?? 0);

  if (!task || !task.is_active || isExpired || !Array.isArray(task.questions)) {
    return NextResponse.json(
      { ok: false, error: "Энэ судалгаа хаагдсан эсвэл олдсонгүй." },
      { status: 404 }
    );
  }
  if (isFull) {
    return NextResponse.json(
      { ok: false, error: "Энэ судалгааны оролцогчдын хязгаар дүүрсэн байна." },
      { status: 409 }
    );
  }
  if (task.creator_id && String(task.creator_id) === user.id) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Өөрийн захиалсан судалгаа эсвэл даалгаврыг өөрөө бөглөх боломжгүй.",
      },
      { status: 403 }
    );
  }
  if (existingSub) {
    return NextResponse.json(
      { ok: false, error: "Та энэ судалгааг аль хэдийн өгсөн байна." },
      { status: 409 }
    );
  }

  const reqAge = String(task.target_age_group ?? "all").trim();
  if (reqAge && reqAge !== "all") {
    const allowedAges = reqAge.split(",").map((s) => s.trim()).filter(Boolean);
    if (
      allowedAges.length > 0 &&
      !allowedAges.includes(String(profile.age_group ?? ""))
    ) {
      return NextResponse.json(
        {
          ok: false,
          error: "Энэ судалгаа таны насны ангилалд зориулагдаагүй байна.",
        },
        { status: 403 }
      );
    }
  }
  const reqOcc = String(task.target_occupation ?? "all").trim();
  if (reqOcc && reqOcc !== "all") {
    const allowedOccs = reqOcc.split(",").map((s) => s.trim()).filter(Boolean);
    if (
      allowedOccs.length > 0 &&
      !allowedOccs.includes(String(profile.occupation ?? ""))
    ) {
      return NextResponse.json(
        {
          ok: false,
          error: "Энэ судалгаа зөвхөн зорилтот бүлгийн гишүүдэд нээлттэй.",
        },
        { status: 403 }
      );
    }
  }

  // Record authoritative server start timestamp (ignore conflict so user can't reset timer)
  const { data: existingSession } = await supabaseAdmin
    .from("survey_sessions")
    .select("started_at, completed_at")
    .eq("user_id", user.id)
    .eq("task_id", taskId)
    .maybeSingle();

  const startedAt = existingSession?.started_at
    ? String(existingSession.started_at)
    : new Date().toISOString();

  if (!existingSession) {
    await supabaseAdmin.from("survey_sessions").upsert(
      { user_id: user.id, task_id: taskId, started_at: startedAt },
      { onConflict: "user_id,task_id", ignoreDuplicates: true }
    );
  } else if (existingSession.completed_at) {
    return NextResponse.json(
      { ok: false, error: "Та энэ судалгааг аль хэдийн өгсөн байна." },
      { status: 409 }
    );
  }

  // Strip ALL answer keys and trap answers before returning to browser
  const sanitizedQuestions = (task.questions as Array<Record<string, unknown>>).map(
    (q) => {
      const rest = { ...q };
      delete rest.trapExpectedValue;
      delete rest.correctAnswer;
      delete rest.correctAnswers;
      return rest;
    }
  );

  return NextResponse.json({
    ok: true,
    startedAt,
    questions: sanitizedQuestions,
  });
}
