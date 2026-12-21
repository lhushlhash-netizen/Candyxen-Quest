import { normalizeBannerDays } from "@/lib/campaignValidation";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { sanitizeHttpUrl, sanitizeSafeHref } from "@/lib/url";

export type ActivateOrderResult =
  | { ok: true; status: "already_activated"; orderStatus?: string }
  | {
      ok: true;
      status: "activated";
      orderId: string;
      publishedTaskId: string | null;
      orderStatus?: "live" | "paid_pending_review";
    }
  | { ok: false; statusCode: number; error: string };

export async function activateSupabaseOrderByRef(
  paymentRef: string,
  amountMnt: number
): Promise<ActivateOrderResult> {
  const cleanRef = paymentRef.trim().toUpperCase();
  const supabase = createSupabaseAdminClient();
  if (!supabase) {
    return {
      ok: false,
      statusCode: 503,
      error: "Supabase admin unavailable",
    };
  }

  const { data: order } = await supabase
    .from("advertiser_orders")
    .select("*")
    .eq("payment_ref", cleanRef)
    .maybeSingle();

  if (!order) {
    return { ok: false, statusCode: 404, error: "Order not found" };
  }

  if (
    order.status === "live" ||
    order.status === "completed" ||
    order.status === "paid_pending_review"
  ) {
    return {
      ok: true,
      status: "already_activated",
      orderStatus: String(order.status),
    };
  }

  if (order.status !== "awaiting_payment") {
    return {
      ok: false,
      statusCode: 409,
      error: "Order is not awaiting payment",
    };
  }

  if (amountMnt < Number(order.estimated_price_mnt ?? 0)) {
    return {
      ok: false,
      statusCode: 400,
      error: "Paid amount is lower than invoice price",
    };
  }

  // Atomically claim the order before publishing to prevent concurrent duplicate tasks or refund races
  const { data: claimedOrder } = await supabase
    .from("advertiser_orders")
    .update({ status: "live" })
    .eq("id", order.id)
    .eq("status", "awaiting_payment")
    .or("refund_status.is.null,refund_status.eq.none")
    .select("id")
    .maybeSingle();

  if (!claimedOrder) {
    return { ok: true, status: "already_activated" };
  }

  const payload = (order.campaign_payload ?? {}) as Record<string, unknown>;
  let publishedTaskId: string | null = null;

  if (order.package_type === "banner") {
    const rawBanner = (payload.banner_config ?? {}) as Record<string, unknown>;
    const bannerDays = normalizeBannerDays(payload.banner_days);
    const expiresAt = new Date(
      Date.now() + bannerDays * 24 * 60 * 60 * 1000
    ).toISOString();
    const cleanUrl = sanitizeSafeHref(
      String(rawBanner.targetUrl ?? "/advertise")
    );

    // Do NOT silently clobber an active unexpired paid sponsor banner
    const { data: existingBannerRow } = await supabase
      .from("site_settings")
      .select("value")
      .eq("key", "sponsor_banner")
      .maybeSingle();
    const curBanner = (existingBannerRow?.value ?? null) as {
      enabled?: boolean;
      expiresAt?: string;
    } | null;
    const hasActiveUnexpiredBanner = Boolean(
      curBanner?.enabled &&
        (!curBanner.expiresAt ||
          new Date(curBanner.expiresAt).getTime() > Date.now())
    );
    if (hasActiveUnexpiredBanner) {
      await supabase
        .from("advertiser_orders")
        .update({
          status: "paid_pending_review",
          notes: `${String(order.notes ?? "").trim()} [Төлөгдсөн · Идэвхтэй баннер дуусгаад байршуулна]`.trim().slice(0, 1000),
        })
        .eq("id", order.id);
      return {
        ok: true,
        status: "activated",
        orderId: String(order.id),
        publishedTaskId: null,
        orderStatus: "paid_pending_review",
      };
    }

    const { error: bannerErr } = await supabase.from("site_settings").upsert({
      key: "sponsor_banner",
      value: {
        enabled: true,
        badge: String(rawBanner.badge ?? "Спонсор").slice(0, 40),
        title: String(rawBanner.title ?? "").slice(0, 180),
        ctaLabel: String(rawBanner.ctaLabel ?? "Үзэх").slice(0, 40),
        targetUrl: cleanUrl ?? "/advertise",
        expiresAt,
        orderId: String(order.id),
      },
    });
    if (bannerErr) {
      await supabase
        .from("advertiser_orders")
        .update({ status: "awaiting_payment" })
        .eq("id", order.id);
      return {
        ok: false,
        statusCode: 500,
        error: "Failed to publish sponsor banner",
      };
    }
  } else {
    let resolvedClosesAt: string | null = null;
    if (typeof payload.closes_at === "string" && payload.closes_at.trim()) {
      const closesMs = new Date(payload.closes_at.trim()).getTime();
      if (Number.isFinite(closesMs) && closesMs > Date.now()) {
        resolvedClosesAt = new Date(closesMs).toISOString();
      }
    }
    const qArr = Array.isArray(payload.questions) ? payload.questions : null;
    const { data: taskRow, error: taskErr } = await supabase
      .from("tasks")
      .insert({
        creator_id: order.creator_id ?? null,
        title: String(payload.title ?? order.org_name).slice(0, 140),
        description: String(payload.description ?? "").slice(0, 400),
        category: order.package_type === "survey" ? "survey" : "social",
        reward_points: Math.max(100, Number(payload.reward_points ?? 1500)),
        estimated_minutes:
          order.package_type === "survey"
            ? Math.max(2, Math.ceil((qArr?.length ?? 4) * 0.5))
            : 2,
        quota_total: Math.max(5, Number(order.participants_count ?? 10)),
        external_url:
          order.package_type === "survey"
            ? null
            : sanitizeHttpUrl(
                typeof payload.external_url === "string"
                  ? payload.external_url
                  : undefined
              ) ?? null,
        instructions: String(payload.description ?? "").slice(0, 1000),
        require_screenshot:
          order.package_type === "social" &&
          String(payload.verification_mode ?? "ai_proof") === "ai_proof",
        verification_mode:
          order.package_type === "social"
            ? String(payload.verification_mode ?? "ai_proof")
            : null,
        target_handle:
          typeof payload.target_handle === "string"
            ? payload.target_handle.slice(0, 100)
            : null,
        telegram_channel:
          typeof payload.telegram_channel === "string"
            ? payload.telegram_channel.slice(0, 64)
            : null,
        target_age_group: String(payload.target_age_group ?? "all"),
        target_occupation: String(payload.target_occupation ?? "all"),
        questions: order.package_type === "survey" ? qArr : null,
        closes_at: resolvedClosesAt,
        is_active: true,
      })
      .select("id")
      .single();

    if (taskErr || !taskRow) {
      await supabase
        .from("advertiser_orders")
        .update({ status: "awaiting_payment" })
        .eq("id", order.id);
      return {
        ok: false,
        statusCode: 500,
        error: "Failed to publish campaign",
      };
    }
    publishedTaskId = String(taskRow.id);
  }

  await supabase
    .from("advertiser_orders")
    .update({ published_task_id: publishedTaskId })
    .eq("id", order.id);

  return {
    ok: true,
    status: "activated",
    orderId: String(order.id),
    publishedTaskId,
    orderStatus: "live",
  };
}
