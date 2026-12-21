import { NextResponse } from "next/server";
import { getClientIp, guardBrowserApiAsync, readJsonWithLimit } from "@/lib/security";
import {
  TURNSTILE_SESSION_COOKIE,
  TURNSTILE_SESSION_TTL_SECONDS,
  createTurnstileSessionToken,
  hasValidTurnstileSession,
} from "@/lib/turnstileSession";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, private",
};

function attachSessionCookie(res: NextResponse, userAgent: string): void {
  const token = createTurnstileSessionToken(userAgent);
  if (!token) return;
  res.cookies.set(TURNSTILE_SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: TURNSTILE_SESSION_TTL_SECONDS,
  });
}

export async function GET(req: Request) {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret) {
    return NextResponse.json(
      { verified: true, mode: "unconfigured" },
      { headers: NO_STORE_HEADERS }
    );
  }

  const verified = hasValidTurnstileSession(req);
  return NextResponse.json({ verified }, { headers: NO_STORE_HEADERS });
}

export async function POST(req: Request) {
  const blocked = await guardBrowserApiAsync(req, {
    scope: "turnstile",
    limit: 20,
    windowMs: 60_000,
    maxBytes: 8_192,
  });
  if (blocked) return blocked;

  try {
    const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
    if (!secret) {
      return NextResponse.json(
        { verified: true, mode: "unconfigured" },
        { headers: NO_STORE_HEADERS }
      );
    }

    if (hasValidTurnstileSession(req)) {
      return NextResponse.json(
        { verified: true, cached: true },
        { headers: NO_STORE_HEADERS }
      );
    }

    const parsedBody = await readJsonWithLimit<{ token?: string }>(req, 8_192);
    if (!parsedBody.ok) {
      return NextResponse.json(
        { verified: false, reason: parsedBody.error },
        { status: parsedBody.status, headers: NO_STORE_HEADERS }
      );
    }
    const token = String(parsedBody.data.token ?? "").trim();

    if (!token || token === "session_verified") {
      return NextResponse.json(
        {
          verified: false,
          reason: "Аюулгүй байдлын шалгалт хийгдээгүй байна. Хуудсаа сэргээгээд дахин оролдоно уу.",
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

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
    const outcome = (await resp.json()) as { success?: boolean };

    if (!outcome.success) {
      return NextResponse.json(
        {
          verified: false,
          reason:
            "Аюулгүй байдлын шалгалт амжилтгүй боллоо. Хуудсаа сэргээгээд дахин оролдоно уу.",
        },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    const res = NextResponse.json(
      { verified: true },
      { headers: NO_STORE_HEADERS }
    );
    attachSessionCookie(res, req.headers.get("user-agent") ?? "");
    return res;
  } catch {
    return NextResponse.json(
      { verified: false, reason: "Баталгаажуулалт хийхэд алдаа гарлаа." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
}
