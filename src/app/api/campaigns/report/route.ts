import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { verifyAdminRequestAsync } from "@/lib/adminAuth";
import {
  MIN_K_ANONYMITY,
  buildAnonymizedSurveyReport,
  redactRespondentPii,
} from "@/lib/privacyGuard";
import { guardBrowserApiAsync, readJsonWithLimit } from "@/lib/security";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { createSupabaseServerAuthClient } from "@/lib/supabase/serverAuth";
import type { SurveyQuestion, TaskItem, TaskSubmission } from "@/lib/types";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: Request) {
  const blocked = await guardBrowserApiAsync(req, {
    scope: "campaigns-report",
    limit: 20,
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

  let userId: string | null = null;
  const { data: userData } = await supabaseAuth.auth.getUser();
  userId = userData?.user?.id ?? null;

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

  // Load FULL task row with service_role so trapExpectedValue can be reliably stripped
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
      { ok: false, error: "Энэ судалгааны тайланг харах эрхгүй байна." },
      { status: 403 }
    );
  }

  const rawQuestions: SurveyQuestion[] = Array.isArray(taskRow.questions)
    ? (taskRow.questions as SurveyQuestion[])
    : [];

  // Strip ALL attention-trap questions AND answer keys so advertisers see pure research data
  const trapIds = new Set<string>();
  const cleanQuestions: SurveyQuestion[] = [];
  for (const q of rawQuestions) {
    const isTrap =
      Boolean(q.trapExpectedValue) || String(q.id ?? "").startsWith("trap_");
    if (isTrap) {
      trapIds.add(String(q.id));
      continue;
    }
    const copy = { ...q };
    delete copy.trapExpectedValue;
    delete copy.correctAnswer;
    delete copy.correctAnswers;
    cleanQuestions.push(copy);
  }

  const { data: subs } = await supabaseAdmin
    .from("task_submissions")
    .select("id, answers, created_at")
    .eq("task_id", taskId)
    .eq("status", "approved")
    .order("created_at", { ascending: true })
    .limit(500);

  const approvedSubs = subs ?? [];
  const totalApproved = approvedSubs.length;

  const syntheticTask: TaskItem = {
    id: String(taskRow.id),
    title: String(taskRow.title ?? ""),
    description: "",
    category: "survey",
    rewardPoints: 0,
    estimatedMinutes: 2,
    quotaTotal: 0,
    quotaUsed: totalApproved,
    instructions: "",
    requireScreenshot: false,
    questions: cleanQuestions,
    createdAt: String(taskRow.created_at ?? ""),
  };

  if (totalApproved < MIN_K_ANONYMITY) {
    return NextResponse.json({
      ok: true,
      report: {
        taskId,
        totalApproved,
        minRequired: MIN_K_ANONYMITY,
        lockedByKAnonymity: true,
        questions: [],
      },
      cleanQuestions,
      rows: [],
    });
  }

  const shuffledSubs = [...approvedSubs]
    .map((s) => ({
      sub: s,
      sortKey: crypto
        .createHash("sha256")
        .update(String(s.id ?? ""))
        .digest("hex"),
    }))
    .sort((a, b) => a.sortKey.localeCompare(b.sortKey));

  const cleanRows = shuffledSubs.map(({ sub: s }, idx) => {
    const rawAns =
      s.answers && typeof s.answers === "object"
        ? (s.answers as Record<string, string>)
        : {};
    const filteredAns: Record<string, string> = {};
    for (const [k, v] of Object.entries(rawAns)) {
      if (!trapIds.has(k)) {
        filteredAns[k] = redactRespondentPii(String(v ?? ""));
      }
    }
    return {
      seed: `r_${idx + 1}`,
      date: String(s.created_at ?? "").slice(0, 10),
      answers: filteredAns,
    };
  });

  const syntheticSubs: TaskSubmission[] = cleanRows.map((r) => ({
    id: r.seed,
    taskId,
    taskTitle: syntheticTask.title,
    userId: "anonymized",
    userName: "Нууцалсан",
    rewardPoints: 0,
    proofText: "",
    answers: r.answers,
    status: "approved",
    createdAt: `${r.date || "2026-01-01"}T00:00:00Z`,
  }));

  const report = buildAnonymizedSurveyReport(syntheticTask, syntheticSubs);

  return NextResponse.json({
    ok: true,
    report,
    cleanQuestions,
    rows: cleanRows,
  });
}
