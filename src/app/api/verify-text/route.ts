import { NextResponse } from "next/server";
import { auditOpenTextWithGemini } from "@/lib/geminiSurveyAudit";
import { guardBrowserApiAsync, readJsonWithLimit } from "@/lib/security";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { createSupabaseServerAuthClient } from "@/lib/supabase/serverAuth";

export async function POST(req: Request) {
  const blocked = await guardBrowserApiAsync(req, {
    scope: "verify-text",
    limit: 20,
    windowMs: 60_000,
    maxBytes: 16_384,
  });
  if (blocked) return blocked;

  const supabaseAuth = await createSupabaseServerAuthClient();
  const supabaseAdmin = createSupabaseAdminClient();
  if (!supabaseAuth || !supabaseAdmin) {
    return NextResponse.json({ error: "Үйлчилгээ түр боломжгүй байна." }, { status: 503 });
  }
  {
    const { data: authData } = await supabaseAuth.auth.getUser();
    if (!authData?.user) {
      return NextResponse.json(
        { valid: false, reason: "Нэвтрэх шаардлагатай." },
        { status: 401 }
      );
    }
    if (supabaseAdmin) {
      const { data: prof } = await supabaseAdmin
        .from("profiles")
        .select("is_banned, deleted_at")
        .eq("id", authData.user.id)
        .maybeSingle();
      if (!prof || prof.is_banned || prof.deleted_at) {
        return NextResponse.json(
          { valid: false, reason: "Таны бүртгэл түр хязгаарлагдсан байна." },
          { status: 403 }
        );
      }
    }
  }

  try {
    const parsedBody = await readJsonWithLimit<{
      question?: string;
      answer?: string;
    }>(req, 16_384);
    if (!parsedBody.ok) {
      return NextResponse.json(
        { valid: false, reason: parsedBody.error },
        { status: parsedBody.status }
      );
    }

    const question = String(parsedBody.data.question ?? "").trim().slice(0, 400);
    const answer = String(parsedBody.data.answer ?? "").trim().slice(0, 1500);

    const audit = await auditOpenTextWithGemini({ question, answer });

    return NextResponse.json({
      valid: audit.valid,
      score: audit.score,
      reason: audit.valid ? undefined : audit.reason,
    });
  } catch {
    return NextResponse.json(
      { valid: false, reason: "Хүсэлтийн бүтэц буруу байна." },
      { status: 400 }
    );
  }
}
