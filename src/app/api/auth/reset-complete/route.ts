import { NextResponse } from "next/server";
import {
  clearRecoveryGateCookie,
  verifyRecoveryGateCookie,
} from "@/lib/recoveryGate";
import { guardBrowserApiAsync, readJsonWithLimit } from "@/lib/security";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { createSupabaseServerAuthClient } from "@/lib/supabase/serverAuth";

export async function GET(req: Request) {
  const supabaseAuth = await createSupabaseServerAuthClient();
  if (!supabaseAuth) {
    return NextResponse.json(
      { hasRecoverySession: false },
      { headers: { "Cache-Control": "no-store, private" } }
    );
  }
  const { data } = await supabaseAuth.auth.getUser();
  const userId = data?.user?.id;
  if (!userId) {
    return NextResponse.json(
      { hasRecoverySession: false },
      { headers: { "Cache-Control": "no-store, private" } }
    );
  }
  return NextResponse.json(
    { hasRecoverySession: verifyRecoveryGateCookie(req, userId) },
    { headers: { "Cache-Control": "no-store, private" } }
  );
}

export async function POST(req: Request) {
  const blocked = await guardBrowserApiAsync(req, {
    scope: "auth-reset-complete",
    limit: 10,
    windowMs: 60_000,
    maxBytes: 4_096,
  });
  if (blocked) return blocked;

  const supabaseAuth = await createSupabaseServerAuthClient();
  const supabaseAdmin = createSupabaseAdminClient();
  if (!supabaseAuth) {
    return NextResponse.json(
      { ok: false, error: "Үйлчилгээ түр ажиллахгүй байна." },
      { status: 503 }
    );
  }

  const { data: userData } = await supabaseAuth.auth.getUser();
  const userId = userData?.user?.id;
  if (!userId || !verifyRecoveryGateCookie(req, userId)) {
    const res = NextResponse.json(
      {
        ok: false,
        error:
          "Нууц үг сэргээх хүчинтэй холбоос олдсонгүй. И-мэйлээр дахин хүсэлт илгээнэ үү.",
      },
      { status: 403 }
    );
    clearRecoveryGateCookie(res);
    return res;
  }

  if (supabaseAdmin) {
    const { data: prof } = await supabaseAdmin
      .from("profiles")
      .select("is_banned, deleted_at")
      .eq("id", userId)
      .maybeSingle();
    if (prof?.is_banned || prof?.deleted_at) {
      const res = NextResponse.json(
        { ok: false, error: "Энэ бүртгэл хязгаарлагдсан байна." },
        { status: 403 }
      );
      clearRecoveryGateCookie(res);
      return res;
    }
  }

  const parsed = await readJsonWithLimit<{ newPassword?: string }>(req, 4_096);
  if (!parsed.ok) {
    return NextResponse.json(
      { ok: false, error: parsed.error },
      { status: parsed.status }
    );
  }

  const newPassword = String(parsed.data.newPassword ?? "");
  if (newPassword.length < 8) {
    return NextResponse.json(
      { ok: false, error: "Шинэ нууц үг хамгийн багадаа 8 тэмдэгт байх ёстой." },
      { status: 400 }
    );
  }

  const { error } = await supabaseAuth.auth.updateUser({
    password: newPassword,
  });
  if (error) {
    return NextResponse.json(
      { ok: false, error: "Нууц үг шинэчлэхэд алдаа гарлаа." },
      { status: 400 }
    );
  }

  await supabaseAuth.auth.signOut({ scope: "others" }).catch(() => {});

  const res = NextResponse.json({
    ok: true,
    message: "Шинэ нууц үг амжилттай хадгалагдлаа.",
  });
  clearRecoveryGateCookie(res);
  return res;
}
