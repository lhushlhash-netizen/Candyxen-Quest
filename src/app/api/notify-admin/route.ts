import { NextResponse } from "next/server";
import { isManualPayoutReward } from "@/lib/config";
import { maskHiddenName } from "@/lib/privacyGuard";
import {
  checkRateLimitDistributed,
  guardBrowserApiAsync,
  readJsonWithLimit,
} from "@/lib/security";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { createSupabaseServerAuthClient } from "@/lib/supabase/serverAuth";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_ENTITY_AGE_MS = 10 * 60_000;

function sanitizeLine(raw: unknown, maxLen: number): string {
  return String(raw ?? "")
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .trim()
    .slice(0, maxLen);
}

function isRecentTimestamp(raw: unknown): boolean {
  if (typeof raw !== "string" || !raw) return false;
  const ms = new Date(raw).getTime();
  if (!Number.isFinite(ms)) return false;
  return Math.abs(Date.now() - ms) <= MAX_ENTITY_AGE_MS;
}

export async function POST(req: Request) {
  const blocked = await guardBrowserApiAsync(req, {
    scope: "notify-admin",
    limit: 10,
    windowMs: 60_000,
    maxBytes: 4_096,
  });
  if (blocked) return blocked;

  const supabaseAuth = await createSupabaseServerAuthClient();
  const supabaseAdmin = createSupabaseAdminClient();
  let authedUserId: string | null = null;
  let userLabel = "Хэрэглэгч";

  if (supabaseAuth) {
    const { data: authData } = await supabaseAuth.auth.getUser();
    authedUserId = authData?.user?.id ?? null;
    if (!authedUserId) {
      return NextResponse.json(
        { ok: false, error: "Нэвтрэх шаардлагатай." },
        { status: 401 }
      );
    }
    if (supabaseAdmin) {
      const { data: prof } = await supabaseAdmin
        .from("profiles")
        .select("is_banned, deleted_at, display_name, username, hide_name")
        .eq("id", authedUserId)
        .maybeSingle();
      if (!prof || prof.is_banned || prof.deleted_at) {
        return NextResponse.json(
          { ok: false, error: "Таны бүртгэл түр хязгаарлагдсан байна." },
          { status: 403 }
        );
      }
      const rawDisplay = sanitizeLine(prof.display_name || prof.username || "Хэрэглэгч", 48);
      userLabel = prof.hide_name ? maskHiddenName(rawDisplay) : rawDisplay;
      if (prof.username) {
        userLabel = `${userLabel} (@${sanitizeLine(prof.username, 24)})`;
      }
    }
  }

  try {
    const parsedBody = await readJsonWithLimit<{
      eventType?: string;
      entityId?: string;
      summary?: string;
    }>(req, 4_096);
    if (!parsedBody.ok) {
      return NextResponse.json(
        { ok: false, error: parsedBody.error },
        { status: parsedBody.status }
      );
    }

    const rawType = parsedBody.data.eventType;
    if (
      rawType !== "advertiser_order" &&
      rawType !== "creator_access_request" &&
      rawType !== "support_ticket" &&
      rawType !== "redemption"
    ) {
      return NextResponse.json(
        { ok: false, error: "Буруу мэдэгдлийн төрөл." },
        { status: 400 }
      );
    }
    const eventType = rawType;
    const entityId = String(parsedBody.data.entityId ?? "").trim();

    let verifiedSummary = "";
    let dedupeKey = "";

    if (supabaseAdmin) {
      if (!authedUserId) {
        return NextResponse.json(
          { ok: false, error: "Нэвтрэх шаардлагатай." },
          { status: 401 }
        );
      }

      if (eventType === "redemption") {
        if (!UUID_RE.test(entityId)) {
          return NextResponse.json(
            { ok: false, error: "Хүчинтэй хүсэлтийн дугаар шаардлагатай." },
            { status: 400 }
          );
        }
        const { data: red } = await supabaseAdmin
          .from("redemptions")
          .select("id, user_id, reward_key, reward_title, points_cost, destination, status, created_at")
          .eq("id", entityId)
          .eq("user_id", authedUserId)
          .maybeSingle();

        if (!red || !isRecentTimestamp(red.created_at)) {
          return NextResponse.json(
            { ok: false, error: "Баталгаажсан таталтын хүсэлт олдсонгүй." },
            { status: 404 }
          );
        }
        const isAutoGame = !isManualPayoutReward(String(red.reward_key ?? ""));
        verifiedSummary = `${userLabel} — ${sanitizeLine(red.reward_title, 80)} (${Number(red.points_cost ?? 0)} оноо) → ${sanitizeLine(red.destination, 120)}${isAutoGame ? " [Автомат]" : ""}`;
        dedupeKey = `notify:red:${red.id}`;
      } else if (eventType === "advertiser_order") {
        if (!UUID_RE.test(entityId)) {
          return NextResponse.json(
            { ok: false, error: "Хүчинтэй захиалгын дугаар шаардлагатай." },
            { status: 400 }
          );
        }
        const { data: ord } = await supabaseAdmin
          .from("advertiser_orders")
          .select("id, creator_id, package_type, org_name, contact, estimated_price_mnt, payment_ref, created_at")
          .eq("id", entityId)
          .eq("creator_id", authedUserId)
          .maybeSingle();

        if (!ord || !isRecentTimestamp(ord.created_at)) {
          return NextResponse.json(
            { ok: false, error: "Баталгаажсан захиалга олдсонгүй." },
            { status: 404 }
          );
        }
        const refTag = ord.payment_ref
          ? `[${sanitizeLine(ord.payment_ref, 24)}] `
          : "";
        verifiedSummary = `${refTag}${sanitizeLine(ord.org_name, 80)} (${sanitizeLine(ord.package_type, 20)}) — ${Number(ord.estimated_price_mnt ?? 0).toLocaleString("en-US")} ₮ · Холбоо: ${sanitizeLine(ord.contact, 80)} · ${userLabel}`;
        dedupeKey = `notify:ord:${ord.id}`;
      } else if (eventType === "support_ticket") {
        if (!UUID_RE.test(entityId)) {
          return NextResponse.json(
            { ok: false, error: "Хүчинтэй хүсэлтийн дугаар шаардлагатай." },
            { status: 400 }
          );
        }
        const { data: tk } = await supabaseAdmin
          .from("support_tickets")
          .select("id, user_id, category, subject, created_at")
          .eq("id", entityId)
          .eq("user_id", authedUserId)
          .maybeSingle();

        if (!tk || !isRecentTimestamp(tk.created_at)) {
          return NextResponse.json(
            { ok: false, error: "Баталгаажсан тусламжийн хүсэлт олдсонгүй." },
            { status: 404 }
          );
        }
        verifiedSummary = `${userLabel} [${sanitizeLine(tk.category, 24)}]: ${sanitizeLine(tk.subject, 120)}`;
        dedupeKey = `notify:tk:${tk.id}`;
      } else {
        // creator_access_request: keyed uniquely by user_id
        const { data: creq } = await supabaseAdmin
          .from("creator_access_requests")
          .select("id, user_id, org_name, contact, purpose, status, updated_at")
          .eq("user_id", authedUserId)
          .eq("status", "pending")
          .maybeSingle();

        if (!creq || !isRecentTimestamp(creq.updated_at)) {
          return NextResponse.json(
            { ok: false, error: "Баталгаажсан эрхийн хүсэлт олдсонгүй." },
            { status: 404 }
          );
        }
        verifiedSummary = `${userLabel} (${sanitizeLine(creq.org_name, 80)}) · Холбоо: ${sanitizeLine(creq.contact, 80)} — ${sanitizeLine(creq.purpose, 160)}`;
        dedupeKey = `notify:creq:${creq.id}:${sanitizeLine(creq.updated_at, 32)}`;
      }

      // Deduplicate notification per entity so the same DB row cannot spam Telegram
      const dedupeRl = await checkRateLimitDistributed(dedupeKey, 1, 10 * 60_000);
      if (!dedupeRl.allowed) {
        return NextResponse.json({ ok: true, sent: false, deduplicated: true });
      }
    } else {
      // Local preview mode (no Supabase)
      verifiedSummary = sanitizeLine(parsedBody.data.summary, 300);
      if (!verifiedSummary) {
        return NextResponse.json(
          { ok: false, error: "Мэдэгдлийн агуулга хоосон байна." },
          { status: 400 }
        );
      }
    }

    const token = process.env.TELEGRAM_BOT_TOKEN;
    const chatId = process.env.ADMIN_TELEGRAM_CHAT_ID;
    if (!token || !chatId) {
      return NextResponse.json({
        ok: true,
        sent: false,
        mode: "unconfigured",
      });
    }

    const title =
      eventType === "advertiser_order"
        ? "📢 Шинэ захиалга ирлээ!"
        : eventType === "creator_access_request"
          ? "🔑 Асуулт оруулах эрхийн шинэ хүсэлт!"
          : eventType === "support_ticket"
            ? "🛟 Тусламжийн шинэ хүсэлт ирлээ!"
            : "🎁 Шагнал татах шинэ хүсэлт!";
    const text = `${title}\n${verifiedSummary}`;

    const tgResp = await fetch(
      `https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(8_000),
        body: JSON.stringify({ chat_id: chatId, text }),
      }
    );

    return NextResponse.json({ ok: tgResp.ok, sent: tgResp.ok });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Мэдэгдэл илгээхэд алдаа гарлаа." },
      { status: 400 }
    );
  }
}
