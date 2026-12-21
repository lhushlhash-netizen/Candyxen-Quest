import { NextResponse } from "next/server";
import { SITE_URL } from "@/lib/config";
import { canonicalizeEmail, isValidEmail } from "@/lib/localAuth";
import {
  checkRateLimitDistributed,
  getClientIp,
  guardBrowserApiAsync,
  readJsonWithLimit,
} from "@/lib/security";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { createSupabaseServerAuthClient } from "@/lib/supabase/serverAuth";
import { hasValidTurnstileSession } from "@/lib/turnstileSession";

async function verifyTurnstileToken(
  req: Request,
  token: string
): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret) return true;
  if (hasValidTurnstileSession(req)) return true;
  if (!token || token === "session_verified") return false;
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
    return Boolean(outcome.success);
  } catch {
    return false;
  }
}

export async function POST(req: Request) {
  const blocked = await guardBrowserApiAsync(req, {
    scope: "resend-verification",
    limit: 5,
    windowMs: 60_000,
    maxBytes: 4_096,
  });
  if (blocked) return blocked;

  const parsed = await readJsonWithLimit<{
    email?: string;
    turnstileToken?: string;
  }>(req, 4_096);
  if (!parsed.ok) {
    return NextResponse.json(
      { ok: false, error: parsed.error },
      { status: parsed.status }
    );
  }

  const turnstileOk = await verifyTurnstileToken(
    req,
    String(parsed.data.turnstileToken ?? "").trim()
  );
  if (!turnstileOk) {
    return NextResponse.json(
      {
        ok: false,
        error: "Аюулгүй байдлын баталгаажуулалт амжилтгүй боллоо.",
      },
      { status: 403 }
    );
  }

  const email = String(parsed.data.email ?? "").trim().toLowerCase();
  if (!isValidEmail(email)) {
    return NextResponse.json(
      { ok: false, error: "Зөв и-мэйл хаяг оруулна уу." },
      { status: 400 }
    );
  }

  const ip = getClientIp(req);
  const perEmailRl = await checkRateLimitDistributed(
    `resend-email:${email}:${ip}`,
    3,
    10 * 60_000
  );
  if (!perEmailRl.allowed) {
    return NextResponse.json(
      {
        ok: false,
        error: `Дахин илгээхийн өмнө ${perEmailRl.retryAfterSec} секунд хүлээнэ үү.`,
      },
      { status: 429, headers: { "Retry-After": String(perEmailRl.retryAfterSec) } }
    );
  }

  const supabase = await createSupabaseServerAuthClient();
  const supabaseAdmin = createSupabaseAdminClient();
  if (!supabase) {
    return NextResponse.json(
      { ok: false, error: "Имэйл илгээх үйлчилгээ түр ажиллахгүй байна." },
      { status: 503 }
    );
  }

  let targetEmail = email;
  if (supabaseAdmin) {
    const canonical = canonicalizeEmail(email);
    const { data: byCanonical } = await supabaseAdmin
      .from("profiles")
      .select("email, is_banned, deleted_at")
      .eq("email_canonical", canonical)
      .is("deleted_at", null)
      .limit(1)
      .maybeSingle();

    let prof = byCanonical;
    if (!prof) {
      const { data: byExact } = await supabaseAdmin
        .from("profiles")
        .select("email, is_banned, deleted_at")
        .ilike("email", email.replace(/[\\%_]/g, "\\$&"))
        .is("deleted_at", null)
        .limit(1)
        .maybeSingle();
      prof = byExact;
    }

    if (!prof?.email) {
      return NextResponse.json(
        { ok: false, error: "Энэ и-мэйл хаяг бүртгэлгүй байна." },
        { status: 404 }
      );
    }
    if (prof.is_banned) {
      return NextResponse.json(
        { ok: false, error: "Энэ бүртгэл хязгаарлагдсан байна." },
        { status: 403 }
      );
    }
    targetEmail = String(prof.email).trim().toLowerCase();
  }

  const origin = SITE_URL.replace(/\/+$/, "");

  const { error: resendErr } = await supabase.auth.resend({
    type: "signup",
    email: targetEmail,
    options: {
      emailRedirectTo: `${origin}/auth/callback`,
    },
  });

  if (resendErr) {
    const status = resendErr.status === 429 ? 429 : 500;
    return NextResponse.json(
      {
        ok: false,
        error:
          status === 429
            ? "Хэт олон хүсэлт илгээсэн байна. Түр хүлээгээд дахин оролдоно уу."
            : "Баталгаажуулах холбоос илгээхэд алдаа гарлаа. Дахин оролдоно уу.",
      },
      { status }
    );
  }

  return NextResponse.json({
    ok: true,
    message: "Баталгаажуулах холбоос таны и-мэйл хаяг руу дахин илгээгдлээ.",
  });
}
