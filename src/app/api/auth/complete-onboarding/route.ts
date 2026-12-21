import crypto from "node:crypto";
import { NextResponse } from "next/server";

function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}
import {
  canonicalizeEmail,
  isValidMongolianPhone,
  isValidUsername,
  normalizePhone,
  normalizeUsername,
} from "@/lib/localAuth";
import { guardBrowserApiAsync, readJsonWithLimit } from "@/lib/security";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { createSupabaseServerAuthClient } from "@/lib/supabase/serverAuth";

function escapeLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, "\\$&");
}

const SAFE_CODE_RE = /^[A-Z0-9_-]{4,24}$/;
const VALID_AGE_GROUPS = new Set(["13-17", "18-24", "25-34", "35+"]);
const VALID_OCCUPATIONS = new Set([
  "student_school",
  "student_uni",
  "employed",
  "other",
]);
const VALID_LOCATIONS = new Set(["ulaanbaatar", "province"]);

export async function POST(req: Request) {
  const blocked = await guardBrowserApiAsync(req, {
    scope: "auth-onboarding",
    limit: 15,
    windowMs: 60_000,
    maxBytes: 8_192,
  });
  if (blocked) return blocked;

  const supabaseAuth = await createSupabaseServerAuthClient();
  const supabaseAdmin = createSupabaseAdminClient();
  if (!supabaseAuth || !supabaseAdmin) {
    return NextResponse.json(
      { ok: false, error: "Серверийн тохиргоо дутуу байна." },
      { status: 503 }
    );
  }

  const { data: userData, error: userErr } = await supabaseAuth.auth.getUser();
  const authUser = userData?.user;
  if (userErr || !authUser) {
    return NextResponse.json(
      { ok: false, error: "Эхлээд нэвтэрч орно уу." },
      { status: 401 }
    );
  }

  const parsed = await readJsonWithLimit<{
    username?: string;
    password?: string;
    phone?: string;
    ageGroup?: string;
    occupation?: string;
    location?: string;
    referralCode?: string;
    acceptedTerms?: boolean;
  }>(req, 8_192);
  if (!parsed.ok) {
    return NextResponse.json(
      { ok: false, error: parsed.error },
      { status: parsed.status }
    );
  }

  if (parsed.data.acceptedTerms !== true) {
    return NextResponse.json(
      {
        ok: false,
        error: "Үйлчилгээний нөхцөл болон Нууцлалын бодлогыг зөвшөөрнө үү.",
      },
      { status: 400 }
    );
  }

  const cleanUsername = normalizeUsername(String(parsed.data.username ?? ""));
  const password = String(parsed.data.password ?? "");
  const cleanPhone = normalizePhone(String(parsed.data.phone ?? ""));
  const rawAge = String(parsed.data.ageGroup ?? "");
  const rawOcc = String(parsed.data.occupation ?? "");
  const rawLoc = String(parsed.data.location ?? "");
  const rawRef = String(parsed.data.referralCode ?? "")
    .trim()
    .toUpperCase();
  const finalRef = SAFE_CODE_RE.test(rawRef) ? rawRef : undefined;

  if (!isValidUsername(cleanUsername)) {
    return NextResponse.json(
      {
        ok: false,
        error: "Нэвтрэх нэр 3–24 тэмдэгттэй (a-z, 0-9, _, ., -) байх ёстой.",
      },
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
  if (!isValidMongolianPhone(cleanPhone)) {
    return NextResponse.json(
      { ok: false, error: "Зөв 8 оронтой утасны дугаар оруулна уу." },
      { status: 400 }
    );
  }
  if (!VALID_AGE_GROUPS.has(rawAge)) {
    return NextResponse.json(
      { ok: false, error: "Насны бүлгээ сонгоно уу." },
      { status: 400 }
    );
  }
  if (!VALID_OCCUPATIONS.has(rawOcc)) {
    return NextResponse.json(
      { ok: false, error: "Ажил / сургалтын төлөвөө сонгоно уу." },
      { status: 400 }
    );
  }
  if (!VALID_LOCATIONS.has(rawLoc)) {
    return NextResponse.json(
      { ok: false, error: "Байршлаа сонгоно уу." },
      { status: 400 }
    );
  }

  // Indexed uniqueness check on profiles + tombstone check (email & phone)
  const phoneHash = sha256Hex(cleanPhone);
  const canonicalEmail = authUser.email
    ? canonicalizeEmail(String(authUser.email).trim().toLowerCase())
    : "";
  const emailHash = canonicalEmail ? sha256Hex(canonicalEmail) : "";

  const [usernameMatch, phoneMatch, phoneTombstone, emailTombstone] =
    await Promise.all([
      supabaseAdmin
        .from("profiles")
        .select("id")
        .ilike("username", escapeLikePattern(cleanUsername))
        .neq("id", authUser.id)
        .limit(1)
        .maybeSingle(),
      supabaseAdmin
        .from("profiles")
        .select("id")
        .eq("phone", cleanPhone)
        .neq("id", authUser.id)
        .limit(1)
        .maybeSingle(),
      supabaseAdmin
        .from("deleted_identity_hashes")
        .select("kind")
        .eq("kind", "phone")
        .eq("value_hash", phoneHash)
        .limit(1),
      emailHash
        ? supabaseAdmin
            .from("deleted_identity_hashes")
            .select("kind")
            .eq("kind", "email")
            .eq("value_hash", emailHash)
            .limit(1)
        : Promise.resolve({ data: [] as Array<{ kind: string }> }),
    ]);

  if ((emailTombstone.data?.length ?? 0) > 0) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Энэ и-мэйл хаяг өмнө нь устгагдсан бүртгэлд ашиглагдсан тул дахин бүртгүүлэх боломжгүй.",
      },
      { status: 409 }
    );
  }

  if (usernameMatch.data) {
    return NextResponse.json(
      { ok: false, error: "Энэ нэвтрэх нэр аль хэдийн бүртгэлтэй байна." },
      { status: 409 }
    );
  }

  if (phoneMatch.data || (phoneTombstone.data?.length ?? 0) > 0) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Энэ утасны дугаар аль хэдийн бүртгэлтэй эсвэл өмнө нь ашиглагдсан байна (1 утас = 1 бүртгэл).",
      },
      { status: 409 }
    );
  }

  let inviterId: string | undefined;
  const { data: currentProfile } = await supabaseAdmin
    .from("profiles")
    .select(
      "is_banned, deleted_at, username, display_name, referred_by, phone, age_group, occupation, location, onboarding_completed, demographics_updated_at"
    )
    .eq("id", authUser.id)
    .maybeSingle();

  if (!currentProfile || currentProfile.is_banned || currentProfile.deleted_at) {
    return NextResponse.json(
      { ok: false, error: "Таны бүртгэл түр хязгаарлагдсан байна." },
      { status: 403 }
    );
  }

  // Server-authoritative onboarding check from DB (never trust user_metadata alone)
  const alreadyCompleted = Boolean(
    currentProfile?.onboarding_completed === true ||
      (currentProfile?.phone &&
        currentProfile?.age_group &&
        currentProfile?.occupation &&
        currentProfile?.location)
  );
  if (alreadyCompleted) {
    return NextResponse.json(
      {
        ok: false,
        error: "Таны бүртгэл аль хэдийн баталгаажсан байна.",
      },
      { status: 409 }
    );
  }

  if (finalRef && !currentProfile?.referred_by) {
    const { data: inviterRow } = await supabaseAdmin
      .from("profiles")
      .select("id")
      .eq("referral_code", finalRef)
      .eq("is_banned", false)
      .is("deleted_at", null)
      .neq("id", authUser.id)
      .limit(1)
      .maybeSingle();
    if (inviterRow?.id) {
      inviterId = String(inviterRow.id);
    }
  }

  const nowIso = new Date().toISOString();
  const profilePatch: Record<string, string | boolean> = {
    username: cleanUsername,
    display_name: cleanUsername,
    phone: cleanPhone,
    age_group: rawAge,
    occupation: rawOcc,
    location: rawLoc,
    onboarding_completed: true,
    demographics_updated_at: nowIso,
  };
  if (inviterId) {
    profilePatch.referred_by = inviterId;
  }

  // Update profiles FIRST so a profile collision never leaves auth metadata stuck at onboarding_completed=true
  const { error: profErr } = await supabaseAdmin
    .from("profiles")
    .update(profilePatch)
    .eq("id", authUser.id);

  if (profErr) {
    const msg = profErr.message.toLowerCase();
    if (msg.includes("phone")) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Энэ утасны дугаар аль хэдийн бүртгэлтэй байна (1 утас = 1 бүртгэл).",
        },
        { status: 409 }
      );
    }
    if (msg.includes("username") || msg.includes("duplicate")) {
      return NextResponse.json(
        { ok: false, error: "Энэ нэвтрэх нэр аль хэдийн бүртгэлтэй байна." },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { ok: false, error: "Профайл хадгалахад алдаа гарлаа. Дахин оролдоно уу." },
      { status: 400 }
    );
  }

  const nextMeta = {
    ...(authUser.user_metadata ?? {}),
    username: cleanUsername,
    full_name: cleanUsername,
    phone: cleanPhone,
    age_group: rawAge,
    occupation: rawOcc,
    location: rawLoc,
    terms_accepted_at: nowIso,
    onboarding_completed: true,
    strict_identity: "true",
    ...(finalRef ? { referred_by_code: finalRef } : {}),
  };

  const { error: authUpdateErr } = await supabaseAdmin.auth.admin.updateUserById(
    authUser.id,
    {
      password,
      user_metadata: nextMeta,
    }
  );
  if (authUpdateErr) {
    // Roll back ALL modified profile fields to their prior values so retries don't hit 409
    await supabaseAdmin
      .from("profiles")
      .update({
        username: currentProfile.username ?? null,
        display_name: currentProfile.display_name ?? null,
        phone: currentProfile.phone ?? null,
        age_group: currentProfile.age_group ?? null,
        occupation: currentProfile.occupation ?? null,
        location: currentProfile.location ?? null,
        referred_by: currentProfile.referred_by ?? null,
        onboarding_completed: Boolean(currentProfile.onboarding_completed),
        demographics_updated_at: currentProfile.demographics_updated_at ?? null,
      })
      .eq("id", authUser.id);
    return NextResponse.json(
      { ok: false, error: "Бүртгэл шинэчлэхэд алдаа гарлаа. Дахин оролдоно уу." },
      { status: 400 }
    );
  }

  return NextResponse.json({ ok: true });
}
