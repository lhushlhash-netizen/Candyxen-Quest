import { after, NextResponse } from "next/server";
import { verifyAdminRequestAsync } from "@/lib/adminAuth";
import { normalizeBannerDays } from "@/lib/campaignValidation";
import { inspectTaskUrlSafety } from "@/lib/phishingGuard";
import { notifyPayoutReviewed } from "@/lib/notifications";
import { inspectCampaignSafety } from "@/lib/privacyGuard";
import { guardBrowserApiAsync, readJsonWithLimit } from "@/lib/security";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { sanitizeHttpUrl, sanitizeSafeHref } from "@/lib/url";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: Request) {
  if (!(await verifyAdminRequestAsync(req))) {
    return NextResponse.json(
      { ok: false, error: "Зөвхөн Админ хандах эрхтэй." },
      { status: 401, headers: { "Cache-Control": "no-store, private" } }
    );
  }

  const supabase = createSupabaseAdminClient();
  if (!supabase) {
    return NextResponse.json(
      { ok: true, live: false },
      { headers: { "Cache-Control": "no-store, private" } }
    );
  }

  const [
    subsRes,
    pendingSubsRes,
    redsRes,
    promoRes,
    advRes,
    tasksRes,
    bannedRes,
    creatorReqRes,
    ticketsRes,
    riskProfilesRes,
  ] = await Promise.all([
    supabase
      .from("task_submissions")
      .select(
        "id, task_id, user_id, proof_text, proof_image_url, proof_image_hash, ai_verified, ai_note, duration_sec, device_hash, quality_score, fraud_flags, answers, status, created_at, tasks(title, reward_points), profiles(display_name, hide_name)"
      )
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("task_submissions")
      .select("task_id")
      .eq("status", "pending")
      .limit(5000),
    supabase
      .from("redemptions")
      .select(
        "id, user_id, reward_key, reward_title, points_cost, destination, status, delivery_note, created_at, profiles(display_name, hide_name)"
      )
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("promo_codes")
      .select("id, code, points, max_uses, used_count, is_active, created_at")
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("advertiser_orders")
      .select(
        "id, creator_id, package_type, org_name, contact, participants_count, questions_count, estimated_price_mnt, points_cost, payment_method, payment_ref, published_task_id, campaign_payload, notes, status, qpay_invoice_id, qpay_payment_id, qpay_ebarimt_id, qpay_ebarimt_data, ebarimt_ddtd, ebarimt_lock_at, ebarimt_issued_at, ebarimt_cancelled_at, ebarimt_note, qpay_receipt, ebarimt_status, refunded_mnt, refund_status, refund_lock_at, refund_mode, refund_note, original_payer_bank, created_at"
      )
      .order("created_at", { ascending: false })
      .limit(500),
    supabase
      .from("tasks")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(500),
    supabase.from("profiles").select("id").eq("is_banned", true).limit(200),
    supabase
      .from("creator_access_requests")
      .select(
        "id, user_id, org_name, contact, purpose, status, review_note, created_at, profiles(username, display_name)"
      )
      .order("updated_at", { ascending: false })
      .limit(100),
    supabase
      .from("support_tickets")
      .select(
        "id, user_id, category, subject, message, status, admin_reply, is_fake_claim, image_url, wait_until, updated_at, created_at, profiles(username, display_name, hide_name)"
      )
      .order("updated_at", { ascending: false })
      .limit(100),
    supabase
      .from("profiles")
      .select("id, username, display_name, trust_score, is_banned, completed_surveys_count, created_at")
      .lt("trust_score", 90)
      .order("trust_score", { ascending: true })
      .limit(50),
  ]);

  // Build server-side Fraud Radar from recent submissions + low-trust profiles
  const allSubs = subsRes.data ?? [];
  const deviceUsersByTask = new Map<string, Set<string>>();
  for (const s of allSubs) {
    const dh = typeof s.device_hash === "string" ? s.device_hash.trim() : "";
    if (!dh || dh.length < 6) continue;
    const key = `${s.task_id}:${dh}`;
    const set = deviceUsersByTask.get(key) ?? new Set<string>();
    set.add(String(s.user_id));
    deviceUsersByTask.set(key, set);
  }

  interface FraudEntry {
    userId: string;
    displayName: string;
    username: string;
    trustScore: number;
    isBanned: boolean;
    rejectedCount: number;
    sharedDeviceTasks: number;
    fastSubmissions: number;
    riskScore: number;
    riskLevel: "low" | "medium" | "high";
    reasons: string[];
  }
  const radarMap = new Map<string, FraudEntry>();
  const ensureEntry = (uid: string, name?: string, uname?: string, ts?: number, banned?: boolean) => {
    const existing = radarMap.get(uid);
    if (existing) return existing;
    const created: FraudEntry = {
      userId: uid,
      displayName: name || "Хэрэглэгч",
      username: uname || "",
      trustScore: typeof ts === "number" ? ts : 100,
      isBanned: Boolean(banned),
      rejectedCount: 0,
      sharedDeviceTasks: 0,
      fastSubmissions: 0,
      riskScore: 0,
      riskLevel: "low",
      reasons: [],
    };
    radarMap.set(uid, created);
    return created;
  };

  for (const p of riskProfilesRes.data ?? []) {
    ensureEntry(
      String(p.id),
      String(p.display_name ?? "Хэрэглэгч"),
      String(p.username ?? ""),
      Number(p.trust_score ?? 100),
      Boolean(p.is_banned)
    );
  }

  for (const s of allSubs) {
    const uid = String(s.user_id);
    const prof = (s.profiles as { display_name?: string } | null) ?? null;
    const entry = radarMap.get(uid);
    const isRejected = s.status === "rejected";
    const dur = Number(s.duration_sec ?? 0);
    const isFast = dur > 0 && dur < 10;
    const dh = typeof s.device_hash === "string" ? s.device_hash.trim() : "";
    const sharedCount =
      dh && dh.length >= 6 ? deviceUsersByTask.get(`${s.task_id}:${dh}`)?.size ?? 0 : 0;
    const isShared = sharedCount >= 2;

    if (entry || isRejected || isFast || isShared) {
      const target =
        entry ?? ensureEntry(uid, prof?.display_name ?? "Хэрэглэгч", "", 100, false);
      if (isRejected) target.rejectedCount += 1;
      if (isFast) target.fastSubmissions += 1;
      if (isShared) target.sharedDeviceTasks += 1;
    }
  }

  const fraudRadar = Array.from(radarMap.values())
    .map((e) => {
      const reasons: string[] = [];
      let score = 0;
      if (e.trustScore < 60) {
        score += 45;
        reasons.push(`Итгэлийн оноо бага (${e.trustScore}/100)`);
      } else if (e.trustScore < 85) {
        score += 20;
        reasons.push(`Итгэлийн оноо буурсан (${e.trustScore}/100)`);
      }
      if (e.sharedDeviceTasks > 0) {
        score += Math.min(40, e.sharedDeviceTasks * 25);
        reasons.push(`Ижил төхөөрөмжийн давхцал (${e.sharedDeviceTasks})`);
      }
      if (e.rejectedCount >= 2) {
        score += Math.min(35, e.rejectedCount * 12);
        reasons.push(`Татгалзсан оролдлого (${e.rejectedCount})`);
      }
      if (e.fastSubmissions > 0) {
        score += Math.min(25, e.fastSubmissions * 12);
        reasons.push(`Хэт хурдан (<10с) бөглөлт (${e.fastSubmissions})`);
      }
      const clamped = Math.min(100, score);
      const level: "low" | "medium" | "high" =
        clamped >= 55 ? "high" : clamped >= 25 ? "medium" : "low";
      return { ...e, riskScore: clamped, riskLevel: level, reasons };
    })
    .filter((e) => e.reasons.length > 0 || e.trustScore < 90)
    .sort((a, b) => b.riskScore - a.riskScore)
    .slice(0, 50);

  const pendingCountByTask = new Map<string, number>();
  for (const row of pendingSubsRes.data ?? []) {
    const tid = String(row.task_id ?? "");
    if (!tid) continue;
    pendingCountByTask.set(tid, (pendingCountByTask.get(tid) ?? 0) + 1);
  }

  // Supabase PostgREST often caps responses at db-max-rows (e.g. 1000).
  // Re-count exact pending submissions for refund-candidate tasks if truncated or errored.
  if (pendingSubsRes.error || (pendingSubsRes.data?.length ?? 0) >= 1000) {
    const candidateTaskIds = Array.from(
      new Set(
        (advRes.data ?? [])
          .filter(
            (o) =>
              o.published_task_id &&
              o.qpay_payment_id &&
              o.status !== "refunded" &&
              o.refund_status !== "completed"
          )
          .map((o) => String(o.published_task_id))
      )
    );
    await Promise.all(
      candidateTaskIds.map(async (tid) => {
        const { count, error: cntErr } = await supabase
          .from("task_submissions")
          .select("id", { count: "exact", head: true })
          .eq("task_id", tid)
          .eq("status", "pending");
        if (!cntErr && typeof count === "number") {
          pendingCountByTask.set(tid, count);
        }
      })
    );
  }

  const enrichedTasks = (tasksRes.data ?? []).map((t) => ({
    ...t,
    pending_count: pendingCountByTask.get(String(t.id)) ?? 0,
  }));

  return NextResponse.json(
    {
      ok: true,
      live: true,
      submissions: subsRes.data ?? [],
      redemptions: redsRes.data ?? [],
      promoCodes: promoRes.data ?? [],
      advertiserOrders: advRes.data ?? [],
      allTasks: enrichedTasks,
      bannedUserIds: (bannedRes.data ?? []).map((b) => String(b.id)),
      creatorRequests: creatorReqRes.data ?? [],
      supportTickets: ticketsRes.data ?? [],
      fraudRadar,
    },
    { headers: { "Cache-Control": "no-store, private" } }
  );
}

export async function POST(req: Request) {
  const blocked = await guardBrowserApiAsync(req, {
    scope: "admin-data",
    limit: 60,
    windowMs: 60_000,
    maxBytes: 65_536,
  });
  if (blocked) return blocked;

  if (!(await verifyAdminRequestAsync(req))) {
    return NextResponse.json(
      { ok: false, error: "Зөвхөн Админ хандах эрхтэй." },
      { status: 401 }
    );
  }

  const supabase = createSupabaseAdminClient();
  if (!supabase) {
    return NextResponse.json({ ok: true, live: false });
  }

  const parsed = await readJsonWithLimit<{
    action?: string;
    payload?: Record<string, unknown>;
  }>(req, 65_536);
  if (!parsed.ok) {
    return NextResponse.json(
      { ok: false, error: parsed.error },
      { status: parsed.status }
    );
  }

  const action = String(parsed.data.action ?? "");
  const payload = parsed.data.payload ?? {};

  try {
    if (action === "restore_trust_score") {
      const userId = String(payload.userId ?? "");
      if (!UUID_RE.test(userId)) {
        return NextResponse.json({ ok: false, error: "Буруу userId." }, { status: 400 });
      }
      const { error } = await supabase
        .from("profiles")
        .update({ trust_score: 100, last_trust_penalty_at: null })
        .eq("id", userId);
      if (error) {
        return NextResponse.json({ ok: false, error: "Сэргээж чадсангүй." }, { status: 500 });
      }
      return NextResponse.json({ ok: true, live: true });
    }

    if (action === "approve_submission" || action === "reject_submission") {
      const id = String(payload.id ?? "");
      if (!UUID_RE.test(id)) {
        return NextResponse.json({ ok: false, error: "Буруу ID." }, { status: 400 });
      }
      const { data: applied, error } = await supabase.rpc("review_submission", {
        p_submission_id: id,
        p_approve: action === "approve_submission",
      });
      if (error) {
        return NextResponse.json({ ok: false, error: "Үйлдэл амжилтгүй." }, { status: 400 });
      }
      if (!applied) {
        return NextResponse.json(
          { ok: false, error: "Хүсэлт аль хэдийн шийдвэрлэгдсэн эсвэл батлах боломжгүй байна." },
          { status: 409 }
        );
      }
      return NextResponse.json({ ok: true, live: true });
    }

    if (action === "mark_redemption_paid" || action === "refund_redemption") {
      const id = String(payload.id ?? "");
      if (!UUID_RE.test(id)) {
        return NextResponse.json({ ok: false, error: "Буруу ID." }, { status: 400 });
      }
      const deliveryNote = String(payload.deliveryNote ?? "").slice(0, 200);
      const { data: applied, error } = await supabase.rpc("review_redemption", {
        p_redemption_id: id,
        p_paid: action === "mark_redemption_paid",
        p_delivery_note: deliveryNote,
      });
      if (error) {
        return NextResponse.json({ ok: false, error: "Үйлдэл амжилтгүй." }, { status: 400 });
      }
      if (!applied) {
        return NextResponse.json(
          { ok: false, error: "Энэ таталтын хүсэлт аль хэдийн шийдвэрлэгдсэн байна." },
          { status: 409 }
        );
      }
      after(async () => {
        await notifyPayoutReviewed({
          redemptionId: id,
          paid: action === "mark_redemption_paid",
          deliveryNote,
        });
      });
      return NextResponse.json({ ok: true, live: true });
    }

    if (action === "create_task") {
      const title = String(payload.title ?? "").trim().slice(0, 140);
      const description = String(payload.description ?? "").trim().slice(0, 400);
      const category = String(payload.category ?? "social");
      const rewardPoints = Number(payload.rewardPoints ?? 0);
      const quotaTotal = Number(payload.quotaTotal ?? 100);
      const estimatedMinutes = Number(payload.estimatedMinutes ?? 2);
      const externalUrlRaw =
        typeof payload.externalUrl === "string"
          ? payload.externalUrl.trim()
          : "";
      if (externalUrlRaw) {
        const urlSafety = inspectTaskUrlSafety(externalUrlRaw);
        if (!urlSafety.ok) {
          return NextResponse.json(
            {
              ok: false,
              error: urlSafety.reasons[0] ?? "Сэжигтэй эсвэл фишинг холбоос хориотой.",
            },
            { status: 400 }
          );
        }
      }
      const externalUrl = externalUrlRaw
        ? sanitizeHttpUrl(externalUrlRaw)
        : undefined;

      const campaignSafety = inspectCampaignSafety({
        title,
        description,
        instructions: String(payload.instructions ?? description),
        questions: Array.isArray(payload.questions)
          ? (payload.questions as Array<{
              prompt?: string;
              options?: string[];
              trapExpectedValue?: string;
            }>).map((q) => ({
              prompt: String(q.prompt ?? ""),
              options: Array.isArray(q.options) ? q.options.map(String) : undefined,
              trapExpectedValue: q.trapExpectedValue,
            }))
          : undefined,
      });
      if (!campaignSafety.ok) {
        return NextResponse.json(
          {
            ok: false,
            error: campaignSafety.reason ?? "Хориотой линк эсвэл хувийн мэдээлэл илэрлээ.",
          },
          { status: 400 }
        );
      }

      if (
        !title ||
        !description ||
        !["survey", "social", "quiz"].includes(category) ||
        !Number.isFinite(rewardPoints) ||
        rewardPoints <= 0
      ) {
        return NextResponse.json(
          { ok: false, error: "Даалгаврын мэдээлэл буруу байна." },
          { status: 400 }
        );
      }

      const { error } = await supabase.from("tasks").insert({
        title,
        description,
        category,
        reward_points: Math.round(rewardPoints),
        quota_total: Math.max(1, Math.round(quotaTotal)),
        estimated_minutes: Math.max(1, Math.round(estimatedMinutes)),
        external_url: externalUrl ?? null,
        instructions: String(payload.instructions ?? description).slice(0, 1000),
        require_screenshot: Boolean(payload.requireScreenshot),
        verification_mode:
          typeof payload.verificationMode === "string"
            ? payload.verificationMode
            : null,
        target_handle:
          typeof payload.targetHandle === "string"
            ? payload.targetHandle.slice(0, 100)
            : null,
        telegram_channel:
          typeof payload.telegramChannel === "string"
            ? payload.telegramChannel.slice(0, 64)
            : null,
        target_age_group: String(payload.targetAgeGroup ?? "all"),
        target_occupation: String(payload.targetOccupation ?? "all"),
        platform: ["all", "mobile", "desktop"].includes(
          String(payload.platform ?? "")
        )
          ? String(payload.platform)
          : "all",
        questions: Array.isArray(payload.questions) ? payload.questions : null,
      });

      if (error) {
        return NextResponse.json({ ok: false, error: "Хадгалж чадсангүй." }, { status: 400 });
      }
      return NextResponse.json({ ok: true, live: true });
    }

    if (action === "create_promo") {
      const code = String(payload.code ?? "").trim().toUpperCase();
      const points = Number(payload.points ?? 0);
      const maxUses = Number(payload.maxUses ?? 0);
      if (!/^[A-Z0-9_-]{3,24}$/.test(code) || points <= 0 || maxUses <= 0) {
        return NextResponse.json({ ok: false, error: "Буруу промо өгөгдөл." }, { status: 400 });
      }
      const { error } = await supabase.from("promo_codes").insert({
        code,
        points: Math.round(points),
        max_uses: Math.round(maxUses),
        is_active: true,
      });
      if (error) {
        return NextResponse.json({ ok: false, error: "Промо код нэмж чадсангүй." }, { status: 400 });
      }
      return NextResponse.json({ ok: true, live: true });
    }

    if (action === "toggle_promo") {
      const id = String(payload.id ?? "");
      const isActive = Boolean(payload.isActive);
      if (!UUID_RE.test(id)) {
        return NextResponse.json({ ok: false, error: "Буруу ID." }, { status: 400 });
      }
      const { error } = await supabase
        .from("promo_codes")
        .update({ is_active: isActive })
        .eq("id", id);
      if (error) {
        return NextResponse.json({ ok: false, error: "Шинэчилж чадсангүй." }, { status: 400 });
      }
      return NextResponse.json({ ok: true, live: true });
    }

    if (action === "contact_order") {
      const id = String(payload.id ?? "");
      if (!UUID_RE.test(id)) {
        return NextResponse.json({ ok: false, error: "Буруу ID." }, { status: 400 });
      }
      const { data: updatedOrd, error } = await supabase
        .from("advertiser_orders")
        .update({ status: "contacted" })
        .eq("id", id)
        .in("status", ["new", "awaiting_payment"])
        .select("id")
        .maybeSingle();
      if (error) {
        return NextResponse.json({ ok: false, error: "Шинэчилж чадсангүй." }, { status: 400 });
      }
      if (!updatedOrd) {
        return NextResponse.json(
          {
            ok: false,
            error: "Зөвхөн шинэ эсвэл төлбөр хүлээгдэж буй захиалгыг 'Холбогдсон' болгох боломжтой.",
          },
          { status: 409 }
        );
      }
      return NextResponse.json({ ok: true, live: true });
    }

    if (action === "activate_order") {
      const id = String(payload.id ?? "");
      if (!UUID_RE.test(id)) {
        return NextResponse.json({ ok: false, error: "Буруу ID." }, { status: 400 });
      }
      const { data: existingOrd } = await supabase
        .from("advertiser_orders")
        .select("id, status")
        .eq("id", id)
        .in("status", ["awaiting_payment", "new", "paid_pending_review"])
        .neq("payment_method", "inquiry")
        .or("refund_status.is.null,refund_status.eq.none")
        .maybeSingle();
      if (!existingOrd) {
        return NextResponse.json(
          { ok: false, error: "Идэвхжүүлэх боломжтой захиалга олдсонгүй." },
          { status: 400 }
        );
      }
      const prevStatus = String(existingOrd.status);

      // Atomically claim the order first to prevent concurrent double-publish or refund race
      const { data: order } = await supabase
        .from("advertiser_orders")
        .update({ status: "live" })
        .eq("id", id)
        .eq("status", prevStatus)
        .neq("payment_method", "inquiry")
        .or("refund_status.is.null,refund_status.eq.none")
        .select("*")
        .maybeSingle();
      if (!order) {
        return NextResponse.json(
          { ok: false, error: "Идэвхжүүлэх боломжтой захиалга олдсонгүй." },
          { status: 400 }
        );
      }

      const cPayload = (order.campaign_payload ?? {}) as Record<string, unknown>;
      let publishedTaskId: string | null = null;

      if (order.package_type === "banner") {
        const rawBanner = (cPayload.banner_config ?? {}) as Record<string, unknown>;
        const bannerDays = normalizeBannerDays(cPayload.banner_days);
        const expiresAt = new Date(
          Date.now() + bannerDays * 24 * 60 * 60 * 1000
        ).toISOString();
        const cleanUrl = sanitizeSafeHref(String(rawBanner.targetUrl ?? "/advertise"));

        const forceOverwrite = Boolean(payload.forceOverwrite);
        const { data: existingBannerRow } = await supabase
          .from("site_settings")
          .select("value")
          .eq("key", "sponsor_banner")
          .maybeSingle();
        const curBanner = (existingBannerRow?.value ?? null) as {
          enabled?: boolean;
          expiresAt?: string;
          orderId?: string;
        } | null;
        const hasActiveUnexpiredBanner = Boolean(
          curBanner?.enabled &&
            String(curBanner.orderId ?? "") !== String(order.id) &&
            (!curBanner.expiresAt ||
              new Date(curBanner.expiresAt).getTime() > Date.now())
        );
        if (hasActiveUnexpiredBanner && !forceOverwrite) {
          await supabase
            .from("advertiser_orders")
            .update({ status: prevStatus })
            .eq("id", id);
          return NextResponse.json(
            {
              ok: false,
              code: "ACTIVE_BANNER_EXISTS",
              error:
                "Одоогоор хугацаа нь дуусаагүй идэвхтэй спонсор баннер байршиж байна. Эхлээд хуучин баннерыг хаах эсвэл дуусахыг хүлээнэ үү.",
            },
            { status: 409 }
          );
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
            .update({ status: prevStatus })
            .eq("id", id);
          return NextResponse.json(
            { ok: false, error: "Спонсор баннер нийтэлж чадсангүй." },
            { status: 400 }
          );
        }
      } else {
        let resolvedClosesAt: string | null = null;
        if (typeof cPayload.closes_at === "string" && cPayload.closes_at.trim()) {
          const closesMs = new Date(cPayload.closes_at.trim()).getTime();
          if (Number.isFinite(closesMs) && closesMs > Date.now()) {
            resolvedClosesAt = new Date(closesMs).toISOString();
          }
        }
        const qArr = Array.isArray(cPayload.questions) ? cPayload.questions : null;
        const { data: taskRow, error: taskErr } = await supabase
          .from("tasks")
          .insert({
            creator_id: order.creator_id ?? null,
            title: String(cPayload.title ?? order.org_name).slice(0, 140),
            description: String(cPayload.description ?? "").slice(0, 400),
            category: order.package_type === "survey" ? "survey" : "social",
            reward_points: Math.max(100, Number(cPayload.reward_points ?? 1500)),
            estimated_minutes:
              order.package_type === "survey"
                ? Math.max(2, Math.ceil((qArr?.length ?? 4) * 0.5))
                : 2,
            quota_total: Math.max(5, Number(order.participants_count ?? 10)),
            external_url:
              order.package_type === "survey"
                ? null
                : sanitizeHttpUrl(
                    typeof cPayload.external_url === "string"
                      ? cPayload.external_url
                      : undefined
                  ) ?? null,
            instructions: String(cPayload.description ?? "").slice(0, 1000),
            require_screenshot:
              order.package_type === "social" &&
              String(cPayload.verification_mode ?? "ai_proof") === "ai_proof",
            verification_mode:
              order.package_type === "social"
                ? String(cPayload.verification_mode ?? "ai_proof")
                : null,
            target_handle:
              typeof cPayload.target_handle === "string"
                ? cPayload.target_handle.slice(0, 100)
                : null,
            telegram_channel:
              typeof cPayload.telegram_channel === "string"
                ? cPayload.telegram_channel.slice(0, 64)
                : null,
            target_age_group: String(cPayload.target_age_group ?? "all"),
            target_occupation: String(cPayload.target_occupation ?? "all"),
            questions: order.package_type === "survey" ? qArr : null,
            closes_at: resolvedClosesAt,
            is_active: true,
          })
          .select("id")
          .single();
        if (taskErr || !taskRow) {
          await supabase
            .from("advertiser_orders")
            .update({ status: prevStatus })
            .eq("id", id);
          return NextResponse.json(
            { ok: false, error: "Даалгаврыг нийтэлж чадсангүй." },
            { status: 400 }
          );
        }
        publishedTaskId = String(taskRow.id);
      }

      if (publishedTaskId) {
        const { error: updErr } = await supabase
          .from("advertiser_orders")
          .update({ published_task_id: publishedTaskId })
          .eq("id", id);
        if (updErr) {
          return NextResponse.json(
            { ok: false, error: "Захиалгын төлөв шинэчилж чадсангүй." },
            { status: 400 }
          );
        }
      }
      return NextResponse.json({ ok: true, live: true });
    }

    if (action === "update_sponsor_banner") {
      const enabled = Boolean(payload.enabled);
      const rawBannerUrl = String(payload.targetUrl ?? "/advertise").trim();
      const bannerUrlSafety = inspectTaskUrlSafety(rawBannerUrl, {
        allowRelative: true,
      });
      if (!bannerUrlSafety.ok) {
        return NextResponse.json(
          { ok: false, error: bannerUrlSafety.reasons[0] ?? "Фишинг холбоос хориотой." },
          { status: 400 }
        );
      }
      const cleanUrl = sanitizeSafeHref(rawBannerUrl);
      if (enabled && !cleanUrl) {
        return NextResponse.json({ ok: false, error: "Буруу URL." }, { status: 400 });
      }
      // Preserve existing expiresAt / orderId unless explicitly provided
      const { data: existingSetting } = await supabase
        .from("site_settings")
        .select("value")
        .eq("key", "sponsor_banner")
        .maybeSingle();
      const prevVal = (existingSetting?.value ?? {}) as Record<string, unknown>;
      const resolvedExpiresAt =
        payload.expiresAt !== undefined
          ? typeof payload.expiresAt === "string" && payload.expiresAt.trim()
            ? payload.expiresAt.trim()
            : undefined
          : typeof prevVal.expiresAt === "string"
            ? prevVal.expiresAt
            : undefined;
      const resolvedOrderId =
        typeof prevVal.orderId === "string" ? prevVal.orderId : undefined;

      const bannerValue: Record<string, unknown> = {
        enabled,
        badge: String(payload.badge ?? "Спонсор").slice(0, 40),
        title: String(payload.title ?? "").slice(0, 180),
        ctaLabel: String(payload.ctaLabel ?? "Үзэх").slice(0, 40),
        targetUrl: cleanUrl ?? "/advertise",
        ...(resolvedExpiresAt ? { expiresAt: resolvedExpiresAt } : {}),
        ...(resolvedOrderId ? { orderId: resolvedOrderId } : {}),
      };
      const { error } = await supabase
        .from("site_settings")
        .upsert({ key: "sponsor_banner", value: bannerValue });
      if (error) {
        return NextResponse.json({ ok: false, error: "Хадгалж чадсангүй." }, { status: 400 });
      }
      return NextResponse.json({ ok: true, live: true });
    }

    if (action === "toggle_task") {
      const id = String(payload.id ?? "");
      if (!UUID_RE.test(id)) {
        return NextResponse.json({ ok: false, error: "Буруу ID." }, { status: 400 });
      }
      const { error } = await supabase
        .from("tasks")
        .update({ is_active: Boolean(payload.isActive) })
        .eq("id", id);
      if (error) {
        return NextResponse.json({ ok: false, error: "Шинэчилж чадсангүй." }, { status: 400 });
      }
      return NextResponse.json({ ok: true, live: true });
    }

    if (action === "delete_task") {
      const id = String(payload.id ?? "");
      if (!UUID_RE.test(id)) {
        return NextResponse.json({ ok: false, error: "Буруу ID." }, { status: 400 });
      }
      const { error } = await supabase.from("tasks").delete().eq("id", id);
      if (error) {
        return NextResponse.json({ ok: false, error: "Устгаж чадсангүй." }, { status: 400 });
      }
      return NextResponse.json({ ok: true, live: true });
    }

    if (action === "set_user_ban") {
      const userId = String(payload.userId ?? "");
      const isBanned = Boolean(payload.isBanned);
      if (!UUID_RE.test(userId)) {
        return NextResponse.json({ ok: false, error: "Буруу хэрэглэгчийн ID." }, { status: 400 });
      }
      if (!isBanned) {
        const { data: targetProfile } = await supabase
          .from("profiles")
          .select("deleted_at")
          .eq("id", userId)
          .maybeSingle();
        if (targetProfile?.deleted_at) {
          return NextResponse.json(
            { ok: false, error: "Устгагдсан бүртгэлийг сэргээх боломжгүй." },
            { status: 409 }
          );
        }
      }
      const updateQuery = supabase
        .from("profiles")
        .update({ is_banned: isBanned })
        .eq("id", userId);
      const { data: updatedProf, error } = isBanned
        ? await updateQuery.select("id").maybeSingle()
        : await updateQuery.is("deleted_at", null).select("id").maybeSingle();
      if (error) {
        return NextResponse.json({ ok: false, error: "Төлөв өөрчилж чадсангүй." }, { status: 400 });
      }
      if (!isBanned && !updatedProf) {
        return NextResponse.json(
          { ok: false, error: "Устгагдсан бүртгэлийг сэргээх боломжгүй." },
          { status: 409 }
        );
      }
      // Immediately block/unblock Auth session tokens as well
      await supabase.auth.admin
        .updateUserById(userId, {
          ban_duration: isBanned ? "876000h" : "none",
        })
        .catch(() => {});
      return NextResponse.json({ ok: true, live: true });
    }

    if (action === "review_creator_request") {
      const id = String(payload.id ?? "");
      const decision = String(payload.decision ?? "");
      const reviewNote = String(payload.reviewNote ?? "").trim().slice(0, 240);
      if (!UUID_RE.test(id) || !["approved", "rejected"].includes(decision)) {
        return NextResponse.json({ ok: false, error: "Буруу хүсэлтийн мэдээлэл." }, { status: 400 });
      }

      const { data: reqRow } = await supabase
        .from("creator_access_requests")
        .select("id, user_id")
        .eq("id", id)
        .maybeSingle();

      if (!reqRow) {
        return NextResponse.json({ ok: false, error: "Хүсэлт олдсонгүй." }, { status: 404 });
      }

      const { error: reqErr } = await supabase
        .from("creator_access_requests")
        .update({
          status: decision,
          review_note: reviewNote || null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", id);

      if (reqErr) {
        return NextResponse.json({ ok: false, error: "Хүсэлт шинэчилж чадсангүй." }, { status: 400 });
      }

      const { error: profErr } = await supabase
        .from("profiles")
        .update({ can_create_campaigns: decision === "approved" })
        .eq("id", reqRow.user_id);

      if (profErr) {
        return NextResponse.json({ ok: false, error: "Эрх олгож чадсангүй." }, { status: 400 });
      }

      return NextResponse.json({ ok: true, live: true });
    }

    if (action === "reply_support_ticket") {
      const id = String(payload.id ?? "");
      const adminReply = String(payload.adminReply ?? "").trim().slice(0, 600);
      const rawStatus = String(payload.status ?? "resolved").trim();
      const nextStatus = ["resolved", "rejected", "waiting_offerwall"].includes(
        rawStatus
      )
        ? rawStatus
        : "resolved";
      const markAsFake = Boolean(payload.markAsFake);

      if (!UUID_RE.test(id) || adminReply.length < 2) {
        return NextResponse.json(
          { ok: false, error: "Хүчинтэй хариу бичнэ үү." },
          { status: 400 }
        );
      }

      const { data: existingTicket } = await supabase
        .from("support_tickets")
        .select("id, user_id, is_fake_claim")
        .eq("id", id)
        .maybeSingle();

      if (!existingTicket) {
        return NextResponse.json(
          { ok: false, error: "Хүсэлт олдсонгүй." },
          { status: 404 }
        );
      }

      const waitUntilIso =
        nextStatus === "waiting_offerwall"
          ? new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString()
          : null;

      const { error } = await supabase
        .from("support_tickets")
        .update({
          status: nextStatus,
          admin_reply: adminReply,
          is_fake_claim: markAsFake ? true : Boolean(existingTicket.is_fake_claim),
          wait_until: waitUntilIso,
          updated_at: new Date().toISOString(),
        })
        .eq("id", id);

      if (error) {
        return NextResponse.json(
          { ok: false, error: "Хүсэлтэд хариу бичиж чадсангүй." },
          { status: 400 }
        );
      }

      if (markAsFake && !existingTicket.is_fake_claim && existingTicket.user_id) {
        const { data: userProf } = await supabase
          .from("profiles")
          .select("hidden_rank_score")
          .eq("id", String(existingTicket.user_id))
          .maybeSingle();
        if (userProf) {
          const nextRank = Math.max(
            0,
            Number(userProf.hidden_rank_score ?? 0) - 40
          );
          await supabase
            .from("profiles")
            .update({ hidden_rank_score: nextRank })
            .eq("id", String(existingTicket.user_id));
        }
      }

      return NextResponse.json({ ok: true, live: true });
    }

    if (action === "complete_bank_refund") {
      const id = String(payload.id ?? "");
      const rawRefundedMnt = Number(payload.refundedMnt ?? 0);
      const refundedMnt =
        Number.isFinite(rawRefundedMnt) && rawRefundedMnt >= 0
          ? Math.round(rawRefundedMnt)
          : 0;
      const rawRefundMode = String(payload.refundMode ?? "bank").trim();
      if (rawRefundMode !== "bank") {
        return NextResponse.json(
          {
            ok: false,
            error:
              "Онооны буцаалтыг энэ үйлдлээр баталгаажуулах боломжгүй (зөвхөн банкны шилжүүлгийн буцаалт).",
          },
          { status: 400 }
        );
      }
      const refundMode = "bank";
      const refundNote = String(payload.refundNote ?? "").trim().slice(0, 400);
      if (!UUID_RE.test(id)) {
        return NextResponse.json({ ok: false, error: "Буруу захиалгын ID." }, { status: 400 });
      }
      const { data: ordRow } = await supabase
        .from("advertiser_orders")
        .select(
          "id, status, payment_method, estimated_price_mnt, refund_status, refund_lock_at, refunded_mnt, ebarimt_status, qpay_ebarimt_id, ebarimt_lock_at, package_type, published_task_id"
        )
        .eq("id", id)
        .maybeSingle();

      if (!ordRow) {
        return NextResponse.json(
          { ok: false, error: "Захиалга олдсонгүй." },
          { status: 404 }
        );
      }
      if (ordRow.status === "refunded" || ordRow.refund_status === "completed") {
        return NextResponse.json(
          { ok: false, error: "Энэ захиалгын буцаалт аль хэдийн батлагдсан байна." },
          { status: 409 }
        );
      }
      if (ordRow.refund_status === "processing") {
        return NextResponse.json(
          {
            ok: false,
            code: "REFUND_IN_PROGRESS",
            error:
              "Энэ захиалгын QPay буцаалт одоо хийгдэж байна. Түр хүлээгээд дахин шалгана уу.",
          },
          { status: 409 }
        );
      }
      if (ordRow.ebarimt_status === "issued" || ordRow.qpay_ebarimt_id === "ISSUING") {
        return NextResponse.json(
          {
            ok: false,
            code: "EBARIMT_MUST_CANCEL_FIRST",
            error:
              "Энэ захиалгын e-Баримт идэвхтэй (issued) эсвэл үүсгэгдэж байна. Банкны буцаалт батлахаас өмнө эхлээд e-Баримтыг цуцална уу.",
          },
          { status: 409 }
        );
      }
      if (ordRow.payment_method === "points_instant") {
        return NextResponse.json(
          {
            ok: false,
            error: "Оноогоор төлсөн захиалгад банкны шилжүүлгийн буцаалт хийх боломжгүй.",
          },
          { status: 409 }
        );
      }
      const isPaidOrRequested =
        ordRow.status === "live" ||
        ordRow.status === "completed" ||
        ordRow.status === "paid_pending_review" ||
        ordRow.refund_status === "requested";
      if (!isPaidOrRequested || ordRow.payment_method === "inquiry") {
        return NextResponse.json(
          {
            ok: false,
            error: "Төлбөр баталгаажаагүй захиалгад банкны буцаалт баталгаажуулах боломжгүй.",
          },
          { status: 409 }
        );
      }

      const maxRefundableMnt = Math.max(0, Number(ordRow.estimated_price_mnt ?? 0));
      const rawAuthoritativeMnt =
        Number(ordRow.refunded_mnt ?? 0) > 0
          ? Number(ordRow.refunded_mnt)
          : refundedMnt;
      const authoritativeRefundedMnt =
        maxRefundableMnt > 0
          ? Math.min(maxRefundableMnt, Math.max(0, Math.round(rawAuthoritativeMnt)))
          : Math.max(0, Math.round(rawAuthoritativeMnt));

      const refundUpdatePayload: Record<string, unknown> = {
        status: "refunded",
        refund_status: "completed",
        refund_lock_at: null,
        refunded_mnt: authoritativeRefundedMnt,
        refund_mode: refundMode,
        refund_note: refundNote || "Банкны шилжүүлгээр буцаагдлаа",
      };
      const refundOrGuard = "and(or(refund_status.is.null,refund_status.eq.none,refund_status.eq.requested),or(ebarimt_status.is.null,ebarimt_status.neq.issued),or(qpay_ebarimt_id.is.null,qpay_ebarimt_id.neq.ISSUING))";

      const { data: updatedRefundOrd, error } = await supabase
        .from("advertiser_orders")
        .update(refundUpdatePayload)
        .eq("id", id)
        .neq("status", "refunded")
        .or(refundOrGuard)
        .select("id")
        .maybeSingle();
      if (error) {
        return NextResponse.json(
          { ok: false, error: "Буцаалтын бүртгэл шинэчилж чадсангүй." },
          { status: 400 }
        );
      }
      if (!updatedRefundOrd) {
        return NextResponse.json(
          {
            ok: false,
            code: "EBARIMT_MUST_CANCEL_FIRST",
            error:
              "Захиалгын төлөв өөрчлөгдсөн эсвэл e-Баримт идэвхтэй/үүсгэгдэж байгаа тул буцаалт баталгаажуулж чадсангүй.",
          },
          { status: 409 }
        );
      }
      if (ordRow?.published_task_id) {
        const taskId = String(ordRow.published_task_id);
        const nowIso = new Date().toISOString();
        const [
          { data: linkedTask },
          { count: pendingCount, error: pendingErr },
        ] = await Promise.all([
          supabase
            .from("tasks")
            .select("quota_total, quota_used")
            .eq("id", taskId)
            .maybeSingle(),
          supabase
            .from("task_submissions")
            .select("id", { count: "exact", head: true })
            .eq("task_id", taskId)
            .eq("status", "pending"),
        ]);
        if (linkedTask) {
          const taskUpdatePayload: Record<string, unknown> = {
            is_active: false,
            closes_at: nowIso,
            updated_at: nowIso,
          };
          if (!pendingErr && typeof pendingCount === "number") {
            taskUpdatePayload.quota_total = Math.min(
              Math.max(0, Number(linkedTask.quota_total ?? 0)),
              Math.max(0, Number(linkedTask.quota_used ?? 0)) +
                Math.max(0, pendingCount)
            );
          } else {
            console.error(
              "[admin/data] Failed to count pending submissions during complete_bank_refund; preserving quota_total",
              { taskId, orderId: id, code: pendingErr?.code }
            );
          }
          await supabase
            .from("tasks")
            .update(taskUpdatePayload)
            .eq("id", taskId);
        }
      }
      if (ordRow?.package_type === "banner") {
        const { data: bannerRow } = await supabase
          .from("site_settings")
          .select("value")
          .eq("key", "sponsor_banner")
          .maybeSingle();
        const curBanner = (bannerRow?.value ?? null) as Record<string, unknown> | null;
        if (curBanner?.enabled && String(curBanner.orderId ?? "") === id) {
          await supabase
            .from("site_settings")
            .upsert({
              key: "sponsor_banner",
              value: { ...curBanner, enabled: false },
            });
        }
      }
      return NextResponse.json({ ok: true, live: true });
    }

    if (action === "mark_ebarimt_cancelled") {
      const id = String(payload.id ?? "");
      const note = String(payload.note ?? "").trim().slice(0, 240);
      if (!UUID_RE.test(id)) {
        return NextResponse.json({ ok: false, error: "Буруу захиалгын ID." }, { status: 400 });
      }
      const { data: ordRow } = await supabase
        .from("advertiser_orders")
        .select("id, ebarimt_status, qpay_ebarimt_id, ebarimt_lock_at")
        .eq("id", id)
        .maybeSingle();
      if (!ordRow) {
        return NextResponse.json(
          { ok: false, error: "Захиалга олдсонгүй." },
          { status: 404 }
        );
      }
      if (ordRow.qpay_ebarimt_id === "ISSUING") {
        return NextResponse.json(
          { ok: false, code: "EBARIMT_ISSUING_LOCKED", error: "e-Баримтын төлөв баталгаажаагүй байна. QPay дээр шалгана уу." },
          { status: 409 }
        );
      }
      if (ordRow.ebarimt_status === "cancelled") {
        return NextResponse.json(
          { ok: false, error: "Энэ захиалгын e-Баримт аль хэдийн цуцлагдсан байна." },
          { status: 409 }
        );
      }
      if (ordRow.ebarimt_status !== "issued") {
        return NextResponse.json(
          { ok: false, error: "Энэ захиалгад цуцлах идэвхтэй e-Баримт байхгүй байна." },
          { status: 409 }
        );
      }

      // P0-5 & P0-7: NEVER wipe qpay_ebarimt_id / ebarimt_ddtd / qpay_ebarimt_data, and NEVER clobber refund_note!
      const { data: cancelledOrd, error } = await supabase
        .from("advertiser_orders")
        .update({
          ebarimt_status: "cancelled",
          ebarimt_cancelled_at: new Date().toISOString(),
          ebarimt_note: note || "Гараар цуцлагдсан (ebarimt.mn)",
          ebarimt_lock_at: null,
        })
        .eq("id", id)
        .eq("ebarimt_status", "issued")
        .select("id")
        .maybeSingle();
      if (error) {
        return NextResponse.json(
          { ok: false, error: "e-Баримтын төлөв шинэчилж чадсангүй." },
          { status: 400 }
        );
      }
      if (!cancelledOrd) {
        return NextResponse.json(
          { ok: false, error: "Энэ захиалгын e-Баримтын төлөв өөрчлөгдсөн байна." },
          { status: 409 }
        );
      }
      return NextResponse.json({ ok: true, live: true });
    }

    return NextResponse.json({ ok: false, error: "Тодорхойгүй үйлдэл." }, { status: 400 });
  } catch {
    return NextResponse.json({ ok: false, error: "Серверийн алдаа." }, { status: 500 });
  }
}
