import { NextResponse } from "next/server";
import {
  auditSurveyWithGemini,
  type SurveyAuditQuestion,
} from "@/lib/geminiSurveyAudit";
import {
  getClientIp,
  guardBrowserApiAsync,
  readJsonWithLimit,
} from "@/lib/security";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { createSupabaseServerAuthClient } from "@/lib/supabase/serverAuth";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface VerifySurveyPayload {
  taskId?: string;
  taskTitle?: string;
  questions?: SurveyAuditQuestion[];
  answers?: Record<string, string>;
  optionIndices?: number[];
  questionTimingsSec?: number[];
  totalDurationSec?: number;
  tabSwitchCount?: number;
  pasteAttempts?: number;
  warningStrikes?: number;
  honeypot?: string;
  deviceHash?: string;
}

function isPublicIp(ip: string): boolean {
  if (!ip || ip === "unknown" || !/^[0-9a-fA-F:.]{3,45}$/.test(ip)) {
    return false;
  }
  const lower = ip.toLowerCase();
  if (
    lower === "::1" ||
    lower.startsWith("fe80:") ||
    lower.startsWith("fc") ||
    lower.startsWith("fd") ||
    lower.startsWith("127.") ||
    lower.startsWith("10.") ||
    lower.startsWith("192.168.") ||
    lower.startsWith("169.254.") ||
    lower.startsWith("0.") ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(lower)
  ) {
    return false;
  }
  return true;
}

function sanitizePublicAudit<T extends Record<string, unknown>>(audit: T) {
  const clean = { ...audit };
  delete clean.engine;
  delete clean.model;
  return clean;
}

export async function POST(req: Request) {
  const blocked = await guardBrowserApiAsync(req, {
    scope: "verify-survey",
    limit: 20,
    windowMs: 60_000,
    maxBytes: 65_536,
  });
  if (blocked) return blocked;

  try {
    // 0. Authenticate FIRST before any DB lookup, Proxycheck, or AI call
    const supabaseAuth = await createSupabaseServerAuthClient();
    const supabaseAdmin = createSupabaseAdminClient();
    let authedUserId: string | null = null;
    if (supabaseAuth) {
      const { data: authData } = await supabaseAuth.auth.getUser();
      authedUserId = authData?.user?.id ?? null;
    }
    if (supabaseAuth && !authedUserId) {
      return NextResponse.json(
        {
          passed: false,
          qualityScore: 0,
          fraudFlags: ["Нэвтрэх шаардлагатай"],
          trustPenalty: 0,
          reason: "Судалгаа илгээхийн тулд эхлээд нэвтэрч орно уу.",
        },
        { status: 401 }
      );
    }

    const parsedBody = await readJsonWithLimit<VerifySurveyPayload>(req, 65_536);
    if (!parsedBody.ok) {
      return NextResponse.json(
        {
          passed: false,
          qualityScore: 0,
          fraudFlags: ["Хүсэлтийн алдаа"],
          trustPenalty: 0,
          reason: parsedBody.error,
        },
        { status: parsedBody.status }
      );
    }

    const body = parsedBody.data;
    const taskId = String(body.taskId ?? "").trim();

    if (supabaseAdmin && !UUID_RE.test(taskId)) {
      return NextResponse.json(
        {
          passed: false,
          qualityScore: 0,
          fraudFlags: ["Буруу судалгааны дугаар"],
          trustPenalty: 0,
          reason: "Хүчинтэй судалгааны дугаар шаардлагатай.",
        },
        { status: 400 }
      );
    }

    let taskTitle = String(body.taskTitle ?? "").trim().slice(0, 200);
    let questions: SurveyAuditQuestion[] = Array.isArray(body.questions)
      ? body.questions
      : [];

    if (supabaseAdmin && UUID_RE.test(taskId)) {
      const { data: taskRow } = await supabaseAdmin
        .from("tasks")
        .select(
          "title, creator_id, questions, is_active, category, target_age_group, target_occupation, closes_at, quota_used, quota_total"
        )
        .eq("id", taskId)
        .maybeSingle();

      const isExpired =
        taskRow?.closes_at &&
        new Date(String(taskRow.closes_at)).getTime() <= Date.now();
      const isFull =
        taskRow &&
        Number(taskRow.quota_used ?? 0) >= Number(taskRow.quota_total ?? 0);

      if (
        !taskRow ||
        taskRow.is_active === false ||
        isExpired ||
        isFull ||
        !Array.isArray(taskRow.questions) ||
        taskRow.questions.length === 0
      ) {
        return NextResponse.json(
          {
            passed: false,
            qualityScore: 0,
            fraudFlags: [isFull ? "Хязгаар дүүрсэн" : "Судалгаа идэвхгүй эсвэл олдсонгүй"],
            trustPenalty: 0,
            reason: isFull
              ? "Энэ судалгааны оролцогчдын хязгаар дүүрсэн байна."
              : "Энэ судалгаа хаагдсан эсвэл олдсонгүй.",
          },
          { status: 400 }
        );
      }

      if (authedUserId) {
        if (taskRow.creator_id && String(taskRow.creator_id) === authedUserId) {
          return NextResponse.json(
            {
              passed: false,
              qualityScore: 0,
              fraudFlags: ["Өөрийн захиалга"],
              trustPenalty: 0,
              reason:
                "Өөрийн захиалсан судалгаа эсвэл даалгаврыг өөрөө бөглөх боломжгүй.",
            },
            { status: 403 }
          );
        }

        const [{ data: prof }, { data: existingSub }] = await Promise.all([
          supabaseAdmin
            .from("profiles")
            .select(
              "is_banned, deleted_at, trust_score, age_group, occupation, phone, location, onboarding_completed"
            )
            .eq("id", authedUserId)
            .maybeSingle(),
          supabaseAdmin
            .from("task_submissions")
            .select("id")
            .eq("user_id", authedUserId)
            .eq("task_id", taskId)
            .limit(1)
            .maybeSingle(),
        ]);

        if (!prof || prof.is_banned || prof.deleted_at) {
          return NextResponse.json(
            {
              passed: false,
              qualityScore: 0,
              fraudFlags: ["Бүртгэл хязгаарлагдсан"],
              trustPenalty: 0,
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
              passed: false,
              qualityScore: 0,
              fraudFlags: ["Бүртгэл дутуу"],
              trustPenalty: 0,
              reason: "Эхлээд бүртгэлийн мэдээллээ бүрэн бөглөнө үү.",
            },
            { status: 403 }
          );
        }
        if (Number(prof.trust_score ?? 100) < 60) {
          return NextResponse.json(
            {
              passed: false,
              qualityScore: 0,
              fraudFlags: ["Чанарын хязгаарлалт"],
              trustPenalty: 0,
              reason:
                "Чанарын хяналтын систем түр хязгаарлалт хийсэн тул судалгаа бөглөх эрх түр хаалттай байна.",
            },
            { status: 403 }
          );
        }
        if (existingSub) {
          return NextResponse.json(
            {
              passed: false,
              qualityScore: 0,
              fraudFlags: ["Давхар оролдлого"],
              trustPenalty: 0,
              reason: "Та энэ судалгааг аль хэдийн өгсөн байна.",
            },
            { status: 409 }
          );
        }

        const reqAge = String(taskRow.target_age_group ?? "all").trim();
        if (reqAge && reqAge !== "all") {
          const allowedAges = reqAge.split(",").map((s) => s.trim()).filter(Boolean);
          if (
            allowedAges.length > 0 &&
            !allowedAges.includes(String(prof.age_group ?? ""))
          ) {
            return NextResponse.json(
              {
                passed: false,
                qualityScore: 0,
                fraudFlags: ["Зорилтот насны бүлэгт таарахгүй"],
                trustPenalty: 0,
                reason: "Энэ судалгаа таны насны бүлэгт хамаарахгүй байна.",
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
            !allowedOccs.includes(String(prof.occupation ?? ""))
          ) {
            return NextResponse.json(
              {
                passed: false,
                qualityScore: 0,
                fraudFlags: ["Зорилтот ажил/сургалтын бүлэгт таарахгүй"],
                trustPenalty: 0,
                reason:
                  "Энэ судалгаа таны ажил / сургалтын ангилалд хамаарахгүй байна.",
              },
              { status: 403 }
            );
          }
        }
      }

      if (typeof taskRow.title === "string" && taskRow.title.trim()) {
        taskTitle = taskRow.title.trim().slice(0, 200);
      }
      questions = taskRow.questions as SurveyAuditQuestion[];
    }

    const answers = body.answers ?? {};
    // Derive optionIndices authoritatively on the server from DB questions (excluding trap questions) + answers
    const optionIndices: number[] = [];
    for (const q of questions) {
      const isTrap =
        Boolean(q.trapExpectedValue) || String(q.id ?? "").startsWith("trap_");
      if (
        q.type !== "single" ||
        isTrap ||
        !Array.isArray(q.options) ||
        q.options.length === 0
      ) {
        continue;
      }
      const picked = String(answers[q.id] ?? "").trim();
      if (!picked) continue;
      const idx = q.options.findIndex((opt) => String(opt).trim() === picked);
      if (idx >= 0) {
        optionIndices.push(idx);
      }
    }
    const questionTimingsSec = Array.isArray(body.questionTimingsSec)
      ? body.questionTimingsSec
          .map((n) => Number(n))
          .filter((n) => Number.isFinite(n) && n >= 0)
      : [];
    const rawDuration = Number(body.totalDurationSec);
    let totalDurationSec =
      Number.isFinite(rawDuration) && rawDuration >= 0
        ? Math.floor(rawDuration)
        : 0;

    // Require authoritative server survey session in live Supabase mode
    if (supabaseAdmin && authedUserId && UUID_RE.test(taskId)) {
      const { data: sessionRow } = await supabaseAdmin
        .from("survey_sessions")
        .select("started_at")
        .eq("user_id", authedUserId)
        .eq("task_id", taskId)
        .maybeSingle();
      if (!sessionRow?.started_at) {
        return NextResponse.json(
          {
            passed: false,
            qualityScore: 0,
            fraudFlags: ["Сесс олдсонгүй"],
            trustPenalty: 0,
            reason: "Судалгааны сесс олдсонгүй. Хуудсаа сэргээнэ үү.",
          },
          { status: 400 }
        );
      }
      const startedMs = new Date(String(sessionRow.started_at)).getTime();
      const serverElapsed = Number.isFinite(startedMs)
        ? Math.max(0, Math.floor((Date.now() - startedMs) / 1000))
        : 0;
      totalDurationSec = Math.min(totalDurationSec, serverElapsed);
    }

    const rawTabSwitch = Number(body.tabSwitchCount);
    const tabSwitchCount =
      Number.isFinite(rawTabSwitch) && rawTabSwitch >= 0
        ? Math.floor(rawTabSwitch)
        : 0;
    const rawPaste = Number(body.pasteAttempts);
    const pasteAttempts =
      Number.isFinite(rawPaste) && rawPaste >= 0 ? Math.floor(rawPaste) : 0;
    const rawStrikes = Number(body.warningStrikes);
    const warningStrikes =
      Number.isFinite(rawStrikes) && rawStrikes >= 0
        ? Math.round(rawStrikes)
        : 0;
    const honeypot = String(body.honeypot ?? "");

    if (questions.length === 0) {
      return NextResponse.json(
        {
          passed: false,
          qualityScore: 0,
          fraudFlags: ["Буруу судалгааны хүсэлт"],
          trustPenalty: 0,
          reason: "Асуултын мэдээлэл дутуу байна.",
        },
        { status: 400 }
      );
    }

    const buildPreCheckResponse = (code: string) => {
      const message =
        code === "ONBOARDING_REQUIRED"
          ? "Эхлээд бүртгэлийн мэдээллээ бүрэн бөглөнө үү."
          : code === "OWN_CAMPAIGN"
            ? "Өөрийн захиалсан судалгаа эсвэл даалгаврыг өөрөө бөглөх боломжгүй."
            : code === "TRUST_RESTRICTED"
              ? "Чанарын хяналтын систем түр хязгаарлалт хийсэн тул судалгаа бөглөх эрх түр хаалттай байна."
              : code === "TASK_UNAVAILABLE"
                ? "Энэ судалгаа хаагдсан эсвэл оролцогчдын хязгаар дүүрсэн байна."
                : code === "ALREADY_SUBMITTED"
                  ? "Та энэ судалгааг аль хэдийн өгсөн байна."
                  : "Хэрэглэгчийн бүртгэл хязгаарлагдсан байна.";
      const status =
        code === "ALREADY_SUBMITTED"
          ? 409
          : code === "TASK_UNAVAILABLE"
            ? 400
            : 403;
      return NextResponse.json(
        {
          passed: false,
          qualityScore: 0,
          fraudFlags: [code],
          trustPenalty: 0,
          reason: message,
          serverCredited: false,
          pointsEarned: 0,
          rankBonus: 0,
        },
        { status }
      );
    };

    const PRE_CHECK_REASONS = new Set([
      "OWN_CAMPAIGN",
      "TRUST_RESTRICTED",
      "TASK_UNAVAILABLE",
      "USER_NOT_FOUND",
      "ALREADY_SUBMITTED",
      "ONBOARDING_REQUIRED",
    ]);

    const recordFailure = async (
      flags: string[],
      penalty: number,
      reasonText: string
    ) => {
      if (supabaseAdmin && authedUserId && UUID_RE.test(taskId)) {
        const { data: failRpcRes, error: failRpcErr } = await supabaseAdmin.rpc(
          "complete_verified_survey",
          {
            p_user_id: authedUserId,
            p_task_id: taskId,
            p_passed: false,
            p_duration_sec: totalDurationSec,
            p_quality_score: 0,
            p_fraud_flags: flags,
            p_trust_penalty: penalty,
            p_reason: reasonText,
            p_device_hash: String(body.deviceHash ?? "").slice(0, 64),
            p_answers: answers,
          }
        );
        if (failRpcErr) {
          const errMsg = String(failRpcErr.message ?? "");
          const isDupUser = errMsg.includes("task_id_user_id");
          const isDupDevice =
            !isDupUser &&
            (failRpcErr.code === "23505" ||
              errMsg.includes("idx_unique_task_device"));
          if (isDupUser || isDupDevice) {
            return NextResponse.json(
              {
                passed: false,
                qualityScore: 0,
                fraudFlags: [isDupUser ? "Давхар оролдлого" : "Төхөөрөмж давхцсан"],
                trustPenalty: 0,
                reason: isDupUser
                  ? "Та энэ судалгааг аль хэдийн өгсөн байна."
                  : "Энэ төхөөрөмжөөс уг судалгааг өмнө нь бөглөсөн байна.",
                serverCredited: false,
                pointsEarned: 0,
                rankBonus: 0,
              },
              { status: 409 }
            );
          }
          return NextResponse.json(
            {
              passed: false,
              qualityScore: 0,
              fraudFlags: ["Серверийн алдаа"],
              trustPenalty: 0,
              reason: "Сервер дээр хариулт бүртгэж чадсангүй. Дахин оролдоно уу.",
              serverCredited: false,
              pointsEarned: 0,
              rankBonus: 0,
            },
            { status: 500 }
          );
        } else {
          const rReason =
            failRpcRes && typeof failRpcRes === "object"
              ? (failRpcRes as { reason?: string }).reason
              : undefined;
          if (rReason && PRE_CHECK_REASONS.has(rReason)) {
            return buildPreCheckResponse(rReason);
          }
          if (!rReason) {
            await supabaseAdmin
              .from("survey_sessions")
              .update({ completed_at: new Date().toISOString() })
              .eq("user_id", authedUserId)
              .eq("task_id", taskId);
          }
        }
      }
      return NextResponse.json({
        passed: false,
        qualityScore: 0,
        fraudFlags: flags,
        trustPenalty: penalty,
        reason: reasonText,
        serverCredited: false,
        pointsEarned: 0,
        rankBonus: 0,
      });
    };

    // 1. Honeypot Bot Trap
    if (honeypot.trim().length > 0) {
      return await recordFailure(
        ["Бот урхинд орсон"],
        30,
        "Автомат бөглөгч буюу бот сэжиглэгдсэн тул судалгаа хүчингүй боллоо."
      );
    }

    // 1.5 Explicit 2-Warning Strike Escalation Check
    if (warningStrikes >= 3) {
      return await recordFailure(
        ["2 удаагийн анхааруулгыг үл хэрэгссэн"],
        20,
        "Та 2 удаагийн анхааруулгыг үл хэрэгсэн хариулсан тул оноо хүчингүй боллоо."
      );
    }

    // 1.75 Validate all non-trap single-choice answers BEFORE external Proxycheck/AI calls
    for (const q of questions) {
      if (
        q.type === "single" &&
        !q.trapExpectedValue &&
        Array.isArray(q.options) &&
        q.options.length > 0
      ) {
        const picked = String(answers[q.id] ?? "").trim();
        const trimmedOptions = q.options.map((opt) => String(opt).trim());
        if (!picked || !trimmedOptions.includes(picked)) {
          return NextResponse.json(
            {
              passed: false,
              qualityScore: 0,
              fraudFlags: ["Буруу эсвэл дутуу хариулт"],
              trustPenalty: 0,
              reason: "Бүх сонголттой асуултад хүчинтэй хувилбар сонгож хариулна уу.",
            },
            { status: 400 }
          );
        }
      }
    }

    const fraudFlags: string[] = [];
    let qualityScore = 100;
    let trustPenalty = 0;

    // 2. Geo / VPN Check (trust Vercel IP country; only trust CF headers if explicitly behind Cloudflare)
    const trustedCountry = (
      process.env.TRUST_CLOUDFLARE_HEADERS === "true"
        ? req.headers.get("cf-ipcountry") ?? ""
        : req.headers.get("x-vercel-ip-country") ?? ""
    ).toUpperCase();

    if (trustedCountry && trustedCountry !== "MN" && trustedCountry !== "XX") {
      fraudFlags.push("Монголоос бусад IP / VPN илэрлээ");
      trustPenalty = Math.max(trustPenalty, 25);
      qualityScore -= 60;
    }

    const proxyKey = process.env.PROXYCHECK_API_KEY;
    const clientIp = getClientIp(req);

    if (proxyKey && isPublicIp(clientIp)) {
      try {
        const pResp = await fetch(
          `https://proxycheck.io/v2/${encodeURIComponent(clientIp)}?key=${encodeURIComponent(proxyKey)}&vpn=1`,
          { cache: "no-store", signal: AbortSignal.timeout(5_000) }
        );
        if (pResp.ok) {
          const pData = (await pResp.json()) as Record<
            string,
            { proxy?: string }
          >;
          if (pData[clientIp]?.proxy === "yes") {
            fraudFlags.push("VPN / Proxy IP илэрлээ");
            trustPenalty = Math.max(trustPenalty, 25);
            qualityScore -= 60;
          }
        }
      } catch {
        // Ignore transient proxycheck errors
      }
    }

    // 3. Server-Side Attention Trap & Correct Answer Verification (now persists failure in DB!)
    for (const q of questions) {
      const trimmedUserAnswer =
        answers[q.id] !== undefined ? String(answers[q.id]).trim() : undefined;
      if (
        q.trapExpectedValue &&
        trimmedUserAnswer !== undefined &&
        trimmedUserAnswer !== String(q.trapExpectedValue).trim()
      ) {
        return await recordFailure(
          ["Анхаарал шалгах асуултад унасан"],
          20,
          "Анхаарал шалгах хяналтын асуултад буруу хариулсан тул оноо олгогдсонгүй."
        );
      }
      if (q.trapExpectedValue && trimmedUserAnswer === undefined) {
        return await recordFailure(
          ["Анхаарал шалгах асуултыг алгассан"],
          20,
          "Хяналтын асуултыг алгассан тул судалгаа хүчингүй боллоо."
        );
      }
      const accepted = (
        Array.isArray(q.correctAnswers) && q.correctAnswers.length > 0
          ? q.correctAnswers
          : q.correctAnswer
            ? [q.correctAnswer]
            : []
      )
        .map((val) => String(val ?? "").trim())
        .filter(Boolean);
      if (
        accepted.length > 0 &&
        (!trimmedUserAnswer || !accepted.includes(trimmedUserAnswer))
      ) {
        return await recordFailure(
          ["Зөв хариулттай асуултад буруу хариулсан"],
          0,
          "Зөв хариулттай асуултад буруу хариулсан тул оноо олгогдсонгүй."
        );
      }
    }

    // 4. Minimum Total & Per-Question Speeding Check
    const minTotalSec = questions.length * 3;
    const fastAnswersCount = questionTimingsSec.filter((sec) => sec < 2).length;
    if (totalDurationSec < minTotalSec || fastAnswersCount > 1) {
      fraudFlags.push("Хэт хурдан дарсан (Speeding)");
      trustPenalty = Math.max(trustPenalty, 15);
      qualityScore -= 45;
    }

    // 5. Straight-Lining Pattern Detection
    const avgOptionTiming =
      questionTimingsSec.length > 0
        ? questionTimingsSec.reduce((a, b) => a + b, 0) /
          questionTimingsSec.length
        : totalDurationSec / Math.max(1, questions.length);

    if (
      optionIndices.length >= 5 &&
      new Set(optionIndices).size === 1 &&
      (avgOptionTiming <= 5.5 || fastAnswersCount >= 2)
    ) {
      fraudFlags.push("Нэг байрлал дараалан дарсан");
      trustPenalty = Math.max(trustPenalty, 15);
      qualityScore -= 40;
    }

    // 6. Paste & Tab-Switch Telemetry Scoring
    if (pasteAttempts >= 3) {
      fraudFlags.push("Хуулж буулгах оролдлого хэт олон");
      trustPenalty = Math.max(trustPenalty, 15);
      qualityScore -= 35;
    }
    if (tabSwitchCount >= 4) {
      fraudFlags.push("Судалгааны явцад таб олон сольсон");
      qualityScore -= 15;
    }

    // 7. Open-Ended Text Presence & Quality Check
    for (const q of questions) {
      if (q.type === "text") {
        const text = String(answers[q.id] ?? "").trim();
        const words = text.split(/\s+/).filter(Boolean);
        if (text.length < 20 || words.length < 4 || /(.)\1{4,}/i.test(text)) {
          fraudFlags.push("Нээлттэй асуултын хариулт шаардлага хангаагүй");
          trustPenalty = Math.max(trustPenalty, 15);
          qualityScore -= 40;
          break;
        }
      }
    }

    // 8. Holistic Security & Semantic Quality Audit (internal only — engine/model stripped before returning!)
    const aiAudit = await auditSurveyWithGemini({
      taskTitle,
      questions,
      answers,
      telemetry: {
        totalDurationSec,
        questionTimingsSec,
        tabSwitchCount,
        pasteAttempts,
        optionIndices,
      },
    });

    for (const flag of aiAudit.flags) {
      if (flag && !fraudFlags.includes(flag)) {
        fraudFlags.push(flag);
      }
    }

    qualityScore = Math.max(
      0,
      Math.min(100, Math.round(Math.min(qualityScore, aiAudit.overallQualityScore)))
    );

    if (!aiAudit.passed) {
      trustPenalty = Math.max(trustPenalty, aiAudit.trustPenalty || 15);
    }

    const passed = qualityScore >= 60 && trustPenalty === 0 && aiAudit.passed;
    const finalPenalty = passed ? 0 : Math.max(15, trustPenalty);
    const reason = passed
      ? aiAudit.feedbackMn || "Бүх чанарын шалгуурыг амжилттай давлаа."
      : !aiAudit.passed && aiAudit.feedbackMn
        ? aiAudit.feedbackMn
        : `Чанарын шалгалтад тэнцсэнгүй (${fraudFlags.join(", ")}).`;

    let serverCredited = false;
    let pointsEarned = 0;
    let rankBonus = 0;

    if (supabaseAdmin && authedUserId && UUID_RE.test(taskId)) {
      const { data: rpcRes, error: rpcErr } = await supabaseAdmin.rpc(
        "complete_verified_survey",
        {
          p_user_id: authedUserId,
          p_task_id: taskId,
          p_passed: passed,
          p_duration_sec: totalDurationSec,
          p_quality_score: qualityScore,
          p_fraud_flags: fraudFlags,
          p_trust_penalty: finalPenalty,
          p_reason: reason,
          p_device_hash: String(body.deviceHash ?? "").slice(0, 64),
          p_answers: answers,
        }
      );
      if (rpcErr) {
        const errMsg = String(rpcErr.message ?? "");
        const isDuplicateUser = errMsg.includes("task_id_user_id");
        const isDuplicateDevice =
          !isDuplicateUser &&
          (rpcErr.code === "23505" || errMsg.includes("idx_unique_task_device"));
        if (isDuplicateUser || isDuplicateDevice) {
          return NextResponse.json(
            {
              passed: false,
              qualityScore: 0,
              fraudFlags: [
                isDuplicateUser ? "Давхар оролдлого" : "Төхөөрөмж давхцсан",
              ],
              trustPenalty: 0,
              reason: isDuplicateUser
                ? "Та энэ судалгааг аль хэдийн өгсөн байна."
                : "Энэ төхөөрөмжөөс уг судалгааг өмнө нь бөглөсөн байна.",
              serverCredited: false,
              pointsEarned: 0,
              rankBonus: 0,
            },
            { status: 409 }
          );
        }
        return NextResponse.json(
          {
            passed: false,
            qualityScore,
            fraudFlags,
            trustPenalty: 0,
            reason: "Сервер дээр хариулт бүртгэж чадсангүй. Дахин оролдоно уу.",
            serverCredited: false,
            pointsEarned: 0,
            rankBonus: 0,
          },
          { status: 500 }
        );
      }
      let shouldMarkCompleted = !passed;
      if (rpcRes && typeof rpcRes === "object") {
        const r = rpcRes as {
          ok?: boolean;
          points_earned?: number;
          rank_bonus?: number;
          reason?: string;
        };
        if (r.reason && PRE_CHECK_REASONS.has(r.reason)) {
          return buildPreCheckResponse(r.reason);
        }
        serverCredited = Boolean(r.ok);
        pointsEarned = Number(r.points_earned ?? 0);
        rankBonus = Number(r.rank_bonus ?? 0);
        shouldMarkCompleted = Boolean(r.ok) || !passed;
      }

      if (shouldMarkCompleted) {
        await supabaseAdmin
          .from("survey_sessions")
          .update({ completed_at: new Date().toISOString() })
          .eq("user_id", authedUserId)
          .eq("task_id", taskId);
      }

      if (passed && !serverCredited) {
        return NextResponse.json(
          {
            passed: false,
            qualityScore,
            fraudFlags,
            trustPenalty: 0,
            reason: "Сервер дээр оноо бүртгэж чадсангүй. Дахин оролдоно уу.",
            serverCredited: false,
            pointsEarned: 0,
            rankBonus: 0,
          },
          { status: 409 }
        );
      }
    }

    return NextResponse.json({
      passed,
      qualityScore,
      fraudFlags,
      trustPenalty: finalPenalty,
      reason,
      serverCredited,
      pointsEarned,
      rankBonus,
      aiAudit: sanitizePublicAudit(aiAudit as unknown as Record<string, unknown>),
    });
  } catch {
    return NextResponse.json(
      {
        passed: false,
        qualityScore: 0,
        fraudFlags: ["Хүсэлтийн алдаа"],
        trustPenalty: 0,
        reason: "Судалгааны шалгалт хийхэд алдаа гарлаа.",
      },
      { status: 400 }
    );
  }
}
