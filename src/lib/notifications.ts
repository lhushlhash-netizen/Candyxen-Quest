import { createSupabaseAdminClient } from "@/lib/supabase/server";

export interface DispatchResult {
  ok: boolean;
  sent: boolean;
  provider: string;
  mode?: "unconfigured";
  error?: string;
}

export function isEmailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim());
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildBrandedEmailHtml(params: {
  title: string;
  bodyLines: string[];
  badge?: string;
  ctaLabel?: string;
  ctaUrl?: string;
}): string {
  const safeTitle = escapeHtml(params.title);
  const safeBadge = params.badge ? escapeHtml(params.badge) : "CANDYXEN QUEST";
  const paragraphs = params.bodyLines
    .map(
      (line) =>
        `<p style="margin:0 0 12px;color:#d4d4d8;font-size:14px;line-height:1.6;">${escapeHtml(line)}</p>`
    )
    .join("");
  const ctaBlock =
    params.ctaLabel && params.ctaUrl
      ? `<div style="margin:24px 0 8px;">
           <a href="${escapeHtml(params.ctaUrl)}" style="display:inline-block;background:#e5c17b;color:#000000;text-decoration:none;font-weight:700;font-size:13px;padding:12px 24px;border-radius:999px;">
             ${escapeHtml(params.ctaLabel)}
           </a>
         </div>`
      : "";

  return `<!DOCTYPE html>
<html lang="mn">
  <body style="margin:0;padding:24px;background:#000000;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;margin:0 auto;background:#09090b;border:1px solid #27272a;border-radius:16px;overflow:hidden;">
      <tr>
        <td style="padding:28px 28px 20px;">
          <div style="display:inline-block;font-size:11px;font-weight:700;letter-spacing:0.08em;color:#e5c17b;margin-bottom:14px;">${safeBadge}</div>
          <h1 style="margin:0 0 14px;font-size:20px;line-height:1.3;color:#ffffff;font-weight:800;">${safeTitle}</h1>
          ${paragraphs}
          ${ctaBlock}
        </td>
      </tr>
      <tr>
        <td style="padding:14px 28px;border-top:1px solid #18181b;font-size:11px;color:#71717a;">
          quest.candyxen.com · Энэхүү захидлыг системээс автоматаар илгээв.
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export async function sendTransactionalEmail(params: {
  to: string;
  subject: string;
  html: string;
  text: string;
}): Promise<DispatchResult> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    return {
      ok: false,
      sent: false,
      provider: "resend",
      mode: "unconfigured",
    };
  }

  const from =
    process.env.EMAIL_FROM?.trim() ||
    "CandyXen Quest <no-reply@quest.candyxen.com>";

  try {
    const resp = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(8_000),
      body: JSON.stringify({
        from,
        to: [params.to.trim()],
        subject: params.subject,
        html: params.html,
        text: params.text,
      }),
    });

    if (!resp.ok) {
      return {
        ok: false,
        sent: false,
        provider: "resend",
        error: `Resend HTTP ${resp.status}`,
      };
    }

    return { ok: true, sent: true, provider: "resend" };
  } catch {
    return {
      ok: false,
      sent: false,
      provider: "resend",
      error: "Email network error",
    };
  }
}

export async function notifyPayoutReviewed(params: {
  userId?: string;
  redemptionId?: string;
  paid: boolean;
  rewardTitle?: string;
  deliveryNote?: string;
}): Promise<void> {
  if (!isEmailConfigured()) return;
  const supabase = createSupabaseAdminClient();
  if (!supabase) return;

  try {
    let userId = params.userId ?? "";
    let rewardTitle = params.rewardTitle ?? "Шагнал";
    if (!userId && params.redemptionId) {
      const { data: red } = await supabase
        .from("redemptions")
        .select("user_id, reward_title")
        .eq("id", params.redemptionId)
        .maybeSingle();
      if (!red?.user_id) return;
      userId = String(red.user_id);
      if (red.reward_title) rewardTitle = String(red.reward_title);
    }
    if (!userId) return;

    const { data: userRes } = await supabase.auth.admin.getUserById(userId);
    const email = userRes?.user?.email?.trim() ?? "";
    if (!email) return;

    const noteLine = params.deliveryNote?.trim()
      ? `Тайлбар: ${params.deliveryNote.trim()}`
      : "";
    const siteUrl =
      process.env.NEXT_PUBLIC_SITE_URL?.trim() || "https://quest.candyxen.com";
    const subject = params.paid
      ? `Шагнал олгогдлоо: ${rewardTitle}`
      : `Шагнал татах хүсэлт буцаагдлаа: ${rewardTitle}`;
    const bodyLines = params.paid
      ? [
          `Таны "${rewardTitle}" таталтын хүсэлт амжилттай баталгаажиж олгогдлоо.`,
          ...(noteLine ? [noteLine] : []),
          "Дэлгэрэнгүй түүхээ Хэтэвч хэсгээс шалгана уу.",
        ]
      : [
          `Таны "${rewardTitle}" таталтын хүсэлт буцаагдаж, оноо таны хэтэвчинд бүрэн орлоо.`,
          ...(noteLine ? [noteLine] : []),
          "Асуух зүйл байвал Тусламж хэсгээр холбогдоно уу.",
        ];

    await sendTransactionalEmail({
      to: email,
      subject,
      html: buildBrandedEmailHtml({
        badge: params.paid ? "ОЛГОГДЛОО" : "БУЦААГДЛАА",
        title: subject,
        bodyLines,
        ctaLabel: "Хэтэвч нээх",
        ctaUrl: `${siteUrl}/wallet`,
      }),
      text: `${subject}\n\n${bodyLines.join("\n")}\n${siteUrl}/wallet`,
    });
  } catch {
    // Non-blocking notification failure must never break payout flows
  }
}

export async function notifyAdvertiserOrderPaid(params: {
  contact: string;
  title: string;
  amountMnt: number;
  refCode: string;
}): Promise<void> {
  if (!isEmailConfigured()) return;
  const contact = params.contact.trim();
  if (!contact || !contact.includes("@")) return;

  const siteUrl =
    process.env.NEXT_PUBLIC_SITE_URL?.trim() || "https://quest.candyxen.com";
  const amountStr = `${params.amountMnt.toLocaleString("en-US")} ₮`;
  const subject = `QPay төлбөр баталгаажлаа: ${params.refCode}`;
  const bodyLines = [
    `Таны "${params.title}" захиалгын ${amountStr} төлбөр QPay-ээр амжилттай баталгаажиж идэвхэжлээ.`,
    `Лавлах код: ${params.refCode}`,
    "Үр дүн, явцыг Судалгаа удирдах хэсгээс шууд хянаарай.",
  ];

  await sendTransactionalEmail({
    to: contact,
    subject,
    html: buildBrandedEmailHtml({
      badge: "QPAY БАТАЛГААЖЛАА",
      title: subject,
      bodyLines,
      ctaLabel: "Захиалга удирдах",
      ctaUrl: `${siteUrl}/advertise/manage`,
    }),
    text: `${subject}\n\n${bodyLines.join("\n")}\n${siteUrl}/advertise/manage`,
  });
}

export async function notifyEbarimtIssued(params: {
  contact: string;
  title: string;
  refCode: string;
  ddtd?: string;
  ebarimtId: string;
  lottery?: string;
  amountMnt: number;
  vatAmountMnt?: number;
  receiverType: "CITIZEN" | "COMPANY";
  receiver?: string;
}): Promise<void> {
  if (!isEmailConfigured()) return;
  const contact = params.contact.trim();
  if (!contact || !contact.includes("@")) return;

  const siteUrl =
    process.env.NEXT_PUBLIC_SITE_URL?.trim() || "https://quest.candyxen.com";
  const amountStr = `${Math.round(params.amountMnt).toLocaleString("en-US")} ₮`;
  const vatStr = `${Math.round(params.vatAmountMnt ?? 0).toLocaleString("en-US")} ₮`;
  const subject = `e-Баримт олгогдлоо: ${params.refCode}`;
  const bodyLines = [
    `Таны "${params.title}" захиалгын цахим татварын баримт (eBarimt 3.0) амжилттай бүртгэгдлээ.`,
    `Лавлах код: ${params.refCode} · Дүн: ${amountStr} · НӨАТ: ${vatStr}`,
    ...(params.ddtd ? [`ДДТД (33 орон): ${params.ddtd}`] : [`Баримтын ID: ${params.ebarimtId}`]),
    ...(params.lottery ? [`Сугалааны дугаар: ${params.lottery}`] : []),
    `Төрөл: ${params.receiverType === "COMPANY" ? "Байгууллага (B2B)" : "Хувь хүн (B2C)"}${params.receiver ? ` · Хүлээн авагч: ${params.receiver}` : ""}`,
    "QR код болон дэлгэрэнгүй баримтаа Судалгаа удирдах самбараас хэзээ ч нээж хэвлэх боломжтой.",
  ];

  await sendTransactionalEmail({
    to: contact,
    subject,
    html: buildBrandedEmailHtml({
      badge: "E-БАРИМТ 3.0",
      title: subject,
      bodyLines,
      ctaLabel: "Баримт харах",
      ctaUrl: `${siteUrl}/advertise/manage`,
    }),
    text: `${subject}\n\n${bodyLines.join("\n")}\n${siteUrl}/advertise/manage`,
  });
}

export async function notifyEbarimtCancelled(params: {
  contact: string;
  title: string;
  refCode: string;
  ddtd?: string;
  ebarimtId?: string;
  note?: string;
}): Promise<void> {
  if (!isEmailConfigured()) return;
  const contact = params.contact.trim();
  if (!contact || !contact.includes("@")) return;

  const siteUrl =
    process.env.NEXT_PUBLIC_SITE_URL?.trim() || "https://quest.candyxen.com";
  const subject = `e-Баримт цуцлагдлаа: ${params.refCode}`;
  const bodyLines = [
    `Таны "${params.title}" (${params.refCode}) захиалгад олгогдсон e-Баримт цуцлагдлаа (CANCELLED).`,
    ...(params.ddtd ? [`Цуцлагдсан ДДТД: ${params.ddtd}`] : params.ebarimtId ? [`Цуцлагдсан баримтын ID: ${params.ebarimtId}`] : []),
    ...(params.note ? [`Тэмдэглэл: ${params.note}`] : []),
    "Асуух зүйл байвал Тусламж хэсгээр холбогдоно уу.",
  ];

  await sendTransactionalEmail({
    to: contact,
    subject,
    html: buildBrandedEmailHtml({
      badge: "E-БАРИМТ ЦУЦЛАГДЛАА",
      title: subject,
      bodyLines,
      ctaLabel: "Захиалга харах",
      ctaUrl: `${siteUrl}/advertise/manage`,
    }),
    text: `${subject}\n\n${bodyLines.join("\n")}\n${siteUrl}/advertise/manage`,
  });
}
