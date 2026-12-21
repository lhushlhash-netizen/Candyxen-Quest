import { NextResponse } from "next/server";
import { verifyAdminRequestAsync } from "@/lib/adminAuth";
import {
  validateAndSanitizeSurveyQuestions,
  type ExtractedCampaignImage,
  type SanitizedSurveyQuestion,
} from "@/lib/campaignValidation";
import { auditCampaignWithGemini } from "@/lib/geminiSurveyAudit";
import { guardBrowserApiAsync, readJsonWithLimit } from "@/lib/security";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { createSupabaseServerAuthClient } from "@/lib/supabase/serverAuth";

export async function POST(req: Request) {
  const blocked = await guardBrowserApiAsync(req, {
    scope: "verify-campaign",
    limit: 12,
    windowMs: 60_000,
    maxBytes: 3_000_000,
  });
  if (blocked) return blocked;

  const isAdmin = await verifyAdminRequestAsync(req);
  const supabaseAuth = await createSupabaseServerAuthClient();
  const supabaseAdmin = createSupabaseAdminClient();
  let userId: string | null = null;
  if (supabaseAuth) {
    const { data: authData } = await supabaseAuth.auth.getUser();
    userId = authData?.user?.id ?? null;
  }
  if (!isAdmin && !userId) {
    return NextResponse.json(
      { status: "blocked", riskScore: 100, issues: [], suggestionMn: "Нэвтрэх шаардлагатай." },
      { status: 401 }
    );
  }
  if (!isAdmin && userId && supabaseAdmin) {
    const { data: prof } = await supabaseAdmin
      .from("profiles")
      .select("can_create_campaigns, is_banned, deleted_at")
      .eq("id", userId)
      .maybeSingle();
    if (!prof || prof.is_banned || prof.deleted_at) {
      return NextResponse.json(
        { status: "blocked", riskScore: 100, issues: [], suggestionMn: "Таны бүртгэл түр хязгаарлагдсан байна." },
        { status: 403 }
      );
    }
    if (!prof.can_create_campaigns) {
      return NextResponse.json(
        { status: "blocked", riskScore: 100, issues: [], suggestionMn: "Захиалга өгөх эрхгүй байна." },
        { status: 403 }
      );
    }
  }

  try {
    const parsed = await readJsonWithLimit<{
      packageType?: "survey" | "social" | "banner";
      title?: string;
      description?: string;
      notes?: string;
      externalUrl?: string;
      questions?: Array<{
        prompt?: string;
        type?: "single" | "text";
        options?: string[];
        imageUrl?: string;
      }>;
    }>(req, 3_000_000);

    if (!parsed.ok) {
      return NextResponse.json(
        {
          status: "blocked",
          riskScore: 100,
          issues: ["Хүсэлтийн алдаа"],
          suggestionMn: parsed.error,
        },
        { status: parsed.status }
      );
    }

    const body = parsed.data;
    const pkg =
      body.packageType === "social" || body.packageType === "banner"
        ? body.packageType
        : "survey";

    let validatedQuestions: SanitizedSurveyQuestion[] = [];
    let extractedImages: ExtractedCampaignImage[] = [];

    if (body.questions !== undefined && body.questions !== null) {
      const validated = validateAndSanitizeSurveyQuestions(body.questions, {
        minQuestions: pkg === "survey" ? 1 : 0,
        minPromptLength: 1,
      });
      if (!validated.ok) {
        return NextResponse.json(
          {
            status: "blocked",
            riskScore: 100,
            issues: ["Асуулт эсвэл зургийн формат буруу"],
            suggestionMn: validated.error,
          },
          { status: 400 }
        );
      }
      validatedQuestions = validated.questions;
      extractedImages = validated.images;
    }

    const result = await auditCampaignWithGemini({
      packageType: pkg,
      title: String(body.title ?? "").trim(),
      description: String(body.description ?? "").trim(),
      notes: typeof body.notes === "string" ? body.notes.trim() : undefined,
      externalUrl:
        typeof body.externalUrl === "string"
          ? body.externalUrl.trim()
          : undefined,
      questions: validatedQuestions.map((q) => ({
        prompt: q.prompt,
        type: q.type,
        options: q.options,
      })),
      images: extractedImages,
    });

    const sanitized = { ...result } as Record<string, unknown>;
    delete sanitized.engine;
    delete sanitized.model;
    delete sanitized.geminiConfigured;
    delete sanitized.nvidiaConfigured;
    return NextResponse.json(sanitized);
  } catch {
    return NextResponse.json(
      {
        status: "blocked",
        riskScore: 100,
        issues: ["Шалгалтын алдаа"],
        suggestionMn:
          "Захиалгын агуулгыг шалгахад алдаа гарлаа. Түр хүлээгээд дахин оролдоно уу.",
      },
      { status: 503 }
    );
  }
}
