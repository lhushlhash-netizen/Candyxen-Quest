import { NextResponse } from "next/server";
import { verifyAdminRequestAsync } from "@/lib/adminAuth";
import { getAiEngineStatus, runAiHealthCheck } from "@/lib/geminiSurveyAudit";
import { guardBrowserApiAsync } from "@/lib/security";

export async function GET(req: Request) {
  if (!(await verifyAdminRequestAsync(req))) {
    return NextResponse.json(
      { ok: false, error: "Зөвхөн Админ эрхтэй хэрэглэгч хандана." },
      { status: 401 }
    );
  }

  return NextResponse.json(
    {
      ok: true,
      ...getAiEngineStatus(),
    },
    { headers: { "Cache-Control": "no-store, private" } }
  );
}

export async function POST(req: Request) {
  const blocked = await guardBrowserApiAsync(req, {
    scope: "ai-status",
    limit: 20,
    windowMs: 60_000,
    maxBytes: 2_048,
  });
  if (blocked) return blocked;

  if (!(await verifyAdminRequestAsync(req))) {
    return NextResponse.json(
      { ok: false, error: "Зөвхөн Админ эрхтэй хэрэглэгч хандана." },
      { status: 401 }
    );
  }

  let target: "auto" | "gemini" | "nvidia" = "auto";
  try {
    const body = (await req.json().catch(() => ({}))) as { target?: unknown };
    if (body?.target === "gemini" || body?.target === "nvidia") {
      target = body.target;
    }
  } catch {
    target = "auto";
  }

  const test = await runAiHealthCheck(target);
  return NextResponse.json(
    {
      ok: test.ok,
      test,
      status: getAiEngineStatus(),
    },
    { headers: { "Cache-Control": "no-store, private" } }
  );
}
