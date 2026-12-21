import { NextResponse } from "next/server";
import { checkG2BulkPlayerId, isG2BulkConfigured } from "@/lib/g2bulk";
import { guardBrowserApiAsync, readJsonWithLimit } from "@/lib/security";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { createSupabaseServerAuthClient } from "@/lib/supabase/serverAuth";

const DEFAULT_USER_AGENT = "Daalgavar/1.0 (+https://quest.candyxen.com)";

type LookupResult =
  | { state: "found"; name: string; country: string | null }
  | { state: "not_found" }
  | { state: "unavailable" };

function cleanText(raw: unknown, maxLen: number): string {
  if (typeof raw !== "string") return "";
  return raw.replace(/[\u0000-\u001F\u007F]/g, "").trim().slice(0, maxLen);
}

const RESTRICTED_MLBB_REGIONS: Record<string, { code: string; label: string }> = {
  id: { code: "ID", label: "Индонез (ID)" },
  indonesia: { code: "ID", label: "Индонез (ID)" },
  my: { code: "MY", label: "Малайз (MY)" },
  malaysia: { code: "MY", label: "Малайз (MY)" },
  ph: { code: "PH", label: "Филиппин (PH)" },
  philippines: { code: "PH", label: "Филиппин (PH)" },
  ru: { code: "RU", label: "Орос (RU)" },
  russia: { code: "RU", label: "Орос (RU)" },
  "russian federation": { code: "RU", label: "Орос (RU)" },
  sg: { code: "SG", label: "Сингапур (SG)" },
  singapore: { code: "SG", label: "Сингапур (SG)" },
};

function checkRestrictedMlbbRegion(
  rawCountry: string | null
): { code: string; label: string } | null {
  if (!rawCountry) return null;
  const normalized = rawCountry.trim().toLowerCase();
  return RESTRICTED_MLBB_REGIONS[normalized] ?? null;
}

function isSafePublicHttpsUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return null;
    const host = parsed.hostname.toLowerCase();
    if (!host || host === "localhost" || host.endsWith(".local")) return null;
    if (host === "::1" || host === "[::1]") return null;
    if (/^127\.|^10\.|^192\.168\.|^169\.254\.|^0\./.test(host)) return null;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return null;
    if (/^\[?(fc|fd|fe80)/i.test(host)) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function lookupCustomProvider(
  roleIdStr: string,
  zoneIdStr: string,
  userAgent: string
): Promise<LookupResult> {
  const template = process.env.MLBB_LOOKUP_API_URL?.trim();
  if (!template) return { state: "unavailable" };

  const filled = template
    .replace(/\{roleId\}/g, encodeURIComponent(roleIdStr))
    .replace(/\{zoneId\}/g, encodeURIComponent(zoneIdStr));
  const safeUrl = isSafePublicHttpsUrl(filled);
  if (!safeUrl) return { state: "unavailable" };

  try {
    const resp = await fetch(safeUrl.toString(), {
      method: "GET",
      headers: {
        Accept: "application/json",
        "User-Agent": userAgent,
      },
      cache: "no-store",
      signal: AbortSignal.timeout(6_000),
    });
    const data = (await resp.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    if (!resp.ok || !data) return { state: "unavailable" };
    const nested =
      data.data && typeof data.data === "object"
        ? (data.data as Record<string, unknown>)
        : null;
    const name =
      cleanText(data.name, 48) ||
      cleanText(data.username, 48) ||
      cleanText(nested?.name, 48) ||
      cleanText(nested?.username, 48);
    if (!name) return { state: "unavailable" };
    const country =
      cleanText(data.country ?? data.region ?? nested?.country ?? nested?.region, 32) || null;
    return { state: "found", name, country };
  } catch {
    return { state: "unavailable" };
  }
}

async function lookupSmileProvider(
  roleIdStr: string,
  zoneIdStr: string,
  userAgent: string
): Promise<LookupResult> {
  try {
    const body = new URLSearchParams({
      user_id: roleIdStr,
      zone_id: zoneIdStr,
      pid: "13",
      checkrole: "1",
    }).toString();

    const resp = await fetch(
      "https://www.smile.one/merchant/mobilelegends/checkrole",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
          Accept: "application/json",
          "User-Agent": userAgent,
        },
        body,
        cache: "no-store",
        signal: AbortSignal.timeout(6_000),
      }
    );

    const data = (await resp.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;

    if (resp.status === 200 && Number(data?.code) === 200) {
      const name = cleanText(data?.username, 48);
      if (name) {
        return { state: "found", name, country: null };
      }
    }
    if (resp.status === 200 && Number(data?.code) === 201) {
      return { state: "not_found" };
    }
    return { state: "unavailable" };
  } catch {
    return { state: "unavailable" };
  }
}

async function lookupIsanProvider(
  roleIdStr: string,
  zoneIdStr: string,
  userAgent: string
): Promise<LookupResult> {
  try {
    const url = `https://api.isan.eu.org/nickname/ml?id=${encodeURIComponent(roleIdStr)}&zone=${encodeURIComponent(zoneIdStr)}`;
    const resp = await fetch(url, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "User-Agent": userAgent,
      },
      cache: "no-store",
      signal: AbortSignal.timeout(6_000),
    });

    const data = (await resp.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;

    if (resp.status === 200 && data?.success === true) {
      const name = cleanText(data?.name, 48);
      if (name) {
        return {
          state: "found",
          name,
          country: cleanText(data?.country, 32) || null,
        };
      }
    }
    return { state: "unavailable" };
  } catch {
    return { state: "unavailable" };
  }
}

async function lookupG2BulkMlbbProvider(
  roleIdStr: string,
  zoneIdStr: string
): Promise<LookupResult> {
  if (!isG2BulkConfigured()) return { state: "unavailable" };
  const res = await checkG2BulkPlayerId({
    game: "mlbb_br",
    userId: roleIdStr,
    serverId: zoneIdStr,
  });
  if (res.unavailable) return { state: "unavailable" };
  if (!res.valid) return { state: "not_found" };
  return {
    state: "found",
    name: res.name || "MLBB Тоглогч",
    country: res.region ?? null,
  };
}

export async function POST(req: Request) {
  const blocked = await guardBrowserApiAsync(req, {
    scope: "verify-mlbb",
    limit: 20,
    windowMs: 60_000,
    maxBytes: 2_048,
  });
  if (blocked) return blocked;

  const supabaseAuth = await createSupabaseServerAuthClient();
  const supabaseAdmin = createSupabaseAdminClient();
  if (!supabaseAuth || !supabaseAdmin) {
    return NextResponse.json({ error: "Үйлчилгээ түр боломжгүй байна." }, { status: 503 });
  }
  {
    const { data: authData } = await supabaseAuth.auth.getUser();
    if (!authData?.user) {
      return NextResponse.json(
        { ok: false, error: "ID шалгахын тулд эхлээд нэвтэрч орно уу." },
        { status: 401 }
      );
    }
    if (supabaseAdmin) {
      const { data: prof } = await supabaseAdmin
        .from("profiles")
        .select("is_banned, deleted_at")
        .eq("id", authData.user.id)
        .maybeSingle();
      if (!prof || prof.is_banned || prof.deleted_at) {
        return NextResponse.json(
          { ok: false, error: "Таны бүртгэл түр хязгаарлагдсан байна." },
          { status: 403 }
        );
      }
    }
  }

  const parsed = await readJsonWithLimit<{
    roleId?: string | number;
    zoneId?: string | number;
  }>(req, 2_048);
  if (!parsed.ok) {
    return NextResponse.json(
      { ok: false, error: parsed.error },
      { status: parsed.status }
    );
  }

  const roleIdStr = String(parsed.data.roleId ?? "").trim();
  const zoneIdStr = String(parsed.data.zoneId ?? "").trim();

  if (!/^\d{5,12}$/.test(roleIdStr) || !/^\d{3,6}$/.test(zoneIdStr)) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Player ID (5–12 орон) болон Zone ID (3–6 орон) тоон утгыг зөв оруулна уу.",
      },
      { status: 400 }
    );
  }

  const roleId = Number(roleIdStr);
  const zoneId = Number(zoneIdStr);
  if (!Number.isSafeInteger(roleId) || !Number.isSafeInteger(zoneId)) {
    return NextResponse.json(
      { ok: false, error: "ID формат буруу байна." },
      { status: 400 }
    );
  }

  const userAgent =
    process.env.MLBB_API_USER_AGENT?.trim() || DEFAULT_USER_AGENT;

  const [g2bulkSettled, smileSettled, isanSettled, customSettled] =
    await Promise.allSettled([
      lookupG2BulkMlbbProvider(roleIdStr, zoneIdStr),
      lookupSmileProvider(roleIdStr, zoneIdStr, userAgent),
      lookupIsanProvider(roleIdStr, zoneIdStr, userAgent),
      lookupCustomProvider(roleIdStr, zoneIdStr, userAgent),
    ]);

  const g2bulkRes: LookupResult =
    g2bulkSettled.status === "fulfilled"
      ? g2bulkSettled.value
      : { state: "unavailable" };
  const smileRes: LookupResult =
    smileSettled.status === "fulfilled"
      ? smileSettled.value
      : { state: "unavailable" };
  const isanRes: LookupResult =
    isanSettled.status === "fulfilled"
      ? isanSettled.value
      : { state: "unavailable" };
  const customRes: LookupResult =
    customSettled.status === "fulfilled"
      ? customSettled.value
      : { state: "unavailable" };

  if (
    g2bulkRes.state === "found" ||
    smileRes.state === "found" ||
    isanRes.state === "found" ||
    customRes.state === "found"
  ) {
    const name =
      (g2bulkRes.state === "found" && g2bulkRes.name) ||
      (smileRes.state === "found" && smileRes.name) ||
      (isanRes.state === "found" && isanRes.name) ||
      (customRes.state === "found" && customRes.name) ||
      "MLBB Тоглогч";
    const country =
      (g2bulkRes.state === "found" && g2bulkRes.country) ||
      (isanRes.state === "found" && isanRes.country) ||
      (customRes.state === "found" && customRes.country) ||
      null;

    const restricted = checkRestrictedMlbbRegion(country);
    if (restricted) {
      return NextResponse.json(
        {
          ok: false,
          regionRestricted: true,
          error: `Энэ MLBB хаяг (${name}) нь ${restricted.label} бүсийн хаяг тул цэнэглэх боломжгүй байна.`,
          profile: {
            roleId,
            zoneId,
            name,
            country,
            regionLabel: restricted.label,
            regionSupported: false,
          },
        },
        { status: 422 }
      );
    }

    return NextResponse.json({
      ok: true,
      profile: {
        roleId,
        zoneId,
        name,
        country,
        regionSupported: true,
        regionChecked: Boolean(country),
      },
    });
  }

  if (g2bulkRes.state === "not_found" || smileRes.state === "not_found") {
    return NextResponse.json(
      {
        ok: false,
        notFound: true,
        error:
          "Тоглогчийн ID эсвэл Бүсийн ID олдсонгүй. Дугаараа шалгаад дахин оролдоно уу.",
      },
      { status: 404 }
    );
  }

  return NextResponse.json(
    {
      ok: false,
      upstreamUnavailable: true,
      error:
        "MLBB шалгах сервер түр завгүй байна. Та ID-гаа нягтлаад шууд илгээж болно.",
    },
    { status: 503 }
  );
}
