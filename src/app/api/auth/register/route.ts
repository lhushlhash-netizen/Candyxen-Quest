import crypto from "node:crypto";
import { NextResponse } from "next/server";

function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}
import {
  canonicalizeEmail,
  isValidEmail,
  isValidMongolianPhone,
  isValidUsername,
  normalizePhone,
  normalizeUsername,
} from "@/lib/localAuth";
import {
  getClientIp,
  guardBrowserApiAsync,
  readJsonWithLimit,
} from "@/lib/security";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { createSupabaseServerAuthClient } from "@/lib/supabase/serverAuth";
import {
  TURNSTILE_SESSION_COOKIE,
  TURNSTILE_SESSION_TTL_SECONDS,
  createTurnstileSessionToken,
  hasValidTurnstileSession,
} from "@/lib/turnstileSession";

const SAFE_CODE_RE = /^[A-Z0-9_-]{4,24}$/;
const VALID_AGE_GROUPS = new Set(["13-17", "18-24", "25-34", "35+"]);
const VALID_OCCUPATIONS = new Set([
  "student_school",
  "student_uni",
  "employed",
  "other",
]);
const VALID_LOCATIONS = new Set(["ulaanbaatar", "province"]);

function escapeLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, "\\$&");
}

async function verifyTurnstileForRegister(
  req: Request,
  token: string
): Promise<{ ok: boolean; verifiedFreshToken: boolean }> {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret) {
    return { ok: true, verifiedFreshToken: false };
  }
  if (hasValidTurnstileSession(req)) {
    return { ok: true, verifiedFreshToken: false };
  }
  if (!token || token === "session_verified") {
    return { ok: false, verifiedFreshToken: false };
  }

  try {
    const formData = new FormData();
    formData.append("secret", secret);
    formData.append("response", token);
    formData.append("remoteip", getClientIp(req));

    const resp = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        signal: AbortSignal.timeout(8_000),
        body: formData,
      }
    );
    const outcome = (await resp.json().catch(() => ({}))) as {
      success?: boolean;
    };
    return {
      ok: Boolean(outcome.success),
      verifiedFreshToken: Boolean(outcome.success),
    };
  } catch {
    return { ok: false, verifiedFreshToken: false };
  }
}

export async function POST(req: Request) {
  const blocked = await guardBrowserApiAsync(req, {
    scope: "auth-register",
    limit: 10,
    windowMs: 60_000,
    maxBytes: 8_192,
  });
  if (blocked) return blocked;

  const parsed = await readJsonWithLimit<{
    username?: string;
    displayName?: string;
    email?: string;
    phone?: string;
    password?: string;
    ageGroup?: string;
    occupation?: string;
    location?: string;
    referralCode?: string;
    acceptedTerms?: boolean;
    turnstileToken?: string;
  }>(req, 8_192);
  if (!parsed.ok) {
    return NextResponse.json(
      { ok: false, error: parsed.error },
      { status: parsed.status }
    );
  }

  // Strict opt-in check: missing or non-true values are rejected
  if (parsed.data.acceptedTerms !== true) {
    return NextResponse.json(
      {
        ok: false,
        error: "Үйлчилгээний нөхцөл болон Нууцлалын бодлогыг зөвшөөрнө үү.",
      },
      { status: 400 }
    );
  }

  // Server-side Cloudflare Turnstile check (cookie OR live siteverify)
  const turnstileToken = String(parsed.data.turnstileToken ?? "").trim();
  const turnstileRes = await verifyTurnstileForRegister(req, turnstileToken);
  if (!turnstileRes.ok) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Аюулгүй байдлын баталгаажуулалт (Turnstile) амжилтгүй боллоо. Хуудсаа сэргээгээд дахин оролдоно уу.",
      },
      { status: 403 }
    );
  }

  const cleanUsername = normalizeUsername(String(parsed.data.username ?? ""));
  const cleanEmail = String(parsed.data.email ?? "").trim().toLowerCase();
  const cleanPhone = normalizePhone(String(parsed.data.phone ?? ""));
  const cleanName = (
    String(parsed.data.displayName ?? "").trim() || cleanUsername
  ).slice(0, 48);
  const password = String(parsed.data.password ?? "");
  const rawRef = String(parsed.data.referralCode ?? "")
    .trim()
    .toUpperCase();
  const finalRef = SAFE_CODE_RE.test(rawRef) ? rawRef : undefined;

  if (!isValidUsername(cleanUsername)) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Нэвтрэх нэр 3–24 тэмдэгттэй (a-z, 0-9, _, ., -) байх ёстой.",
      },
      { status: 400 }
    );
  }
  if (!isValidEmail(cleanEmail)) {
    return NextResponse.json(
      { ok: false, error: "Зөв и-мэйл хаяг оруулна уу." },
      { status: 400 }
    );
  }
  if (!isValidMongolianPhone(cleanPhone)) {
    return NextResponse.json(
      { ok: false, error: "Зөв 8 оронтой утасны дугаар оруулна уу." },
      { status: 400 }
    );
  }
  if (password.length < 8) {
    return NextResponse.json(
      {
        ok: false,
        error: "Нууц үг хамгийн багадаа 8 тэмдэгт байх ёстой.",
      },
      { status: 400 }
    );
  }

  const supabaseAdmin = createSupabaseAdminClient();
  const supabaseAuth = await createSupabaseServerAuthClient();
  if (!supabaseAdmin || !supabaseAuth) {
    return NextResponse.json(
      { ok: false, error: "Серверийн тохиргоо дутуу байна." },
      { status: 503 }
    );
  }

  const targetCanonical = canonicalizeEmail(cleanEmail);
  const emailHash = sha256Hex(targetCanonical);
  const phoneHash = sha256Hex(cleanPhone);

  const [usernameMatch, emailMatch, phoneMatch, tombstoneMatch] =
    await Promise.all([
      supabaseAdmin
        .from("profiles")
        .select("id")
        .ilike("username", escapeLikePattern(cleanUsername))
        .limit(1)
        .maybeSingle(),
      supabaseAdmin
        .from("profiles")
        .select("id")
        .eq("email_canonical", targetCanonical)
        .limit(1)
        .maybeSingle(),
      supabaseAdmin
        .from("profiles")
        .select("id")
        .eq("phone", cleanPhone)
        .limit(1)
        .maybeSingle(),
      supabaseAdmin
        .from("deleted_identity_hashes")
        .select("kind")
        .in("value_hash", [emailHash, phoneHash])
        .limit(1),
    ]);

  if (usernameMatch.data) {
    return NextResponse.json(
      { ok: false, error: "Энэ нэвтрэх нэр аль хэдийн бүртгэлтэй байна." },
      { status: 409 }
    );
  }

  if (emailMatch.data) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Энэ и-мэйл хаяг аль хэдийн бүртгэлтэй байна (1 хэрэглэгч 1 и-мэйл ашиглана).",
      },
      { status: 409 }
    );
  }

  if (phoneMatch.data) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Энэ утасны дугаар аль хэдийн бүртгэлтэй байна (1 утас = 1 бүртгэл).",
      },
      { status: 409 }
    );
  }

  if ((tombstoneMatch.data?.length ?? 0) > 0) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Энэ имэйл эсвэл утасны дугаар өмнө нь ашиглагдсан байна. Тусламж хэсэгт хандана уу.",
      },
      { status: 409 }
    );
  }

  const origin =
    process.env.NEXT_PUBLIC_SITE_URL?.trim() || "https://quest.candyxen.com";

  const { data, error } = await supabaseAuth.auth.signUp({
    email: cleanEmail,
    password,
    options: {
      emailRedirectTo: `${origin.replace(/\/+$/, "")}/auth/callback`,
      data: {
        username: cleanUsername,
        full_name: cleanName,
        phone: cleanPhone,
        age_group: VALID_AGE_GROUPS.has(String(parsed.data.ageGroup ?? ""))
          ? String(parsed.data.ageGroup)
          : "18-24",
        occupation: VALID_OCCUPATIONS.has(String(parsed.data.occupation ?? ""))
          ? String(parsed.data.occupation)
          : "student_uni",
        location: VALID_LOCATIONS.has(String(parsed.data.location ?? ""))
          ? String(parsed.data.location)
          : "ulaanbaatar",
        referred_by_code: finalRef,
        strict_identity: "true",
        terms_accepted_at: new Date().toISOString(),
        onboarding_completed: true,
      },
    },
  });

  if (error) {
    const msg = error.message.toLowerCase();
    if (msg.includes("username_taken")) {
      return NextResponse.json(
        { ok: false, error: "Энэ нэвтрэх нэр аль хэдийн бүртгэлтэй байна." },
        { status: 409 }
      );
    }
    if (msg.includes("already registered") || msg.includes("email_taken")) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Энэ и-мэйл хаяг аль хэдийн бүртгэлтэй байна (1 хэрэглэгч 1 и-мэйл ашиглана).",
        },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { ok: false, error: "Бүртгэл үүсгэхэд алдаа гарлаа." },
      { status: 400 }
    );
  }

  if (data.user?.id) {
    const isNewlyCreated = Array.isArray(data.user.identities)
      ? data.user.identities.length > 0
      : true;
    if (!isNewlyCreated) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Энэ и-мэйл хаяг аль хэдийн бүртгэлтэй байна (1 хэрэглэгч 1 и-мэйл ашиглана).",
        },
        { status: 409 }
      );
    }
    const { data: updatedProf, error: profUpdateErr } = await supabaseAdmin
      .from("profiles")
      .update({
        phone: cleanPhone,
        onboarding_completed: true,
        demographics_updated_at: new Date().toISOString(),
      })
      .eq("id", data.user.id)
      .select("id")
      .maybeSingle();

    if (profUpdateErr || !updatedProf) {
      await supabaseAdmin.auth.admin.deleteUser(data.user.id).catch(() => {});
      const errMsg = (profUpdateErr?.message ?? "").toLowerCase();
      const isPhoneConflict =
        profUpdateErr?.code === "23505" ||
        errMsg.includes("phone") ||
        errMsg.includes("duplicate");
      return NextResponse.json(
        {
          ok: false,
          error: isPhoneConflict
            ? "Энэ утасны дугаар аль хэдийн бүртгэлтэй байна (1 утас = 1 бүртгэл)."
            : "Бүртгэлийн мэдээлэл хадгалахад алдаа гарлаа. Дахин оролдоно уу.",
        },
        { status: isPhoneConflict ? 409 : 400 }
      );
    }
  }

  const res = NextResponse.json({
    ok: true,
    hasSession: Boolean(data.session),
  });

  if (turnstileRes.verifiedFreshToken) {
    const sessionToken = createTurnstileSessionToken(
      req.headers.get("user-agent") ?? ""
    );
    if (sessionToken) {
      res.cookies.set(TURNSTILE_SESSION_COOKIE, sessionToken, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: TURNSTILE_SESSION_TTL_SECONDS,
      });
    }
  }

  return res;
}
