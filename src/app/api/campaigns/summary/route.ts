import { NextResponse } from "next/server";
import { verifyAdminRequestAsync } from "@/lib/adminAuth";
import { generateSurveyExecutiveSummary } from "@/lib/geminiSurveyAudit";
import {
  MIN_K_ANONYMITY,
  buildAnonymizedSurveyReport,
} from "@/lib/privacyGuard";
import { guardBrowserApiAsync, readJsonWithLimit } from "@/lib/security";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { createSupabaseServerAuthClient } from "@/lib/supabase/serverAuth";
import type { SurveyQuestion, TaskItem, TaskSubmission } from "@/lib/types";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: Request) {
  const blocked = await guardBrowserApiAsync(req, {
    scope: "campaigns-summary",
    limit: 6,
    windowMs: 60_000,
    maxBytes: 2_048,
  });
  if (blocked) return blocked;

  const isAdmin = await verifyAdminRequestAsync(req);
  const supabaseAuth = await createSupabaseServerAuthClient();
  const supabaseAdmin = createSupabaseAdminClient();
  if (!supabaseAuth || !supabaseAdmin) {
    return NextResponse.json(
      { ok: false, error: "Үйлчилгээ түр ажиллахгүй байна." },
      { status: 503 }
    );
  }

  const { data: userData } = await supabaseAuth.auth.getUser();
  const userId = userData?.user?.id ?? null;
  if (!isAdmin && !userId) {
    return NextResponse.json(
      { ok: false, error: "Эхлээд нэвтэрч орно уу." },
      { status: 401 }
    );
  }
  if (!isAdmin && userId) {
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
      { ok: false, error: "Хүчинтэй судалгааны дугаар шаардлагатай." },
      { status: 400 }
    );
  }

  const { data: taskRow } = await supabaseAdmin
    .from("tasks")
    .select("id, creator_id, title, category, questions, created_at")
    .eq("id", taskId)
    .maybeSingle();

  if (!taskRow) {
    return NextResponse.json(
      { ok: false, error: "Судалгаа олдсонгүй." },
      { status: 404 }
    );
  }
  if (!isAdmin && String(taskRow.creator_id ?? "") !== userId) {
    return NextResponse.json(
      { ok: false, error: "Энэ судалгааны дүгнэлт үүсгэх эрхгүй байна." },
      { status: 403 }
    );
  }

  const rawQuestions: SurveyQuestion[] = Array.isArray(taskRow.questions)
    ? (taskRow.questions as SurveyQuestion[])
    : [];
  const trapIds = new Set<string>();
  const cleanQuestions: SurveyQuestion[] = [];
  for (const q of rawQuestions) {
    if (Boolean(q.trapExpectedValue) || String(q.id ?? "").startsWith("trap_")) {
      trapIds.add(String(q.id));
      continue;
    }
    cleanQuestions.push(q);
  }

  const { data: subs } = await supabaseAdmin
    .from("task_submissions")
    .select("id, answers, created_at")
    .eq("task_id", taskId)
    .eq("status", "approved")
    .order("created_at", { ascending: true })
    .limit(500);

  const approvedSubs = subs ?? [];
  if (approvedSubs.length < MIN_K_ANONYMITY) {
    return NextResponse.json(
      {
        ok: false,
        error: `Нууцлалын шаардлагаар дор хаяж ${MIN_K_ANONYMITY} баталгаажсан хариултын дараа нэгдсэн дүгнэлт үүсгэнэ.`,
      },
      { status: 409 }
    );
  }

  const syntheticTask: TaskItem = {
    id: String(taskRow.id),
    title: String(taskRow.title ?? ""),
    description: "",
    category: "survey",
    rewardPoints: 0,
    estimatedMinutes: 2,
    quotaTotal: 0,
    quotaUsed: approvedSubs.length,
    instructions: "",
    requireScreenshot: false,
    questions: cleanQuestions,
    createdAt: String(taskRow.created_at ?? ""),
  };

  const syntheticSubs: TaskSubmission[] = approvedSubs.map((s, idx) => {
    const rawAns =
      s.answers && typeof s.answers === "object"
        ? (s.answers as Record<string, string>)
        : {};
    const filteredAns: Record<string, string> = {};
    for (const [k, v] of Object.entries(rawAns)) {
      if (!trapIds.has(k)) filteredAns[k] = String(v ?? "");
    }
    return {
      id: `r_${idx + 1}`,
      taskId,
      taskTitle: syntheticTask.title,
      userId: "anonymized",
      userName: "Нууцалсан",
      rewardPoints: 0,
      proofText: "",
      answers: filteredAns,
      status: "approved",
      createdAt: String(s.created_at ?? ""),
    };
  });

  const report = buildAnonymizedSurveyReport(syntheticTask, syntheticSubs);
  const summary = await generateSurveyExecutiveSummary({
    title: syntheticTask.title,
    totalApproved: report.totalApproved,
    questions: report.questions.map((q) => ({
      prompt: q.prompt,
      type: q.type,
      optionCounts: q.optionCounts,
      redactedTextAnswers: q.redactedTextAnswers,
    })),
  });

  return NextResponse.json({
    ok: true,
    summary,
  });
}
