import { NextResponse } from "next/server";
import { verifyAdminRequestAsync } from "@/lib/adminAuth";
import { auditCampaignImageWithGemini } from "@/lib/geminiSurveyAudit";
import { guardBrowserApiAsync, readJsonWithLimit } from "@/lib/security";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { createSupabaseServerAuthClient } from "@/lib/supabase/serverAuth";

const SAFE_IMAGE_DATA_RE =
  /^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/i;
const MAX_DECODED_BYTES = 1_200_000;

export async function POST(req: Request) {
  const blocked = await guardBrowserApiAsync(req, {
    scope: "verify-image",
    limit: 12,
    windowMs: 60_000,
    maxBytes: 1_800_000,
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
      { ok: false, safe: false, riskScore: 100, issues: [], reasonMn: "Нэвтрэх шаардлагатай." },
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
        { ok: false, safe: false, riskScore: 100, issues: [], reasonMn: "Таны бүртгэл түр хязгаарлагдсан байна." },
        { status: 403 }
      );
    }
    if (!prof.can_create_campaigns) {
      return NextResponse.json(
        { ok: false, safe: false, riskScore: 100, issues: [], reasonMn: "Захиалга өгөх эрхгүй байна." },
        { status: 403 }
      );
    }
  }

  try {
    const parsed = await readJsonWithLimit<{
      dataUrl?: string;
      contextLabel?: string;
    }>(req, 1_800_000);

    if (!parsed.ok) {
      return NextResponse.json(
        {
          ok: false,
          safe: false,
          riskScore: 100,
          issues: ["Хүсэлтийн хэмжээ буруу"],
          reasonMn: parsed.error,
        },
        { status: parsed.status }
      );
    }

    const rawUrl = String(parsed.data.dataUrl ?? "").trim();
    const match = rawUrl.match(SAFE_IMAGE_DATA_RE);
    if (!match) {
      return NextResponse.json(
        {
          ok: false,
          safe: false,
          riskScore: 100,
          issues: ["Зөвшөөрөгдөөгүй зургийн формат"],
          reasonMn: "Зөвхөн PNG, JPG эсвэл WebP төрлийн зураг оруулна уу.",
        },
        { status: 400 }
      );
    }

    const rawMime = match[1].toLowerCase();
    const mimeType = rawMime === "image/jpg" ? "image/jpeg" : rawMime;
    const base64Data = match[2];
    const decodedBytes = Math.floor((base64Data.length * 3) / 4);
    if (decodedBytes <= 0 || decodedBytes > MAX_DECODED_BYTES) {
      return NextResponse.json(
        {
          ok: false,
          safe: false,
          riskScore: 100,
          issues: ["Зургийн хэмжээ хэт том"],
          reasonMn: "Зургийн хэмжээ 1.2MB-аас хэтрэхгүй байх ёстой.",
        },
        { status: 400 }
      );
    }

    const result = await auditCampaignImageWithGemini({
      mimeType,
      base64Data,
      contextLabel:
        typeof parsed.data.contextLabel === "string"
          ? parsed.data.contextLabel.trim().slice(0, 80)
          : undefined,
    });

    return NextResponse.json({
      ok: result.safe,
      safe: result.safe,
      riskScore: result.riskScore,
      issues: result.issues,
      reasonMn: result.reasonMn,
    });
  } catch {
    return NextResponse.json(
      {
        ok: false,
        safe: false,
        riskScore: 80,
        issues: ["Зураг шалгах алдаа"],
        reasonMn:
          "Зургийг шалгахад түр алдаа гарлаа. Түр хүлээгээд дахин оролдоно уу.",
      },
      { status: 500 }
    );
  }
}
