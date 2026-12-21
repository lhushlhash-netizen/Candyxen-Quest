import { NextResponse } from "next/server";
import {
  ADMIN_COOKIE_NAME,
  ADMIN_SESSION_TTL_SECONDS,
  consumeAdminTotpAsync,
  createAdminSessionToken,
  getAdminAuditLogsAsync,
  getAdminEmail,
  getAdminPasswordHash,
  isAdminAuthConfigured,
  isAdminTotpEnabled,
  recordAdminAuditEventAsync,
  revokeAdminSessionFromRequestAsync,
  runDummyScrypt,
  verifyAdminPassword,
  verifyAdminRequest,
  verifyAdminRequestAsync,
} from "@/lib/adminAuth";
import {
  checkRateLimitDistributed,
  getClientIp,
  guardBrowserApiAsync,
  isAllowedPostbackIp,
  isRateBucketBlockedDistributed,
  readJsonWithLimit,
  timingSafeEqualSecret,
  verifySameOrigin,
} from "@/lib/security";
import { hasValidTurnstileSession } from "@/lib/turnstileSession";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, private",
};

async function verifyTurnstileServerIfConfigured(
  token: string,
  ip: string,
  req: Request
): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret) return true;
  if (hasValidTurnstileSession(req)) return true;
  if (!token || token === "session_verified") return false;

  try {
    const formData = new FormData();
    formData.append("secret", secret);
    formData.append("response", token);
    formData.append("remoteip", ip);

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

async function sendTelegramLoginAlert(text: string): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = process.env.ADMIN_TELEGRAM_CHAT_ID?.trim();
  if (!token || !chatId) return;

  try {
    await fetch(
      `https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(5_000),
        body: JSON.stringify({ chat_id: chatId, text }),
      }
    );
  } catch {
    // Non-blocking security telemetry
  }
}

export async function GET(req: Request) {
  const isAdmin = await verifyAdminRequestAsync(req);
  const auditLogs = isAdmin ? await getAdminAuditLogsAsync() : undefined;
  return NextResponse.json(
    {
      isAdmin,
      totpRequired: isAdminTotpEnabled(),
      ...(isAdmin
        ? {
            adminEmail: getAdminEmail(),
            auditLogs,
          }
        : {}),
    },
    { headers: NO_STORE_HEADERS }
  );
}

export async function POST(req: Request) {
  const blocked = await guardBrowserApiAsync(req, {
    scope: "admin-login-req",
    limit: 15,
    windowMs: 60_000,
    maxBytes: 4_096,
  });
  if (blocked) return blocked;

  const ip = getClientIp(req);
  const ua = req.headers.get("user-agent") ?? "unknown";

  if (!isAllowedPostbackIp(ip, process.env.ADMIN_ALLOWED_IPS)) {
    await recordAdminAuditEventAsync({
      event: "ip_blocked",
      ip,
      userAgent: ua,
      reason: "IP allowlist зөвшөөрөөгүй",
    });
    return NextResponse.json(
      { ok: false, error: "Энэ IP хаягаас удирдлагад нэвтрэх эрхгүй байна." },
      { status: 403 }
    );
  }

  const ipLock = await isRateBucketBlockedDistributed(
    `admin-fail-ip:${ip}`,
    5,
    15 * 60_000
  );
  if (ipLock.blocked) {
    const retryAfter = ipLock.retryAfterSec;
    await recordAdminAuditEventAsync({
      event: "login_locked",
      ip,
      userAgent: ua,
      reason: `IP rate lockout (${retryAfter}s)`,
    });
    return NextResponse.json(
      {
        ok: false,
        error:
          "Буруу оролдлого хэт олон болсон тул түр түгжигдлээ. Дараа дахин оролдоно уу.",
      },
      {
        status: 429,
        headers: { "Retry-After": String(retryAfter) },
      }
    );
  }

  if (!isAdminAuthConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        error: "Админ бүртгэл сервер дээр тохируулагдаагүй байна.",
      },
      { status: 503 }
    );
  }

  const parsed = await readJsonWithLimit<{
    email?: string;
    password?: string;
    totpCode?: string;
    turnstileToken?: string;
  }>(req, 4_096);
  if (!parsed.ok) {
    return NextResponse.json(
      { ok: false, error: parsed.error },
      { status: parsed.status }
    );
  }

  const email = String(parsed.data.email ?? "").trim().toLowerCase();
  const password = String(parsed.data.password ?? "");
  const totpCode = String(parsed.data.totpCode ?? "").trim();
  const turnstileToken = String(parsed.data.turnstileToken ?? "").trim();

  const turnstileOk = await verifyTurnstileServerIfConfigured(
    turnstileToken,
    ip,
    req
  );
  if (!turnstileOk) {
    await recordAdminAuditEventAsync({
      event: "turnstile_failed",
      ip,
      email,
      userAgent: ua,
      reason: "Turnstile verification failed",
    });
    return NextResponse.json(
      {
        ok: false,
        error: "Аюулгүй байдлын баталгаажуулалт (Turnstile) амжилтгүй боллоо.",
      },
      { status: 403 }
    );
  }

  const expectedEmail = getAdminEmail();
  const expectedHash = getAdminPasswordHash();
  const sessionSecret = process.env.ADMIN_SESSION_SECRET ?? "";

  const emailMatches = timingSafeEqualSecret(email, expectedEmail);
  let passwordMatches = false;
  if (emailMatches) {
    passwordMatches = verifyAdminPassword(password, expectedHash);
  } else {
    runDummyScrypt();
  }

  const totpRequired = isAdminTotpEnabled();
  const totpMatches = totpRequired
    ? emailMatches && passwordMatches
      ? await consumeAdminTotpAsync(totpCode)
      : false
    : true;

  if (!emailMatches || !passwordMatches || !totpMatches) {
    await checkRateLimitDistributed(`admin-fail-ip:${ip}`, 5, 15 * 60_000);
    await recordAdminAuditEventAsync({
      event: "login_failed",
      ip,
      email,
      userAgent: ua,
      reason:
        emailMatches && passwordMatches && !totpMatches
          ? "2FA код буруу"
          : "И-мэйл эсвэл нууц үг буруу",
    });
    return NextResponse.json(
      {
        ok: false,
        error: "Нэвтрэх мэдээлэл буруу байна.",
      },
      { status: 401 }
    );
  }

  const token = createAdminSessionToken({
    email: expectedEmail,
    userAgent: ua,
    secret: sessionSecret,
  });

  await recordAdminAuditEventAsync({
    event: "login_success",
    ip,
    email: expectedEmail,
    userAgent: ua,
  });

  void sendTelegramLoginAlert(
    `🔐 Админ нэвтрэлт амжилттай\nИ-мэйл: ${expectedEmail}\nIP: ${ip}\nЦаг: ${new Date().toISOString()}`
  );

  const auditLogs = await getAdminAuditLogsAsync();
  const res = NextResponse.json(
    {
      ok: true,
      isAdmin: true,
      adminEmail: expectedEmail,
      auditLogs,
    },
    { headers: NO_STORE_HEADERS }
  );

  res.cookies.set(ADMIN_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: ADMIN_SESSION_TTL_SECONDS,
  });
  return res;
}

export async function DELETE(req: Request) {
  if (!verifySameOrigin(req)) {
    return NextResponse.json(
      { ok: false, error: "Зөвшөөрөгдөөгүй эх сурвалжаас хандлаа (CSRF)." },
      { status: 403 }
    );
  }

  if (verifyAdminRequest(req)) {
    try {
      await revokeAdminSessionFromRequestAsync(req);
    } catch {
      console.error("[admin/session] Failed to persist logout revocation");
      return NextResponse.json(
        { ok: false, code: "ADMIN_REVOCATION_FAILED", error: "Сешнийг цуцалж чадсангүй. Дахин оролдоно уу." },
        { status: 503, headers: NO_STORE_HEADERS }
      );
    }
    await recordAdminAuditEventAsync({
      event: "logout",
      ip: getClientIp(req),
      email: getAdminEmail(),
      userAgent: req.headers.get("user-agent") ?? "unknown",
    });
  }

  const res = NextResponse.json(
    { ok: true, isAdmin: false },
    { headers: NO_STORE_HEADERS }
  );
  res.cookies.set(ADMIN_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
  return res;
}
