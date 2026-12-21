import { NextResponse } from "next/server";
import { verifyAdminRequestAsync } from "@/lib/adminAuth";
import { createDynamicTrapQuestion } from "@/lib/attentionTraps";
import {
  normalizeBannerDays,
  validateAndSanitizeSurveyQuestions,
  type ExtractedCampaignImage,
  type SanitizedSurveyQuestion,
} from "@/lib/campaignValidation";
import { auditCampaignWithGemini } from "@/lib/geminiSurveyAudit";
import { inspectTaskUrlSafety } from "@/lib/phishingGuard";
import { inspectCampaignSafety } from "@/lib/privacyGuard";
import { guardBrowserApiAsync, readJsonWithLimit } from "@/lib/security";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { createSupabaseServerAuthClient } from "@/lib/supabase/serverAuth";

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

interface SurveyQuestionPayload {
  id: string;
  prompt: string;
  type: "single" | "text";
  options?: string[];
  allowMultipleCorrect?: boolean;
  correctAnswer?: string;
  correctAnswers?: string[];
  imageUrl?: string;
  trapExpectedValue?: string;
}

export async function POST(req: Request) {
  const blocked = await guardBrowserApiAsync(req, {
    scope: "campaigns-create",
    limit: 10,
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
  const { data: profile } = await supabaseAdmin
    .from("profiles")
    .select(
      "is_banned, deleted_at, can_create_campaigns, onboarding_completed, phone, age_group, occupation, location"
    )
    .eq("id", userId)
    .maybeSingle();

  if (!profile || profile.is_banned || profile.deleted_at) {
    return NextResponse.json(
      { ok: false, error: "Энэ бүртгэл хязгаарлагдсан байна." },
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
  if (!profile.can_create_campaigns && !isAdmin) {
    return NextResponse.json(
      {
        ok: false,
        error: "Захиалга өгөх эрх хараахан нээгдээгүй байна.",
      },
      { status: 403 }
    );
  }

  const parsed = await readJsonWithLimit<{
    packageType?: "survey" | "social" | "banner";
    paymentMethod?: "points_instant" | "invoice_auto";
    orgName?: string;
    contact?: string;
    title?: string;
    description?: string;
    participantsCount?: number;
    questions?: SurveyQuestionPayload[];
    targetAgeGroup?: string;
    targetOccupation?: string;
    externalUrl?: string;
    targetHandle?: string;
    telegramChannel?: string;
    verificationMode?: "manual" | "ai_proof" | "telegram";
    bannerDays?: number;
    bannerConfig?: {
      badge?: string;
      title?: string;
      ctaLabel?: string;
      targetUrl?: string;
    };
    closesAt?: string | null;
    notes?: string;
  }>(req, 2_000_000);

  if (!parsed.ok) {
    return NextResponse.json(
      { ok: false, error: parsed.error },
      { status: parsed.status }
    );
  }

  const body = parsed.data;
  const packageType = body.packageType;
  const paymentMethod = body.paymentMethod;
  if (
    (packageType !== "survey" &&
      packageType !== "social" &&
      packageType !== "banner") ||
    (paymentMethod !== "points_instant" && paymentMethod !== "invoice_auto")
  ) {
    return NextResponse.json(
      { ok: false, error: "Захиалгын төрөл эсвэл төлбөрийн хэлбэр буруу байна." },
      { status: 400 }
    );
  }

  const orgName = String(body.orgName ?? "").trim().slice(0, 120);
  const contact = String(body.contact ?? "").trim().slice(0, 120);
  const title = String(body.title ?? "").trim().slice(0, 140);
  const description = String(body.description ?? "").trim().slice(0, 400);
  const cleanNotes = String(body.notes ?? "").trim().slice(0, 1000);
  const externalUrl = String(body.externalUrl ?? "").trim();
  const normalizedBannerDays = normalizeBannerDays(body.bannerDays);
  const effectiveTitle =
    packageType === "banner"
      ? String(body.bannerConfig?.title ?? "").trim().slice(0, 180) || title || orgName
      : title || orgName;

  if (orgName.length < 2 || contact.length < 4) {
    return NextResponse.json(
      { ok: false, error: "Байгууллагын нэр болон холбогдох мэдээллээ оруулна уу." },
      { status: 400 }
    );
  }

  let questions: SanitizedSurveyQuestion[] = [];
  let extractedImages: ExtractedCampaignImage[] = [];
  if (packageType === "survey") {
    const validated = validateAndSanitizeSurveyQuestions(body.questions, {
      minQuestions: 2,
      minPromptLength: 3,
    });
    if (!validated.ok) {
      return NextResponse.json(
        { ok: false, error: validated.error },
        { status: 400 }
      );
    }
    questions = validated.questions;
    extractedImages = validated.images;
  }

  let parsedClosesAt: string | null = null;
  if (body.closesAt !== undefined && body.closesAt !== null && body.closesAt !== "") {
    const d = new Date(String(body.closesAt));
    if (Number.isNaN(d.getTime()) || d.getTime() <= Date.now()) {
      return NextResponse.json(
        { ok: false, error: "Хаах огноо нь ирээдүйн хүчинтэй огноо байх ёстой." },
        { status: 400 }
      );
    }
    parsedClosesAt = d.toISOString();
  }

  const extraInstructions = [
    orgName,
    cleanNotes,
    ...(packageType === "banner"
      ? [
          title && title !== effectiveTitle ? title : undefined,
          body.bannerConfig?.badge,
          body.bannerConfig?.ctaLabel,
        ]
      : []),
  ]
    .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
    .join(" ");

  // Mandatory deterministic safety checks (no phishing URLs, no PII/links in surveys/banners/notes/orgName)
  const safety = inspectCampaignSafety({
    title: effectiveTitle,
    description,
    instructions: extraInstructions || undefined,
    questions: packageType === "survey" ? questions : undefined,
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

  const urlToCheck =
    packageType === "banner" ? body.bannerConfig?.targetUrl : externalUrl;
  if (urlToCheck) {
    const urlCheck = inspectTaskUrlSafety(urlToCheck, {
      allowRelative: packageType === "banner",
    });
    if (!urlCheck.ok) {
      return NextResponse.json(
        {
          ok: false,
          error:
            urlCheck.reasons[0] || "Аюултай эсвэл зөвшөөрөгдөөгүй холбоос байна.",
        },
        { status: 400 }
      );
    }
  }

  // Server-side AI content & image moderation (fail closed on moderation failure)
  if (!isAdmin) {
    let mod: Awaited<ReturnType<typeof auditCampaignWithGemini>>;
    try {
      mod = await auditCampaignWithGemini({
        packageType,
        title: effectiveTitle,
        description,
        notes: extraInstructions || undefined,
        questions:
          packageType === "survey"
            ? questions.map((q) => ({
                prompt: q.prompt,
                type: q.type,
                options: q.options,
              }))
            : undefined,
        images: extractedImages.length > 0 ? extractedImages : undefined,
        externalUrl: urlToCheck || undefined,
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
            "Захиалгын агуулга шалгалтаас тэнцсэнгүй.",
        },
        { status: 400 }
      );
    }
  }

  let finalQuestions = questions;
  if (packageType === "survey") {
    const trap = createDynamicTrapQuestion();
    const midIdx = Math.max(1, Math.floor(questions.length / 2));
    finalQuestions = [...questions];
    finalQuestions.splice(midIdx, 0, {
      id: trap.id,
      prompt: trap.prompt,
      type: trap.type,
      options: trap.options,
      trapExpectedValue: trap.trapExpectedValue,
    });
  }

  const targetAgeGroup = normalizeTargetEnum(
    body.targetAgeGroup,
    VALID_AGE_TOKENS
  );
  const targetOccupation = normalizeTargetEnum(
    body.targetOccupation,
    VALID_OCC_TOKENS
  );

  const rawParticipants = Number(body.participantsCount ?? 10);
  const safeParticipants = Number.isFinite(rawParticipants)
    ? Math.max(5, Math.min(500, Math.round(rawParticipants)))
    : 10;

  const safeBannerConfig =
    packageType === "banner" && body.bannerConfig && typeof body.bannerConfig === "object"
      ? {
          enabled: true,
          badge: String(body.bannerConfig.badge ?? "Спонсор").trim().slice(0, 40) || "Спонсор",
          title: String(body.bannerConfig.title ?? effectiveTitle).trim().slice(0, 180),
          ctaLabel: String(body.bannerConfig.ctaLabel ?? "Үзэх").trim().slice(0, 40) || "Үзэх",
          targetUrl: String(body.bannerConfig.targetUrl ?? "/advertise").trim().slice(0, 300) || "/advertise",
        }
      : null;

  const { data: rpcRes, error: rpcErr } = await supabaseAdmin.rpc(
    "create_automated_campaign_for_user",
    {
      p_user_id: userId,
      p_package_type: packageType,
      p_payment_method: paymentMethod,
      p_org_name: orgName,
      p_contact: contact,
      p_title: title || orgName,
      p_description: description,
      p_participants_count: safeParticipants,
      p_questions: packageType === "survey" ? finalQuestions : null,
      p_target_age_group: targetAgeGroup,
      p_target_occupation: targetOccupation,
      p_external_url: packageType === "survey" ? null : externalUrl || null,
      p_target_handle: body.targetHandle?.trim().slice(0, 100) || null,
      p_telegram_channel: body.telegramChannel?.trim().slice(0, 64) || null,
      p_verification_mode: body.verificationMode ?? "ai_proof",
      p_banner_days: normalizedBannerDays,
      p_banner_config: safeBannerConfig,
      p_notes: cleanNotes,
      p_bypass_creator_check: isAdmin,
      p_closes_at: parsedClosesAt,
    }
  );

  if (rpcErr) {
    const code = rpcErr.message || "";
    const msg = code.includes("ONBOARDING_REQUIRED")
      ? "Эхлээд бүртгэлийн мэдээллээ бүрэн бөглөнө үү."
      : code.includes("INSUFFICIENT_POINTS")
        ? "Таны оноо хүрэлцэхгүй байна."
        : code.includes("INVALID_SURVEY_QUESTIONS")
          ? "Дор хаяж 2 асуулт оруулна уу."
          : code.includes("INVALID_BANNER_URL")
            ? "Зөвшөөрөгдсөн холбоос оруулна уу."
            : code.includes("CREATOR_ACCESS_REQUIRED")
              ? "Захиалга өгөх эрх хараахан нээгдээгүй байна."
              : "Захиалга үүсгэж чадсангүй.";
    return NextResponse.json(
      { ok: false, error: msg },
      { status: code.includes("ONBOARDING_REQUIRED") ? 403 : 400 }
    );
  }

  return NextResponse.json({ ok: true, result: rpcRes });
}
