import { NextResponse } from "next/server";
import { SITE_URL } from "@/lib/config";
import { canonicalizeEmail, isValidEmail } from "@/lib/localAuth";
import {
  getClientIp,
  guardBrowserApiAsync,
  readJsonWithLimit,
} from "@/lib/security";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { createSupabaseServerAuthClient } from "@/lib/supabase/serverAuth";
import { hasValidTurnstileSession } from "@/lib/turnstileSession";

function escapeLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, "\\$&");
}

export async function POST(req: Request) {
  const blocked = await guardBrowserApiAsync(req, {
    scope: "auth-forgot",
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

  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (secret && !hasValidTurnstileSession(req)) {
    const token = String(parsed.data.turnstileToken ?? "").trim();
    if (!token || token === "session_verified") {
      return NextResponse.json(
        { ok: false, error: "Аюулгүй байдлын шалгалт амжилтгүй боллоо." },
        { status: 403 }
      );
    }
    const formData = new FormData();
    formData.append("secret", secret);
    formData.append("response", token);
    formData.append("remoteip", getClientIp(req));
    const resp = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      { method: "POST", signal: AbortSignal.timeout(8_000), body: formData }
    ).catch(() => null);
    const outcome = (await resp?.json().catch(() => ({}))) as {
      success?: boolean;
    };
    if (!outcome?.success) {
      return NextResponse.json(
        { ok: false, error: "Аюулгүй байдлын шалгалт амжилтгүй боллоо." },
        { status: 403 }
      );
    }
  }

  const cleanEmail = String(parsed.data.email ?? "").trim().toLowerCase();
  if (!isValidEmail(cleanEmail)) {
    return NextResponse.json(
      { ok: false, error: "Зөв и-мэйл хаяг оруулна уу." },
      { status: 400 }
    );
  }

  const supabaseAuth = await createSupabaseServerAuthClient();
  const supabaseAdmin = createSupabaseAdminClient();
  if (!supabaseAuth) {
    return NextResponse.json(
      { ok: false, error: "Серверийн тохиргоо дутуу байна." },
      { status: 503 }
    );
  }

  let targetEmail = cleanEmail;
  if (supabaseAdmin) {
    const canonical = canonicalizeEmail(cleanEmail);
    let profile: {
      id: string;
      email: string | null;
      is_banned: boolean;
      deleted_at: string | null;
    } | null = null;

    const { data: byCanonical } = await supabaseAdmin
      .from("profiles")
      .select("id, email, is_banned, deleted_at")
      .eq("email_canonical", canonical)
      .is("deleted_at", null)
      .limit(1)
      .maybeSingle();

    if (byCanonical) {
      profile = byCanonical;
    } else {
      const { data: byExact } = await supabaseAdmin
        .from("profiles")
        .select("id, email, is_banned, deleted_at")
        .ilike("email", escapeLikePattern(cleanEmail))
        .is("deleted_at", null)
        .limit(1)
        .maybeSingle();
      profile = byExact;
    }

    if (!profile?.email) {
      return NextResponse.json(
        { ok: false, error: "Энэ и-мэйл хаяг бүртгэлгүй байна." },
        { status: 404 }
      );
    }
    if (profile.is_banned) {
      return NextResponse.json(
        { ok: false, error: "Энэ бүртгэл хязгаарлагдсан байна." },
        { status: 403 }
      );
    }
    targetEmail = String(profile.email).trim().toLowerCase();
  }

  const { error: resetErr } = await supabaseAuth.auth.resetPasswordForEmail(
    targetEmail,
    {
      redirectTo: `${SITE_URL.replace(/\/+$/, "")}/auth/callback?next=${encodeURIComponent("/auth?mode=reset")}`,
    }
  );
  if (resetErr) {
    const status = resetErr.status === 429 ? 429 : 500;
    return NextResponse.json(
      {
        ok: false,
        error:
          status === 429
            ? "Хэт олон хүсэлт илгээсэн байна. Түр хүлээгээд дахин оролдоно уу."
            : "Нууц үг сэргээх и-мэйл илгээхэд алдаа гарлаа. Дахин оролдоно уу.",
      },
      { status }
    );
  }

  return NextResponse.json({
    ok: true,
    message:
      "Нууц үг сэргээх холбоосыг таны и-мэйл хаяг руу илгээлээ. Имэйл хайрцгаа (мөн Spam хавтсаа) шалгана уу.",
  });
}
