import { NextResponse } from "next/server";
import { verifyAdminRequestAsync } from "@/lib/adminAuth";
import {
  validateAndSanitizeSurveyQuestions,
  type ExtractedCampaignImage,
  type SanitizedSurveyQuestion,
} from "@/lib/campaignValidation";
import { auditCampaignWithGemini } from "@/lib/geminiSurveyAudit";
import { inspectCampaignSafety } from "@/lib/privacyGuard";
import { guardBrowserApiAsync, readJsonWithLimit } from "@/lib/security";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { createSupabaseServerAuthClient } from "@/lib/supabase/serverAuth";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_AGE_TOKENS = new Set(["13-17", "18-24", "25-34", "35+"]);
const VALID_OCC_TOKENS = new Set([
  "student_school",
  "student_uni",
  "employed",
  "other",
]);

function normalizeTargetEnum(raw: unknown, allowed: Set<string>): string {
  const s = String(raw ?? "all").trim();
  if (!s || s === "all") return "all";
  const valid = Array.from(
    new Set(
      s
        .split(",")
        .map((x) => x.trim())
        .filter((x) => allowed.has(x))
    )
  );
  return valid.length > 0 ? valid.join(",") : "all";
}

export async function POST(req: Request) {
  const blocked = await guardBrowserApiAsync(req, {
    scope: "campaigns-update",
    limit: 15,
    windowMs: 60_000,
    maxBytes: 2_000_000,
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
  const parsed = await readJsonWithLimit<{
    taskId?: string;
    title?: string;
    description?: string;
    instructions?: string;
    closesAt?: string | null;
    targetAgeGroup?: string;
    targetOccupation?: string;
    questions?: Array<{
      id: string;
      prompt: string;
      type: "single" | "text";
      options?: string[];
      allowMultipleCorrect?: boolean;
      correctAnswer?: string;
      correctAnswers?: string[];
      imageUrl?: string;
      trapExpectedValue?: string;
    }>;
  }>(req, 2_000_000);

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

  const [{ data: profile }, { data: task }] = await Promise.all([
    supabaseAdmin
      .from("profiles")
      .select("is_banned, deleted_at")
      .eq("id", userId)
      .maybeSingle(),
    supabaseAdmin
      .from("tasks")
      .select(
        "id, creator_id, category, title, description, instructions, is_active, closes_at, quota_used, questions"
      )
      .eq("id", taskId)
      .maybeSingle(),
  ]);

  if (!profile || profile.is_banned || profile.deleted_at) {
    return NextResponse.json(
      { ok: false, error: "Энэ бүртгэл хязгаарлагдсан байна." },
      { status: 403 }
    );
  }
  if (!task) {
    return NextResponse.json(
      { ok: false, error: "Даалгавар олдсонгүй." },
      { status: 404 }
    );
  }
  if (!isAdmin && String(task.creator_id ?? "") !== userId) {
    return NextResponse.json(
      { ok: false, error: "Энэ даалгаврыг засах эрхгүй байна." },
      { status: 403 }
    );
  }

  const nextTitle =
    parsed.data.title !== undefined
      ? String(parsed.data.title).trim().slice(0, 140)
      : String(task.title ?? "");
  const nextDesc =
    parsed.data.description !== undefined
      ? String(parsed.data.description).trim().slice(0, 400)
      : String(task.description ?? "");

  if (nextTitle.length < 3) {
    return NextResponse.json(
      { ok: false, error: "Гарчиг хамгийн багадаа 3 тэмдэгт байх ёстой." },
      { status: 400 }
    );
  }

  const { data: linkedOrder } = await supabaseAdmin
    .from("advertiser_orders")
    .select("questions_count, status, refund_status")
    .eq("published_task_id", taskId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (
    linkedOrder?.status === "refunded" ||
    linkedOrder?.refund_status === "requested" ||
    linkedOrder?.refund_status === "processing" ||
    linkedOrder?.refund_status === "completed"
  ) {
    return NextResponse.json(
      { ok: false, error: "Буцаалт хүссэн эсвэл буцаагдсан захиалгыг засах боломжгүй." },
      { status: 409 }
    );
  }

  const nextInstructions =
    parsed.data.instructions !== undefined
      ? String(parsed.data.instructions).trim().slice(0, 1000)
      : String(task.instructions ?? "");

  const existingQuestions = Array.isArray(task.questions)
    ? (task.questions as Array<Record<string, unknown>>)
    : [];
  const existingNonTrapCount = existingQuestions.filter(
    (q) => !String(q.trapExpectedValue ?? "").trim()
  ).length;
  const maxPaidQuestions = Math.max(
    existingNonTrapCount,
    Number(linkedOrder?.questions_count ?? 0)
  );

  let sanitizedClientQuestions: SanitizedSurveyQuestion[] | undefined;
  let extractedImages: ExtractedCampaignImage[] = [];
  let mergedQuestions: Array<Record<string, unknown>> | null = null;
  const canEditQuestions =
    task.category === "survey" &&
    Array.isArray(parsed.data.questions) &&
    Number(task.quota_used ?? 0) === 0;

  if (canEditQuestions) {
    const validated = validateAndSanitizeSurveyQuestions(parsed.data.questions, {
      minQuestions: 2,
      minPromptLength: 3,
    });
    if (!validated.ok) {
      return NextResponse.json(
        { ok: false, error: validated.error },
        { status: 400 }
      );
    }
    sanitizedClientQuestions = validated.questions;
    extractedImages = validated.images;

    const existingById = new Map<string, Record<string, unknown>>();
    const existingTraps: Array<Record<string, unknown>> = [];
    for (const q of existingQuestions) {
      const qid = String(q.id ?? "");
      if (qid) existingById.set(qid, q);
      if (
        String(q.trapExpectedValue ?? "").trim() ||
        qid.toLowerCase().startsWith("trap_")
      ) {
        existingTraps.push(q);
      }
    }

    if (maxPaidQuestions > 0 && sanitizedClientQuestions.length > maxPaidQuestions) {
      return NextResponse.json(
        {
          ok: false,
          error: `Таны төлсөн багцад хамгийн ихдээ ${maxPaidQuestions} асуулт багтсан байна.`,
        },
        { status: 400 }
      );
    }

    // Preserve server-side correctAnswer / correctAnswers for matching non-trap questions
    // only if the preserved answer(s) still exist in the updated options list
    const clientIds = new Set(
      sanitizedClientQuestions.map((q) => String(q.id ?? ""))
    );
    mergedQuestions = sanitizedClientQuestions.map((q) => {
      const prev = existingById.get(String(q.id ?? ""));
      const nextQ: Record<string, unknown> = { ...q };
      if (
        prev &&
        !String(prev.trapExpectedValue ?? "").trim() &&
        q.type === "single" &&
        Array.isArray(q.options) &&
        q.options.length > 0
      ) {
        const optSet = new Set(q.options);
        if (
          prev.correctAnswers !== undefined &&
          Array.isArray(prev.correctAnswers) &&
          nextQ.correctAnswers === undefined
        ) {
          const validRestored = prev.correctAnswers
            .map((c) => String(c ?? "").trim())
            .filter((c) => optSet.has(c));
          if (validRestored.length > 0) {
            nextQ.correctAnswers = validRestored;
            if (nextQ.correctAnswer === undefined) {
              nextQ.correctAnswer = validRestored[0];
            }
          }
        }
        if (
          prev.correctAnswer !== undefined &&
          nextQ.correctAnswer === undefined
        ) {
          const prevSingle = String(prev.correctAnswer ?? "").trim();
          if (optSet.has(prevSingle)) {
            nextQ.correctAnswer = prevSingle;
            if (nextQ.correctAnswers === undefined) {
              nextQ.correctAnswers = [prevSingle];
            }
          }
        }
      }
      return nextQ;
    });

    // Always preserve server-side trap questions
    for (const trap of existingTraps) {
      const tid = String(trap.id ?? "");
      if (tid && !clientIds.has(tid)) {
        const insertAt = Math.max(1, Math.floor(mergedQuestions.length / 2));
        mergedQuestions.splice(insertAt, 0, trap);
      } else if (tid && clientIds.has(tid)) {
        mergedQuestions = mergedQuestions.map((m) =>
          String(m.id ?? "") === tid ? trap : m
        );
      }
    }
  }

  const safety = inspectCampaignSafety({
    title: nextTitle,
    description: nextDesc,
    instructions: nextInstructions,
    questions: canEditQuestions ? sanitizedClientQuestions : undefined,
  });
  if (!safety.ok) {
    return NextResponse.json(
      {
        ok: false,
        error:
          safety.issues[0] ||
          "Агуулга дотор хориотой холбоос эсвэл хувийн мэдээлэл илэрлээ.",
      },
      { status: 400 }
    );
  }

  if (!isAdmin) {
    let mod: Awaited<ReturnType<typeof auditCampaignWithGemini>>;
    try {
      mod = await auditCampaignWithGemini({
        packageType: task.category === "social" ? "social" : "survey",
        allowLegacySocial: task.category === "social",
        title: nextTitle,
        description: nextDesc,
        notes: nextInstructions || undefined,
        questions:
          canEditQuestions && sanitizedClientQuestions
            ? sanitizedClientQuestions.map((q) => ({
                prompt: q.prompt,
                type: q.type,
                options: q.options,
              }))
            : undefined,
        images: extractedImages.length > 0 ? extractedImages : undefined,
      });
    } catch {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Агуулгын аюулгүй байдлын шалгалт түр доголдолтой байна. Түр хүлээгээд дахин оролдоно уу.",
        },
        { status: 503 }
      );
    }
    if (mod.status === "blocked") {
      return NextResponse.json(
        {
          ok: false,
          error:
            mod.issues?.[0] ||
            mod.suggestionMn ||
            "Зассан агуулга шалгалтаас тэнцсэнгүй.",
        },
        { status: 400 }
      );
    }
  }

  const patch: Record<string, unknown> = {
    title: nextTitle,
    description: nextDesc,
    updated_at: new Date().toISOString(),
  };

  if (parsed.data.instructions !== undefined) {
    patch.instructions = nextInstructions;
  }

  const isAlreadyExpired =
    Boolean(task.closes_at) &&
    new Date(String(task.closes_at)).getTime() <= Date.now();

  if (parsed.data.closesAt !== undefined) {
    if (parsed.data.closesAt === null || parsed.data.closesAt === "") {
      if (!isAdmin && isAlreadyExpired) {
        return NextResponse.json(
          {
            ok: false,
            error: "Хугацаа нь дуусч хаагдсан даалгаврыг дахин нээх боломжгүй.",
          },
          { status: 409 }
        );
      }
      patch.closes_at = null;
    } else {
      const d = new Date(String(parsed.data.closesAt));
      if (Number.isNaN(d.getTime())) {
        return NextResponse.json(
          { ok: false, error: "Хаах огнооны формат буруу байна." },
          { status: 400 }
        );
      }
      if (!isAdmin && isAlreadyExpired && d.getTime() > Date.now()) {
        return NextResponse.json(
          {
            ok: false,
            error: "Хугацаа нь дуусч хаагдсан даалгаврын хугацааг сунгах боломжгүй.",
          },
          { status: 409 }
        );
      }
      patch.closes_at = d.toISOString();
      if (d.getTime() <= Date.now()) {
        patch.is_active = false;
      }
    }
  }
  if (parsed.data.targetAgeGroup !== undefined) {
    patch.target_age_group = normalizeTargetEnum(
      parsed.data.targetAgeGroup,
      VALID_AGE_TOKENS
    );
  }
  if (parsed.data.targetOccupation !== undefined) {
    patch.target_occupation = normalizeTargetEnum(
      parsed.data.targetOccupation,
      VALID_OCC_TOKENS
    );
  }
  if (canEditQuestions && mergedQuestions) {
    patch.questions = mergedQuestions;
  }

  const { error: updErr } = await supabaseAdmin
    .from("tasks")
    .update(patch)
    .eq("id", taskId);

  if (updErr) {
    return NextResponse.json(
      { ok: false, error: "Өөрчлөлтийг хадгалж чадсангүй." },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true });
}
