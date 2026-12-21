import crypto from "node:crypto";
import { NextResponse } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { canonicalizeEmail } from "@/lib/localAuth";
import { setRecoveryGateCookie } from "@/lib/recoveryGate";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { createSupabaseServerAuthClient } from "@/lib/supabase/serverAuth";
import { sanitizeSafeHref } from "@/lib/url";

function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function jwtHasRecoveryAmr(accessToken?: string | null): boolean {
  if (!accessToken) return false;
  const parts = accessToken.split(".");
  if (parts.length < 2) return false;
  try {
    const jsonStr = Buffer.from(parts[1], "base64url").toString("utf8");
    const payload = JSON.parse(jsonStr) as {
      amr?: Array<string | { method?: string }>;
    };
    if (!Array.isArray(payload?.amr)) return false;
    return payload.amr.some((entry) =>
      typeof entry === "string"
        ? entry === "recovery"
        : Boolean(entry && typeof entry === "object" && entry.method === "recovery")
    );
  } catch {
    return false;
  }
}

const VALID_OTP_TYPES = new Set<EmailOtpType>([
  "signup",
  "recovery",
  "email",
  "magiclink",
  "email_change",
  "invite",
]);

function mapAuthErrorToMongolian(raw: string): string {
  const lower = raw.toLowerCase();
  if (lower.includes("access_denied") || lower.includes("cancel")) {
    return "Google нэвтрэлт цуцлагдлаа.";
  }
  if (lower.includes("provider is not enabled") || lower.includes("unsupported provider")) {
    return "Google нэвтрэлт одоогоор идэвхжээгүй байна (Supabase Google Provider тохиргоо хүлээгдэж байна).";
  }
  if (lower.includes("expired") || lower.includes("invalid")) {
    return "Баталгаажуулах холбоосын хугацаа дууссан эсвэл хүчингүй байна. Дахин хүсэлт илгээнэ үү.";
  }
  return "Баталгаажуулалт амжилтгүй боллоо. Дахин оролдоно уу.";
}

export async function GET(req: Request) {
  const requestUrl = new URL(req.url);
  const code = requestUrl.searchParams.get("code");
  const tokenHash = requestUrl.searchParams.get("token_hash");
  const typeParam = (requestUrl.searchParams.get("type") ?? "").trim() as EmailOtpType;
  const authError =
    requestUrl.searchParams.get("error_description") ??
    requestUrl.searchParams.get("error") ??
    "";

  const nextParam = requestUrl.searchParams.get("next");
  const defaultNext = typeParam === "recovery" ? "/auth?mode=reset" : "/";
  const safeNextRaw = sanitizeSafeHref(nextParam ?? defaultNext);
  const safeNext =
    safeNextRaw && safeNextRaw.startsWith("/") && !safeNextRaw.startsWith("//")
      ? safeNextRaw
      : defaultNext;

  if (authError) {
    const errUrl = new URL("/auth", requestUrl.origin);
    errUrl.searchParams.set("auth_error", mapAuthErrorToMongolian(authError));
    return NextResponse.redirect(errUrl);
  }

  const supabase = await createSupabaseServerAuthClient();
  const supabaseAdmin = createSupabaseAdminClient();
  let isRecoveryFlow = false;

  if (supabase) {
    let authed = false;
    if (tokenHash && VALID_OTP_TYPES.has(typeParam)) {
      const { error } = await supabase.auth.verifyOtp({
        type: typeParam,
        token_hash: tokenHash,
      });
      if (error) {
        const errUrl = new URL("/auth", requestUrl.origin);
        errUrl.searchParams.set(
          "auth_error",
          mapAuthErrorToMongolian(error.message)
        );
        return NextResponse.redirect(errUrl);
      }
      authed = true;
      isRecoveryFlow = typeParam === "recovery";
    } else if (code) {
      const { data: exchangeData, error } =
        await supabase.auth.exchangeCodeForSession(code);
      if (error) {
        const errUrl = new URL("/auth", requestUrl.origin);
        errUrl.searchParams.set(
          "auth_error",
          mapAuthErrorToMongolian(error.message)
        );
        return NextResponse.redirect(errUrl);
      }
      authed = true;
      isRecoveryFlow = jwtHasRecoveryAmr(exchangeData?.session?.access_token);
    }

    if (authed) {
      const { data: userData } = await supabase.auth.getUser();
      const authUser = userData?.user;
      if (authUser) {
        const authEmail = String(authUser.email ?? "").trim().toLowerCase();
        const canonicalEmail = authEmail ? canonicalizeEmail(authEmail) : "";

        // Sync confirmed auth email into profiles (defeats email-change desync)
        if (
          supabaseAdmin &&
          authEmail &&
          !authEmail.endsWith("@deleted.candyxen.local")
        ) {
          const { data: curProf } = await supabaseAdmin
            .from("profiles")
            .select("email, email_canonical, onboarding_completed, age_group, occupation, location, phone")
            .eq("id", authUser.id)
            .maybeSingle();

          const dbCompleted = Boolean(
            curProf?.onboarding_completed === true ||
              (curProf?.phone &&
                curProf?.age_group &&
                curProf?.occupation &&
                curProf?.location)
          );

          // Block deleted-email tombstone re-registration via Google OAuth
          if (!isRecoveryFlow && !dbCompleted && canonicalEmail) {
            const { data: tombstone } = await supabaseAdmin
              .from("deleted_identity_hashes")
              .select("kind")
              .eq("kind", "email")
              .eq("value_hash", sha256Hex(canonicalEmail))
              .limit(1);
            if ((tombstone?.length ?? 0) > 0) {
              await supabase.auth.signOut().catch(() => {});
              await supabaseAdmin.auth.admin.deleteUser(authUser.id).catch(() => {});
              const errUrl = new URL("/auth", requestUrl.origin);
              errUrl.searchParams.set(
                "auth_error",
                "Энэ и-мэйл хаяг өмнө нь устгагдсан бүртгэлд ашиглагдсан тул дахин бүртгүүлэх боломжгүй."
              );
              return NextResponse.redirect(errUrl);
            }
          }

          if (
            curProf &&
            (curProf.email !== authEmail ||
              curProf.email_canonical !== canonicalEmail)
          ) {
            await supabaseAdmin
              .from("profiles")
              .update({
                email: authEmail,
                email_canonical: canonicalEmail,
              })
              .eq("id", authUser.id);
          }

          // First-time OAuth users must finish server-tracked onboarding
          if (!isRecoveryFlow && code && !dbCompleted) {
            return NextResponse.redirect(
              new URL("/auth?mode=onboarding", requestUrl.origin)
            );
          }
        }

        if (isRecoveryFlow) {
          const res = NextResponse.redirect(
            new URL("/auth?mode=reset", requestUrl.origin)
          );
          setRecoveryGateCookie(res, authUser.id);
          return res;
        }
      }
    }
  }

  const finalNext =
    !isRecoveryFlow && safeNext.includes("mode=reset") ? "/" : safeNext;
  return NextResponse.redirect(new URL(finalNext, requestUrl.origin));
}
