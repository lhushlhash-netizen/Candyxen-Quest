import crypto from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { SITE_URL } from "@/lib/config";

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
import { guardBrowserApiAsync, readJsonWithLimit } from "@/lib/security";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { createSupabaseServerAuthClient } from "@/lib/supabase/serverAuth";

async function verifyCurrentUserPassword(
  email: string,
  currentPassword: string
): Promise<boolean> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey || !email || !currentPassword) return false;

  const client = createClient(url, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
  const { data, error } = await client.auth.signInWithPassword({
    email,
    password: currentPassword,
  });
  return Boolean(!error && data.user);
}

export async function POST(req: Request) {
  const blocked = await guardBrowserApiAsync(req, {
    scope: "account-identity",
    limit: 10,
    windowMs: 60_000,
    maxBytes: 8_192,
  });
  if (blocked) return blocked;

  const parsed = await readJsonWithLimit<{
    action?: string;
    currentPassword?: string;
    newUsername?: string;
    newEmail?: string;
    newPhone?: string;
    newPassword?: string;
  }>(req, 8_192);
  if (!parsed.ok) {
    return NextResponse.json(
      { ok: false, error: parsed.error },
      { status: parsed.status }
    );
  }

  const supabaseAuth = await createSupabaseServerAuthClient();
  const supabaseAdmin = createSupabaseAdminClient();
  if (!supabaseAuth || !supabaseAdmin) {
    return NextResponse.json(
      { ok: false, error: "Серверийн холболт байхгүй байна." },
      { status: 503 }
    );
  }

  const { data: authData } = await supabaseAuth.auth.getUser();
  const user = authData.user;
  if (!user || !user.email) {
    return NextResponse.json(
      { ok: false, error: "Нэвтрэх шаардлагатай." },
      { status: 401 }
    );
  }

  const { data: callerProf } = await supabaseAdmin
    .from("profiles")
    .select("is_banned, deleted_at, username, phone")
    .eq("id", user.id)
    .maybeSingle();
  if (!callerProf || callerProf.is_banned || callerProf.deleted_at) {
    return NextResponse.json(
      { ok: false, error: "Таны бүртгэл түр хязгаарлагдсан байна." },
      { status: 403 }
    );
  }

  const currentPassword = String(parsed.data.currentPassword ?? "");
  if (!currentPassword) {
    return NextResponse.json(
      { ok: false, error: "Хуучин нууц үгээ оруулна уу." },
      { status: 400 }
    );
  }

  const passwordValid = await verifyCurrentUserPassword(
    user.email,
    currentPassword
  );
  if (!passwordValid) {
    return NextResponse.json(
      { ok: false, error: "Хуучин нууц үг буруу байна." },
      { status: 401 }
    );
  }

  const action = String(parsed.data.action ?? "");

  if (action === "update_username") {
    const cleanUsername = normalizeUsername(
      String(parsed.data.newUsername ?? "")
    );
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

    const { data: taken } = await supabaseAdmin
      .from("profiles")
      .select("id")
      .eq("username", cleanUsername)
      .neq("id", user.id)
      .limit(1)
      .maybeSingle();

    if (taken) {
      return NextResponse.json(
        { ok: false, error: "Энэ нэвтрэх нэр аль хэдийн эзлэгдсэн байна." },
        { status: 409 }
      );
    }

    const prevUsername = callerProf.username ?? null;
    const { error } = await supabaseAdmin
      .from("profiles")
      .update({ username: cleanUsername })
      .eq("id", user.id);

    if (error) {
      return NextResponse.json(
        { ok: false, error: "Нэвтрэх нэр солиход алдаа гарлаа." },
        { status: 400 }
      );
    }

    const { error: metaErr } = await supabaseAuth.auth.updateUser({
      data: { username: cleanUsername },
    });
    if (metaErr) {
      await supabaseAdmin
        .from("profiles")
        .update({ username: prevUsername })
        .eq("id", user.id);
      return NextResponse.json(
        { ok: false, error: "Нэвтрэх нэр синк хийхэд алдаа гарлаа." },
        { status: 500 }
      );
    }

    return NextResponse.json({
      ok: true,
      message: "Нэвтрэх нэр амжилттай солигдлоо.",
    });
  }

  if (action === "update_email") {
    const cleanNext = String(parsed.data.newEmail ?? "").trim().toLowerCase();
    if (!isValidEmail(cleanNext)) {
      return NextResponse.json(
        { ok: false, error: "Зөв и-мэйл хаяг оруулна уу." },
        { status: 400 }
      );
    }

    const targetCanonical = canonicalizeEmail(cleanNext);
    const [{ data: existingEmail }, { data: emailTombstone }] = await Promise.all([
      supabaseAdmin
        .from("profiles")
        .select("id")
        .eq("email_canonical", targetCanonical)
        .neq("id", user.id)
        .limit(1)
        .maybeSingle(),
      supabaseAdmin
        .from("deleted_identity_hashes")
        .select("kind")
        .eq("kind", "email")
        .eq("value_hash", sha256Hex(targetCanonical))
        .limit(1),
    ]);

    if (existingEmail || (emailTombstone?.length ?? 0) > 0) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Энэ и-мэйл хаяг аль хэдийн өөр бүртгэлд ашиглагдаж байна (1 хэрэглэгч 1 и-мэйл).",
        },
        { status: 409 }
      );
    }

    const { error: authErr } = await supabaseAuth.auth.updateUser(
      { email: cleanNext },
      { emailRedirectTo: `${SITE_URL.replace(/\/+$/, "")}/auth/callback` }
    );
    if (authErr) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "И-мэйл хаяг солиход алдаа гарлаа (аль хэдийн бүртгэлтэй байж магадгүй).",
        },
        { status: 400 }
      );
    }

    // Do NOT overwrite profiles.email before user confirms ownership of new email
    return NextResponse.json({
      ok: true,
      message:
        "Шинэ и-мэйл хаяг руу баталгаажуулах холбоос илгээгдлээ. Баталгаажуулсны дараа идэвхжинэ.",
    });
  }

  if (action === "update_password") {
    const newPassword = String(parsed.data.newPassword ?? "");
    if (newPassword.length < 8) {
      return NextResponse.json(
        {
          ok: false,
          error: "Шинэ нууц үг хамгийн багадаа 8 тэмдэгт байх ёстой.",
        },
        { status: 400 }
      );
    }
    if (newPassword === currentPassword) {
      return NextResponse.json(
        {
          ok: false,
          error: "Шинэ нууц үг хуучин нууц үгээс өөр байх ёстой.",
        },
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

    return NextResponse.json({
      ok: true,
      message: "Нууц үг амжилттай солигдлоо.",
    });
  }

  if (action === "update_credentials") {
    const rawUsername = parsed.data.newUsername;
    const rawEmail = parsed.data.newEmail;
    const rawPhone = parsed.data.newPhone;
    const rawPassword = parsed.data.newPassword;

    const cleanUsername =
      typeof rawUsername === "string" && rawUsername.trim().length > 0
        ? normalizeUsername(rawUsername)
        : undefined;
    const cleanEmail =
      typeof rawEmail === "string" && rawEmail.trim().length > 0
        ? rawEmail.trim().toLowerCase()
        : undefined;
    const cleanPhone =
      typeof rawPhone === "string" && rawPhone.trim().length > 0
        ? normalizePhone(rawPhone)
        : undefined;
    const nextPassword =
      typeof rawPassword === "string" && rawPassword.length > 0
        ? rawPassword
        : undefined;

    if (!cleanUsername && !cleanEmail && !cleanPhone && !nextPassword) {
      return NextResponse.json(
        { ok: false, error: "Өөрчлөх мэдээллээ оруулна уу." },
        { status: 400 }
      );
    }

    if (cleanUsername !== undefined) {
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
      const { data: taken } = await supabaseAdmin
        .from("profiles")
        .select("id")
        .eq("username", cleanUsername)
        .neq("id", user.id)
        .limit(1)
        .maybeSingle();

      if (taken) {
        return NextResponse.json(
          { ok: false, error: "Энэ нэвтрэх нэр аль хэдийн эзлэгдсэн байна." },
          { status: 409 }
        );
      }
    }

    if (cleanEmail !== undefined) {
      if (!isValidEmail(cleanEmail)) {
        return NextResponse.json(
          { ok: false, error: "Зөв и-мэйл хаяг оруулна уу." },
          { status: 400 }
        );
      }
      const targetCanonical = canonicalizeEmail(cleanEmail);
      const [{ data: existingEmail }, { data: emailTombstone }] =
        await Promise.all([
          supabaseAdmin
            .from("profiles")
            .select("id")
            .eq("email_canonical", targetCanonical)
            .neq("id", user.id)
            .limit(1)
            .maybeSingle(),
          supabaseAdmin
            .from("deleted_identity_hashes")
            .select("kind")
            .eq("kind", "email")
            .eq("value_hash", sha256Hex(targetCanonical))
            .limit(1),
        ]);

      if (existingEmail || (emailTombstone?.length ?? 0) > 0) {
        return NextResponse.json(
          {
            ok: false,
            error:
              "Энэ и-мэйл хаяг аль хэдийн өөр бүртгэлд ашиглагдаж байна (1 хэрэглэгч 1 и-мэйл).",
          },
          { status: 409 }
        );
      }
    }

    if (cleanPhone !== undefined) {
      if (!isValidMongolianPhone(cleanPhone)) {
        return NextResponse.json(
          { ok: false, error: "Зөв 8 оронтой утасны дугаар оруулна уу." },
          { status: 400 }
        );
      }
      const [{ data: existingPhone }, { data: phoneTombstone }] =
        await Promise.all([
          supabaseAdmin
            .from("profiles")
            .select("id")
            .eq("phone", cleanPhone)
            .neq("id", user.id)
            .limit(1)
            .maybeSingle(),
          supabaseAdmin
            .from("deleted_identity_hashes")
            .select("kind")
            .eq("kind", "phone")
            .eq("value_hash", sha256Hex(cleanPhone))
            .limit(1),
        ]);
      if (existingPhone || (phoneTombstone?.length ?? 0) > 0) {
        return NextResponse.json(
          {
            ok: false,
            error:
              "Энэ утасны дугаар аль хэдийн өөр бүртгэлд ашиглагдаж байна (1 утас = 1 бүртгэл).",
          },
          { status: 409 }
        );
      }
    }

    if (nextPassword !== undefined) {
      if (nextPassword.length < 8) {
        return NextResponse.json(
          {
            ok: false,
            error: "Шинэ нууц үг хамгийн багадаа 8 тэмдэгт байх ёстой.",
          },
          { status: 400 }
        );
      }
      if (nextPassword === currentPassword) {
        return NextResponse.json(
          {
            ok: false,
            error: "Шинэ нууц үг хуучин нууц үгээс өөр байх ёстой.",
          },
          { status: 400 }
        );
      }
    }

    const prevUsername = callerProf.username ?? null;
    const prevPhone = callerProf.phone ?? null;
    let profileUpdated = false;

    // 1. Mutate profiles FIRST so unique/constraint failures abort before touching auth.users
    if (cleanUsername || cleanPhone) {
      const profilePatch: { username?: string; phone?: string } = {};
      if (cleanUsername) profilePatch.username = cleanUsername;
      if (cleanPhone) profilePatch.phone = cleanPhone;
      const { error: profErr } = await supabaseAdmin
        .from("profiles")
        .update(profilePatch)
        .eq("id", user.id);
      if (profErr) {
        return NextResponse.json(
          { ok: false, error: "Профайлын мэдээлэл шинэчлэхэд алдаа гарлаа." },
          { status: 400 }
        );
      }
      profileUpdated = true;
    }

    // 2. Sync auth.users (email/password + username/phone metadata); roll back profiles on failure
    if (cleanEmail || nextPassword || cleanPhone || cleanUsername) {
      const authPatch: {
        email?: string;
        password?: string;
        data?: { phone?: string; username?: string };
      } = {};
      if (cleanEmail) authPatch.email = cleanEmail;
      if (nextPassword) authPatch.password = nextPassword;
      if (cleanPhone || cleanUsername) {
        authPatch.data = {
          ...(cleanPhone ? { phone: cleanPhone } : {}),
          ...(cleanUsername ? { username: cleanUsername } : {}),
        };
      }
      const { error: authErr } = await supabaseAuth.auth.updateUser(
        authPatch,
        cleanEmail
          ? { emailRedirectTo: `${SITE_URL.replace(/\/+$/, "")}/auth/callback` }
          : undefined
      );
      if (authErr) {
        if (profileUpdated) {
          const rollbackPatch: { username?: string | null; phone?: string | null } = {};
          if (cleanUsername) rollbackPatch.username = prevUsername;
          if (cleanPhone) rollbackPatch.phone = prevPhone;
          await supabaseAdmin
            .from("profiles")
            .update(rollbackPatch)
            .eq("id", user.id);
        }
        return NextResponse.json(
          {
            ok: false,
            error:
              "Мэдээлэл шинэчлэхэд алдаа гарлаа (и-мэйл аль хэдийн бүртгэлтэй байж магадгүй).",
          },
          { status: 400 }
        );
      }
      if (nextPassword) {
        await supabaseAuth.auth.signOut({ scope: "others" }).catch(() => {});
      }
    }

    return NextResponse.json({
      ok: true,
      message: cleanEmail
        ? "Бүртгэлийн мэдээлэл шинэчлэгдлээ. Шинэ и-мэйл хаягаа баталгаажуулах холбоосоор орсны дараа имэйл шинэчлэгдэнэ."
        : "Бүртгэлийн мэдээлэл амжилттай шинэчлэгдлээ.",
    });
  }

  return NextResponse.json(
    { ok: false, error: "Тодорхойгүй үйлдэл." },
    { status: 400 }
  );
}

export async function DELETE(req: Request) {
  const blocked = await guardBrowserApiAsync(req, {
    scope: "delete-account",
    limit: 5,
    windowMs: 60_000,
    maxBytes: 4_096,
  });
  if (blocked) return blocked;

  const parsed = await readJsonWithLimit<{ currentPassword?: string }>(
    req,
    4_096
  );
  if (!parsed.ok) {
    return NextResponse.json(
      { ok: false, error: parsed.error },
      { status: parsed.status }
    );
  }

  const supabaseAuth = await createSupabaseServerAuthClient();
  const supabaseAdmin = createSupabaseAdminClient();
  if (!supabaseAuth || !supabaseAdmin) {
    return NextResponse.json(
      { ok: false, error: "Серверийн холболт байхгүй байна." },
      { status: 503 }
    );
  }

  const { data: authData } = await supabaseAuth.auth.getUser();
  if (!authData.user || !authData.user.email) {
    return NextResponse.json(
      { ok: false, error: "Нэвтрэх шаардлагатай." },
      { status: 401 }
    );
  }

  const currentPassword = String(parsed.data.currentPassword ?? "");
  if (!currentPassword) {
    return NextResponse.json(
      { ok: false, error: "Хуучин нууц үгээ оруулна уу." },
      { status: 400 }
    );
  }

  const passwordValid = await verifyCurrentUserPassword(
    authData.user.email,
    currentPassword
  );
  if (!passwordValid) {
    return NextResponse.json(
      { ok: false, error: "Хуучин нууц үг буруу байна." },
      { status: 401 }
    );
  }

  const uid = authData.user.id;
  const { data: prof } = await supabaseAdmin
    .from("profiles")
    .select("is_banned, display_name, username, email, phone, deleted_at")
    .eq("id", uid)
    .maybeSingle();

  if (prof?.is_banned || prof?.deleted_at) {
    return NextResponse.json(
      { ok: false, error: "Хязгаарлагдсан хаягийг устгах боломжгүй." },
      { status: 409 }
    );
  }

  const [
    pendingRed,
    anyRed,
    anyPayoutAcc,
    anyPromo,
    anyFinancialLedger,
    anyAdvOrder,
    anyCreatedTask,
    anyTaskSubmission,
  ] = await Promise.all([
    supabaseAdmin
      .from("redemptions")
      .select("id")
      .eq("user_id", uid)
      .in("status", ["pending", "processing"])
      .limit(1),
    supabaseAdmin
      .from("redemptions")
      .select("id")
      .eq("user_id", uid)
      .limit(1),
    supabaseAdmin
      .from("payout_accounts")
      .select("id")
      .eq("user_id", uid)
      .limit(1),
    supabaseAdmin
      .from("promo_redemptions")
      .select("id")
      .eq("user_id", uid)
      .limit(1),
    supabaseAdmin
      .from("point_ledger")
      .select("id")
      .eq("user_id", uid)
      .in("entry_type", ["redeem", "promo", "milestone", "campaign", "refund"])
      .limit(1),
    supabaseAdmin
      .from("advertiser_orders")
      .select("id")
      .eq("creator_id", uid)
      .limit(1),
    supabaseAdmin
      .from("tasks")
      .select("id")
      .eq("creator_id", uid)
      .limit(1),
    supabaseAdmin
      .from("task_submissions")
      .select("id")
      .eq("user_id", uid)
      .limit(1),
  ]);

  if ((pendingRed.data?.length ?? 0) > 0) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Хүлээгдэж буй эсвэл боловсруулагдаж буй шагнал таталт дууссаны дараа хаягаа устгана уу.",
      },
      { status: 409 }
    );
  }

  const emailToHash = canonicalizeEmail(
    String(prof?.email ?? authData.user.email ?? "")
  );
  const phoneToHash = normalizePhone(
    String(
      prof?.phone ??
        (authData.user.user_metadata?.phone as string | undefined) ??
        ""
    )
  );

  const hashRows: Array<{ kind: "email" | "phone"; value_hash: string; reason: string }> = [];
  if (emailToHash && !emailToHash.endsWith("@deleted.candyxen.local")) {
    hashRows.push({
      kind: "email",
      value_hash: sha256Hex(emailToHash),
      reason: "account_deleted",
    });
  }
  if (isValidMongolianPhone(phoneToHash)) {
    hashRows.push({
      kind: "phone",
      value_hash: sha256Hex(phoneToHash),
      reason: "account_deleted",
    });
  }

  const hasFinancialHistory =
    (anyRed.data?.length ?? 0) > 0 ||
    (anyPayoutAcc.data?.length ?? 0) > 0 ||
    (anyPromo.data?.length ?? 0) > 0 ||
    (anyFinancialLedger.data?.length ?? 0) > 0 ||
    (anyAdvOrder.data?.length ?? 0) > 0 ||
    (anyCreatedTask.data?.length ?? 0) > 0 ||
    (anyTaskSubmission.data?.length ?? 0) > 0;

  if (hasFinancialHistory) {
    // Tombstone instead of hard delete so payout_accounts, promo_redemptions, orders & tasks remain intact
    const tombstoneUsername = `del_${uid.replace(/-/g, "").slice(0, 12)}`;
    const { error: profErr } = await supabaseAdmin
      .from("profiles")
      .update({
        display_name: "Устгагдсан хэрэглэгч",
        username: tombstoneUsername,
        email: null,
        phone: null,
        is_banned: true,
        deleted_at: new Date().toISOString(),
      })
      .eq("id", uid);
    if (profErr) {
      return NextResponse.json(
        { ok: false, error: "Бүртгэл устгахад алдаа гарлаа." },
        { status: 500 }
      );
    }

    const { error: banErr } = await supabaseAdmin.auth.admin.updateUserById(
      uid,
      {
        email: `deleted+${uid}@deleted.candyxen.local`,
        ban_duration: "876000h",
        user_metadata: { deleted: true, deleted_at: new Date().toISOString() },
      }
    );
    if (banErr) {
      // Roll back profile tombstone so account state stays consistent
      await supabaseAdmin
        .from("profiles")
        .update({
          display_name: prof?.display_name ?? null,
          username: prof?.username ?? null,
          email: prof?.email ?? null,
          phone: prof?.phone ?? null,
          is_banned: Boolean(prof?.is_banned),
          deleted_at: prof?.deleted_at ?? null,
        })
        .eq("id", uid);
      return NextResponse.json(
        { ok: false, error: "Бүртгэл хаахад алдаа гарлаа." },
        { status: 500 }
      );
    }
  } else {
    const { error } = await supabaseAdmin.auth.admin.deleteUser(uid);
    if (error) {
      return NextResponse.json(
        { ok: false, error: "Бүртгэл устгахад алдаа гарлаа." },
        { status: 500 }
      );
    }
  }

  // Only record tombstones AFTER account deletion/anonymization succeeded
  if (hashRows.length > 0) {
    await supabaseAdmin
      .from("deleted_identity_hashes")
      .upsert(hashRows, { onConflict: "kind,value_hash" });
  }

  await supabaseAuth.auth.signOut().catch(() => {});
  return NextResponse.json({ ok: true });
}
