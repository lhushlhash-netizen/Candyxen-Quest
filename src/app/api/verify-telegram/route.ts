import { NextResponse } from "next/server";
import { guardBrowserApiAsync, readJsonWithLimit } from "@/lib/security";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { createSupabaseServerAuthClient } from "@/lib/supabase/serverAuth";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: Request) {
  const blocked = await guardBrowserApiAsync(req, {
    scope: "verify-telegram",
    limit: 20,
    windowMs: 60_000,
    maxBytes: 16_384,
  });
  if (blocked) return blocked;

  const supabaseAuthPre = await createSupabaseServerAuthClient();
  if (supabaseAuthPre) {
    const { data: authPre } = await supabaseAuthPre.auth.getUser();
    if (!authPre?.user) {
      return NextResponse.json(
        { verified: false, reason: "Нэвтрэх шаардлагатай." },
        { status: 401 }
      );
    }
  }

  try {
    const parsedBody = await readJsonWithLimit<{
      taskId?: string;
      channel?: string;
      telegramUserId?: string;
    }>(req, 16_384);
    if (!parsedBody.ok) {
      return NextResponse.json(
        { verified: false, reason: parsedBody.error },
        { status: parsedBody.status }
      );
    }

    const taskId = String(parsedBody.data.taskId ?? "").trim();
    let channel = String(parsedBody.data.channel ?? "").trim().slice(0, 64);
    const telegramUserId = String(parsedBody.data.telegramUserId ?? "").trim();

    if (!/^\d{5,15}$/.test(telegramUserId)) {
      return NextResponse.json(
        {
          verified: false,
          reason:
            "Telegram хэрэглэгчийн ID нь зөвхөн 5–15 оронтой тоо байх ёстой (Жишээ нь @userinfobot-оос авна).",
        },
        { status: 400 }
      );
    }

    const supabaseAdmin = createSupabaseAdminClient();
    const supabaseAuth = await createSupabaseServerAuthClient();

    if (supabaseAdmin && !UUID_RE.test(taskId)) {
      return NextResponse.json(
        { verified: false, reason: "Хүчинтэй даалгаврын дугаар шаардлагатай." },
        { status: 400 }
      );
    }

    if (supabaseAdmin && UUID_RE.test(taskId)) {
      const { data: authPre } = supabaseAuth
        ? await supabaseAuth.auth.getUser()
        : { data: { user: null } };

      const [{ data: prof }, { data: taskRow }] = await Promise.all([
        authPre?.user
          ? supabaseAdmin
              .from("profiles")
              .select(
                "is_banned, deleted_at, age_group, occupation, phone, location, onboarding_completed"
              )
              .eq("id", authPre.user.id)
              .maybeSingle()
          : Promise.resolve({ data: null }),
        supabaseAdmin
          .from("tasks")
          .select(
            "id, creator_id, telegram_channel, verification_mode, is_active, closes_at, quota_used, quota_total, target_age_group, target_occupation"
          )
          .eq("id", taskId)
          .maybeSingle(),
      ]);

      if (authPre?.user && (!prof || prof.is_banned || prof.deleted_at)) {
        return NextResponse.json(
          { verified: false, reason: "Таны бүртгэл түр хязгаарлагдсан байна." },
          { status: 403 }
        );
      }

      if (authPre?.user && prof) {
        const isOnboarded = Boolean(
          prof.onboarding_completed === true ||
            (prof.phone && prof.age_group && prof.occupation && prof.location)
        );
        if (!isOnboarded) {
          return NextResponse.json(
            {
              verified: false,
              reason: "Эхлээд бүртгэлийн мэдээллээ бүрэн бөглөнө үү.",
            },
            { status: 403 }
          );
        }
      }

      const isExpired =
        taskRow?.closes_at &&
        new Date(String(taskRow.closes_at)).getTime() <= Date.now();
      const isFull =
        taskRow &&
        Number(taskRow.quota_used ?? 0) >= Number(taskRow.quota_total ?? 0);

      if (
        !taskRow ||
        taskRow.is_active === false ||
        isExpired ||
        isFull ||
        taskRow.verification_mode !== "telegram" ||
        typeof taskRow.telegram_channel !== "string" ||
        !taskRow.telegram_channel.trim()
      ) {
        return NextResponse.json(
          {
            verified: false,
            reason: isFull
              ? "Энэ даалгаврын оролцогчдын хязгаар дүүрсэн байна."
              : "Энэ Telegram даалгавар идэвхгүй эсвэл олдсонгүй.",
          },
          { status: 400 }
        );
      }

      if (
        authPre?.user &&
        taskRow.creator_id &&
        String(taskRow.creator_id) === authPre.user.id
      ) {
        return NextResponse.json(
          {
            verified: false,
            reason:
              "Өөрийн захиалсан даалгаврыг өөрөө гүйцэтгэж оноо авах боломжгүй.",
          },
          { status: 403 }
        );
      }

      if (prof) {
        const reqAge = String(taskRow.target_age_group ?? "all").trim();
        if (reqAge && reqAge !== "all") {
          const allowedAges = reqAge
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean);
          if (
            allowedAges.length > 0 &&
            !allowedAges.includes(String(prof.age_group ?? ""))
          ) {
            return NextResponse.json(
              {
                verified: false,
                reason: "Энэ даалгавар таны насны ангилалд зориулагдаагүй байна.",
              },
              { status: 403 }
            );
          }
        }
        const reqOcc = String(taskRow.target_occupation ?? "all").trim();
        if (reqOcc && reqOcc !== "all") {
          const allowedOccs = reqOcc
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean);
          if (
            allowedOccs.length > 0 &&
            !allowedOccs.includes(String(prof.occupation ?? ""))
          ) {
            return NextResponse.json(
              {
                verified: false,
                reason:
                  "Энэ даалгавар таны ажил / сургалтын ангилалд зориулагдаагүй байна.",
              },
              { status: 403 }
            );
          }
        }
      }

      channel = taskRow.telegram_channel.trim().slice(0, 64);
    }

    if (!/^(?:@[A-Za-z0-9_]{4,32}|-100\d{6,15})$/.test(channel)) {
      return NextResponse.json(
        {
          verified: false,
          reason: "Telegram сувгийн хаяг буруу байна (@суваг хэлбэртэй байна).",
        },
        { status: 400 }
      );
    }

    const botToken = process.env.TELEGRAM_BOT_TOKEN;
    if (!botToken) {
      return NextResponse.json({
        verified: false,
        unconfigured: true,
        reason:
          "Автомат шалгалтын үйлчилгээ түр ажиллахгүй байна. Түр хүлээгээд дахин оролдоно уу.",
      });
    }

    const url = `https://api.telegram.org/bot${encodeURIComponent(botToken)}/getChatMember?chat_id=${encodeURIComponent(channel)}&user_id=${encodeURIComponent(telegramUserId)}`;
    const resp = await fetch(url, {
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
    const data = (await resp.json()) as {
      ok?: boolean;
      result?: { status?: string };
      description?: string;
    };

    const status = data.result?.status;
    if (
      data.ok &&
      status &&
      ["member", "administrator", "creator"].includes(status)
    ) {
      let serverCredited = false;
      let pointsEarned = 0;
      let rankBonus = 0;

      if (supabaseAdmin && supabaseAuth && UUID_RE.test(taskId)) {
        const { data: authData } = await supabaseAuth.auth.getUser();
        if (authData.user) {
          const { data: rpcRes, error: rpcErr } = await supabaseAdmin.rpc(
            "complete_auto_task",
            {
              p_user_id: authData.user.id,
              p_task_id: taskId,
              p_proof_text: `Telegram ID: ${telegramUserId}`,
              p_note: "Telegram Bot-оор автоматаар баталгаажлаа",
            }
          );
          if (rpcErr || !rpcRes || typeof rpcRes !== "object") {
            return NextResponse.json(
              {
                verified: false,
                reason: "Даалгаврын оноо бүртгэхэд серверийн алдаа гарлаа. Дахин оролдоно уу.",
              },
              { status: 500 }
            );
          }
          {
            const r = rpcRes as {
              ok?: boolean;
              points_earned?: number;
              rank_bonus?: number;
              reason?: string;
            };
            if (r.reason === "OWN_CAMPAIGN") {
              return NextResponse.json(
                {
                  verified: false,
                  reason:
                    "Өөрийн захиалсан даалгаврыг өөрөө гүйцэтгэж оноо авах боломжгүй.",
                },
                { status: 400 }
              );
            }
            if (r.reason === "TELEGRAM_ALREADY_USED") {
              return NextResponse.json(
                {
                  verified: false,
                  reason:
                    "Энэ Telegram хэрэглэгчийн ID өөр бүртгэл дээр аль хэдийн ашиглагдсан байна.",
                },
                { status: 409 }
              );
            }
            if (r.reason === "ALREADY_SUBMITTED") {
              return NextResponse.json(
                {
                  verified: false,
                  reason: "Та энэ даалгаврыг аль хэдийн биелүүлсэн байна.",
                },
                { status: 409 }
              );
            }
            if (r.reason === "TASK_UNAVAILABLE") {
              return NextResponse.json(
                {
                  verified: false,
                  reason:
                    "Энэ даалгавар хаагдсан эсвэл оролцогчдын хязгаар дүүрсэн байна.",
                },
                { status: 400 }
              );
            }
            if (r.reason === "ONBOARDING_REQUIRED") {
              return NextResponse.json(
                {
                  verified: false,
                  reason: "Эхлээд бүртгэлийн мэдээллээ бүрэн бөглөнө үү.",
                },
                { status: 403 }
              );
            }
            if (r.reason === "USER_RESTRICTED") {
              return NextResponse.json(
                {
                  verified: false,
                  reason: "Таны бүртгэл түр хязгаарлагдсан байна.",
                },
                { status: 403 }
              );
            }
            if (!r.ok) {
              return NextResponse.json(
                {
                  verified: false,
                  reason: "Даалгаврын оноо бүртгэж чадсангүй. Дахин оролдоно уу.",
                },
                { status: 400 }
              );
            }
            serverCredited = Boolean(r.ok);
            pointsEarned = Number(r.points_earned ?? 0);
            rankBonus = Number(r.rank_bonus ?? 0);
          }
        }
      }

      return NextResponse.json({
        verified: true,
        status,
        serverCredited,
        pointsEarned,
        rankBonus,
        reason: "Telegram сувгийн гишүүнчлэл автоматаар баталгаажлаа!",
      });
    }

    return NextResponse.json({
      verified: false,
      reason:
        "Та энэ Telegram сувагт нэгдээгүй байна эсвэл хэрэглэгчийн ID буруу байна.",
    });
  } catch {
    return NextResponse.json(
      {
        verified: false,
        reason: "Telegram шалгалт хийхэд алдаа гарлаа. Дахин оролдоно уу.",
      },
      { status: 500 }
    );
  }
}
