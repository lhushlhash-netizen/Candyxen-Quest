import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { validateQuestionImageDataUrl } from "@/lib/campaignValidation";
import { auditProofImageWithGemini } from "@/lib/geminiSurveyAudit";
import { guardBrowserApiAsync, readJsonWithLimit } from "@/lib/security";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { createSupabaseServerAuthClient } from "@/lib/supabase/serverAuth";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function mapProofRpcError(msg: string): { status: number; reason: string } {
  if (msg.includes("ONBOARDING_REQUIRED")) {
    return { status: 403, reason: "Эхлээд бүртгэлийн мэдээллээ бүрэн бөглөнө үү." };
  }
  if (msg.includes("INVALID_TASK_MODE")) {
    return { status: 400, reason: "Энэ даалгаврыг гар баталгаажуулалтаар илгээх боломжгүй." };
  }
  if (msg.includes("ALREADY_SUBMITTED")) {
    return { status: 409, reason: "Та энэ даалгаврыг аль хэдийн илгээсэн байна." };
  }
  if (msg.includes("DUPLICATE_IMAGE")) {
    return {
      status: 409,
      reason: "Энэ дэлгэцийн зургийг өмнө нь илгээсэн байна! Өөрийн шинэ зураг авч оруулна уу.",
    };
  }
  if (msg.includes("OWN_CAMPAIGN")) {
    return { status: 403, reason: "Өөрийн захиалсан даалгаврыг өөрөө гүйцэтгэх боломжгүй." };
  }
  if (msg.includes("DEMOGRAPHIC_MISMATCH")) {
    return { status: 403, reason: "Энэ даалгавар таны нас эсвэл ангилалд зориулагдаагүй байна." };
  }
  if (msg.includes("SCREENSHOT_REQUIRED")) {
    return { status: 400, reason: "Энэ даалгаварт баталгаажуулах дэлгэцийн зураг шаардлагатай." };
  }
  if (msg.includes("TASK_UNAVAILABLE") || msg.includes("TASK_REFUNDED")) {
    return { status: 400, reason: "Энэ даалгавар хаагдсан эсвэл хязгаар нь дүүрсэн байна." };
  }
  if (msg.includes("USER_RESTRICTED")) {
    return { status: 403, reason: "Таны бүртгэл түр хязгаарлагдсан байна." };
  }
  if (msg.includes("INVALID_PROOF")) {
    return { status: 400, reason: "Баталгаажуулах мэдээллээ дор хаяж 3 тэмдэгтээр оруулна уу." };
  }
  return {
    status: 400,
    reason: "Даалгавар илгээхэд алдаа гарлаа эсвэл давхардсан зураг байна.",
  };
}

export async function POST(req: Request) {
  const blocked = await guardBrowserApiAsync(req, {
    scope: "verify-proof",
    limit: 10,
    windowMs: 60_000,
    maxBytes: 400_000,
  });
  if (blocked) return blocked;

  const supabaseAuth = await createSupabaseServerAuthClient();
  const supabaseAdmin = createSupabaseAdminClient();
  let authedUserId: string | null = null;
  let authedProfileAge: string | null = null;
  let authedProfileOcc: string | null = null;

  if (supabaseAuth) {
    const { data: authData } = await supabaseAuth.auth.getUser();
    authedUserId = authData?.user?.id ?? null;
    if (!authedUserId) {
      return NextResponse.json(
        { valid: false, aiVerified: false, reason: "Нэвтрэх шаардлагатай." },
        { status: 401 }
      );
    }
    if (supabaseAdmin) {
      const { data: prof } = await supabaseAdmin
        .from("profiles")
        .select(
          "is_banned, deleted_at, onboarding_completed, phone, age_group, occupation, location"
        )
        .eq("id", authedUserId)
        .maybeSingle();
      if (!prof || prof.is_banned || prof.deleted_at) {
        return NextResponse.json(
          {
            valid: false,
            aiVerified: false,
            reason: "Таны бүртгэл түр хязгаарлагдсан байна.",
          },
          { status: 403 }
        );
      }
      const isOnboarded = Boolean(
        prof.onboarding_completed === true ||
          (prof.phone && prof.age_group && prof.occupation && prof.location)
      );
      if (!isOnboarded) {
        return NextResponse.json(
          {
            valid: false,
            aiVerified: false,
            reason: "Эхлээд бүртгэлийн мэдээллээ бүрэн бөглөнө үү.",
          },
          { status: 403 }
        );
      }
      authedProfileAge = prof.age_group ? String(prof.age_group) : null;
      authedProfileOcc = prof.occupation ? String(prof.occupation) : null;
    }
  }

  try {
    const parsedBody = await readJsonWithLimit<{
      taskId?: string;
      taskTitle?: string;
      targetHandle?: string;
      proofText?: string;
      imageDataUrl?: string;
      imageHash?: string;
      submit?: boolean;
    }>(req, 400_000);
    if (!parsedBody.ok) {
      return NextResponse.json(
        { valid: false, aiVerified: false, reason: parsedBody.error },
        { status: parsedBody.status }
      );
    }

    const taskId = String(parsedBody.data.taskId ?? "").trim();
    const proofText = String(parsedBody.data.proofText ?? "").trim().slice(0, 500);
    const imageDataUrl = String(parsedBody.data.imageDataUrl ?? "").trim();
    const shouldSubmit = Boolean(
      supabaseAdmin && authedUserId && parsedBody.data.submit !== false
    );

    let taskTitle = String(parsedBody.data.taskTitle ?? "").trim().slice(0, 200);
    let targetHandle = String(parsedBody.data.targetHandle ?? "").trim().slice(0, 100);
    let requireScreenshot = false;
    let verificationMode = "ai_proof";

    if (supabaseAdmin && authedUserId) {
      if (!UUID_RE.test(taskId)) {
        return NextResponse.json(
          {
            valid: false,
            aiVerified: false,
            reason: "Хүчинтэй даалгаврын дугаар шаардлагатай.",
          },
          { status: 400 }
        );
      }
      if (proofText.length < 3) {
        return NextResponse.json(
          {
            valid: false,
            aiVerified: false,
            reason: "Баталгаажуулах мэдээллээ дор хаяж 3 тэмдэгтээр оруулна уу.",
          },
          { status: 400 }
        );
      }

      const [{ data: taskRow }, { data: existingSub }, { data: refundedOrder }] =
        await Promise.all([
          supabaseAdmin
            .from("tasks")
            .select(
              "id, creator_id, title, category, is_active, closes_at, quota_used, quota_total, require_screenshot, verification_mode, target_handle, target_age_group, target_occupation"
            )
            .eq("id", taskId)
            .maybeSingle(),
          supabaseAdmin
            .from("task_submissions")
            .select("id")
            .eq("task_id", taskId)
            .eq("user_id", authedUserId)
            .limit(1)
            .maybeSingle(),
          supabaseAdmin
            .from("advertiser_orders")
            .select("id")
            .eq("published_task_id", taskId)
            .or("status.eq.refunded,refund_status.in.(requested,processing,completed)")
            .limit(1)
            .maybeSingle(),
        ]);

      const isExpired =
        Boolean(taskRow?.closes_at) &&
        new Date(String(taskRow?.closes_at)).getTime() <= Date.now();
      const isFull =
        Boolean(taskRow) &&
        Number(taskRow?.quota_used ?? 0) >= Number(taskRow?.quota_total ?? 0);

      if (!taskRow || !taskRow.is_active || isExpired || isFull || refundedOrder) {
        return NextResponse.json(
          {
            valid: false,
            aiVerified: false,
            reason: "Энэ даалгавар хаагдсан эсвэл хязгаар нь дүүрсэн байна.",
          },
          { status: 400 }
        );
      }
      if (
        taskRow.category !== "social" ||
        String(taskRow.verification_mode ?? "manual") === "telegram"
      ) {
        return NextResponse.json(
          {
            valid: false,
            aiVerified: false,
            reason: "Энэ даалгаврыг гар баталгаажуулалтаар илгээх боломжгүй.",
          },
          { status: 400 }
        );
      }
      if (taskRow.creator_id && String(taskRow.creator_id) === authedUserId) {
        return NextResponse.json(
          {
            valid: false,
            aiVerified: false,
            reason: "Өөрийн захиалсан даалгаврыг өөрөө гүйцэтгэх боломжгүй.",
          },
          { status: 403 }
        );
      }
      const reqAge = String(taskRow.target_age_group ?? "all").trim();
      if (reqAge && reqAge !== "all") {
        const allowedAges = reqAge.split(",").map((s) => s.trim()).filter(Boolean);
        if (
          allowedAges.length > 0 &&
          !allowedAges.includes(String(authedProfileAge ?? ""))
        ) {
          return NextResponse.json(
            {
              valid: false,
              aiVerified: false,
              reason: "Энэ даалгавар таны нас эсвэл ангилалд зориулагдаагүй байна.",
            },
            { status: 403 }
          );
        }
      }
      const reqOcc = String(taskRow.target_occupation ?? "all").trim();
      if (reqOcc && reqOcc !== "all") {
        const allowedOccs = reqOcc.split(",").map((s) => s.trim()).filter(Boolean);
        if (
          allowedOccs.length > 0 &&
          !allowedOccs.includes(String(authedProfileOcc ?? ""))
        ) {
          return NextResponse.json(
            {
              valid: false,
              aiVerified: false,
              reason: "Энэ даалгавар таны нас эсвэл ангилалд зориулагдаагүй байна.",
            },
            { status: 403 }
          );
        }
      }
      if (existingSub) {
        return NextResponse.json(
          {
            valid: false,
            aiVerified: false,
            reason: "Та энэ даалгаврыг аль хэдийн илгээсэн байна.",
          },
          { status: 409 }
        );
      }

      // Always use authoritative DB task metadata (never trust client-supplied title/handle)
      taskTitle = String(taskRow.title ?? "").trim().slice(0, 200);
      targetHandle = String(taskRow.target_handle ?? "").trim().slice(0, 100);
      requireScreenshot = Boolean(taskRow.require_screenshot);
      verificationMode = String(taskRow.verification_mode ?? "manual");
    }

    if (requireScreenshot && !imageDataUrl) {
      return NextResponse.json(
        {
          valid: false,
          aiVerified: false,
          reason: "Энэ даалгаварт баталгаажуулах дэлгэцийн зураг заавал оруулна уу.",
        },
        { status: 400 }
      );
    }

    let aiVerified = false;
    let aiReason =
      "Баталгаажуулалт илгээгдлээ. Админ шалгасны дараа таны оноо автоматаар орно.";
    let confidence: number | undefined;
    let cleanImageDataUrl: string | null = null;

    if (imageDataUrl) {
      if (imageDataUrl.length > 350_000) {
        return NextResponse.json(
          {
            valid: false,
            aiVerified: false,
            reason: "Дэлгэцийн зургийн хэмжээ хэт том байна (дээд хязгаар 350KB).",
          },
          { status: 400 }
        );
      }
      const imgCheck = validateQuestionImageDataUrl(
        imageDataUrl,
        "Дэлгэцийн зураг"
      );
      if (!imgCheck.ok) {
        return NextResponse.json(
          {
            valid: false,
            aiVerified: false,
            reason: imgCheck.error,
          },
          { status: 400 }
        );
      }

      const { mimeType, base64Data, dataUrl: normalizedDataUrl } = imgCheck;
      const byteLength = Buffer.from(base64Data, "base64").byteLength;

      if (byteLength < 1500) {
        return NextResponse.json(
          {
            valid: false,
            aiVerified: false,
            reason:
              "Зургийн хэмжээ хэт бага эсвэл хоосон байна. Бүрэн дэлгэцийн зураг оруулна уу.",
          },
          { status: 400 }
        );
      }

      cleanImageDataUrl = normalizedDataUrl;

      // Check duplicate md5 hash BEFORE calling AI
      if (supabaseAdmin) {
        const md5Hash = crypto
          .createHash("md5")
          .update(cleanImageDataUrl)
          .digest("hex");
        const { data: dupImg } = await supabaseAdmin
          .from("task_submissions")
          .select("id")
          .eq("proof_image_hash", md5Hash)
          .limit(1)
          .maybeSingle();
        if (dupImg) {
          return NextResponse.json(
            {
              valid: false,
              aiVerified: false,
              reason:
                "Энэ дэлгэцийн зургийг өмнө нь илгээсэн байна! Өөрийн шинэ зураг авч оруулна уу.",
            },
            { status: 409 }
          );
        }
      }

      if (verificationMode === "ai_proof" || requireScreenshot) {
        const aiProof = await auditProofImageWithGemini({
          taskTitle,
          targetHandle,
          proofText,
          mimeType,
          base64Data,
        });

        if (aiProof) {
          if (!aiProof.valid) {
            return NextResponse.json({
              valid: false,
              aiVerified: false,
              confidence: aiProof.confidence,
              reason: aiProof.reason,
            });
          }
          aiVerified = Boolean(aiProof.aiVerified);
          confidence = aiProof.confidence;
          aiReason = aiProof.reason;
        } else {
          aiVerified = false;
          aiReason =
            "Зургийн формат ба давхардлын шалгалт амжилттай (админ шалгаж баталгаажуулна).";
        }
      }
    }

    if (shouldSubmit && supabaseAdmin && authedUserId) {
      const { data: submissionId, error: rpcErr } = await supabaseAdmin.rpc(
        "submit_my_task_proof",
        {
          p_user_id: authedUserId,
          p_task_id: taskId,
          p_proof_text: proofText,
          p_proof_image_url: cleanImageDataUrl,
          p_ai_verified: aiVerified,
          p_ai_note: aiReason.slice(0, 300),
        }
      );

      if (rpcErr) {
        const mapped = mapProofRpcError(rpcErr.message || "");
        return NextResponse.json(
          { valid: false, aiVerified: false, reason: mapped.reason },
          { status: mapped.status }
        );
      }

      return NextResponse.json({
        ok: true,
        valid: true,
        submitted: true,
        submissionId,
        aiVerified,
        confidence,
        reason: aiVerified
          ? "AI шалгалтаар зураг баталгаажлаа! Админ эцэслэн баталснаар таны оноо орно."
          : "Баталгаажуулалт илгээгдлээ. Админ шалгасны дараа таны оноо автоматаар орно.",
      });
    }

    return NextResponse.json({
      ok: true,
      valid: true,
      submitted: false,
      aiVerified,
      confidence,
      reason: aiReason,
    });
  } catch {
    return NextResponse.json(
      {
        valid: false,
        aiVerified: false,
        reason: "Зураг шалгах хүсэлт буруу форматтай байна.",
      },
      { status: 400 }
    );
  }
}
