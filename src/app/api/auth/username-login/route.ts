import { NextResponse } from "next/server";
import {
  checkRateLimitDistributed,
  getClientIp,
  guardBrowserApiAsync,
  isRateBucketBlockedDistributed,
  readJsonWithLimit,
} from "@/lib/security";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { createSupabaseServerAuthClient } from "@/lib/supabase/serverAuth";

const USERNAME_RE = /^[a-z0-9_.-]{3,24}$/;

export async function POST(req: Request) {
  const blocked = await guardBrowserApiAsync(req, {
    scope: "username-login",
    limit: 15,
    windowMs: 60_000,
    maxBytes: 4_096,
  });
  if (blocked) return blocked;

  const parsed = await readJsonWithLimit<{
    identifier?: string;
    password?: string;
  }>(req, 4_096);
  if (!parsed.ok) {
    return NextResponse.json(
      { ok: false, error: parsed.error },
      { status: parsed.status }
    );
  }

  const cleanUsername = String(parsed.data.identifier ?? "")
    .trim()
    .toLowerCase();
  const password = String(parsed.data.password ?? "");

  if (!USERNAME_RE.test(cleanUsername) || !password) {
    return NextResponse.json(
      { ok: false, error: "Нэвтрэх нэр эсвэл нууц үг буруу байна." },
      { status: 401 }
    );
  }

  const ip = getClientIp(req);
  const lockKey = `login-user:${cleanUsername}:${ip}`;
  const globalLockKey = `login-user-global:${cleanUsername}`;
  const [userLock, globalLock] = await Promise.all([
    isRateBucketBlockedDistributed(lockKey, 8, 15 * 60_000),
    isRateBucketBlockedDistributed(globalLockKey, 40, 15 * 60_000),
  ]);
  if (userLock.blocked || globalLock.blocked) {
    const retryAfter = Math.max(
      userLock.retryAfterSec,
      globalLock.retryAfterSec
    );
    return NextResponse.json(
      {
        ok: false,
        error: "Буруу оролдлого олон болсон тул түр хүлээгээд дахин оролдоно уу.",
      },
      { status: 429, headers: { "Retry-After": String(retryAfter) } }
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

  const { data: profile } = await supabaseAdmin
    .from("profiles")
    .select("email, is_banned, deleted_at")
    .eq("username", cleanUsername)
    .maybeSingle();

  const email = profile?.email ? String(profile.email).trim() : "";

  // Perform signInWithPassword against a dummy address when username isn't found
  // so response latency matches real password failures (defeats timing & ban enumeration).
  const { error } = await supabaseAuth.auth.signInWithPassword({
    email: email || "nonexistent-timing-pad@invalid.local",
    password,
  });

  if (!email || error) {
    if (
      email &&
      !profile?.is_banned &&
      !profile?.deleted_at &&
      error &&
      /email\s+not\s+confirmed/i.test(String(error.message ?? ""))
    ) {
      return NextResponse.json(
        {
          ok: false,
          code: "EMAIL_NOT_CONFIRMED",
          error:
            "И-мэйл хаягаа баталгаажуулсны дараа нэвтэрнэ үү (бүртгүүлсэн и-мэйл хайрцгаа шалгана уу).",
        },
        { status: 403 }
      );
    }
    await Promise.all([
      checkRateLimitDistributed(lockKey, 8, 15 * 60_000),
      checkRateLimitDistributed(globalLockKey, 40, 15 * 60_000),
    ]);
    return NextResponse.json(
      { ok: false, error: "Нэвтрэх нэр эсвэл нууц үг буруу байна." },
      { status: 401 }
    );
  }

  if (profile?.is_banned || profile?.deleted_at) {
    await supabaseAuth.auth.signOut().catch(() => {});
    return NextResponse.json(
      { ok: false, error: "Таны бүртгэл түр хязгаарлагдсан байна." },
      { status: 403 }
    );
  }

  return NextResponse.json({ ok: true });
}
