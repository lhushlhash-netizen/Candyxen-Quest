import "server-only";
import crypto from "node:crypto";

export type G2BulkRewardMapping =
  | {
      kind: "game";
      game: "mlbb_br" | "pubgm" | "freefire_global" | "genshin";
      catalogueName: string;
      needsServerId: boolean;
    }
  | {
      kind: "product";
      productId: number;
      title: string;
    };

export const G2BULK_REWARD_MAP: Record<string, G2BulkRewardMapping> = {
  mlbb_55: {
    kind: "game",
    game: "mlbb_br",
    catalogueName: "55",
    needsServerId: true,
  },
  mlbb_86: {
    kind: "game",
    game: "mlbb_br",
    catalogueName: "86",
    needsServerId: true,
  },
  mlbb_wdp: {
    kind: "game",
    game: "mlbb_br",
    catalogueName: "Weekly Diamond Pass",
    needsServerId: true,
  },
  mlbb_172: {
    kind: "game",
    game: "mlbb_br",
    catalogueName: "172",
    needsServerId: true,
  },
  pubg_60: {
    kind: "game",
    game: "pubgm",
    catalogueName: "60",
    needsServerId: false,
  },
  pubg_325: {
    kind: "game",
    game: "pubgm",
    catalogueName: "325",
    needsServerId: false,
  },
  ff_110: {
    kind: "game",
    game: "freefire_global",
    catalogueName: "110",
    needsServerId: false,
  },
  ff_310: {
    kind: "game",
    game: "freefire_global",
    // G2Bulk live freefire_global catalogue sells 341 Diamonds in place of 310
    catalogueName: "341",
    needsServerId: false,
  },
  genshin_60: {
    kind: "game",
    game: "genshin",
    catalogueName: "60",
    needsServerId: true,
  },
  genshin_welkin: {
    kind: "game",
    game: "genshin",
    catalogueName: "Blessing",
    needsServerId: true,
  },
  valorant_5eur: {
    kind: "product",
    productId: 1222,
    title: "Riot Cash 5 EUR",
  },
};

export function isG2BulkRewardKey(rewardKey: string): boolean {
  return rewardKey in G2BULK_REWARD_MAP;
}

export function getG2BulkConfig() {
  const apiKey = process.env.G2BULK_API_KEY?.trim() || "";
  const baseUrl = (
    process.env.G2BULK_BASE_URL?.trim() || "https://api.g2bulk.com"
  ).replace(/\/+$/, "");
  const webhookSecret = process.env.G2BULK_WEBHOOK_SECRET?.trim() || "";
  return { apiKey, baseUrl, webhookSecret };
}

export function isG2BulkConfigured(): boolean {
  return Boolean(getG2BulkConfig().apiKey);
}

/**
 * Generates a deterministic 36-character RFC-4122 UUID v4-shaped key for
 * G2Bulk's `X-Idempotency-Key` header (retains 30-minute deduplication window).
 */
export function buildIdempotencyUuid(seed: string): string {
  const hash = crypto
    .createHash("sha256")
    .update(`g2bulk:${seed}`)
    .digest("hex");
  const p1 = hash.slice(0, 8);
  const p2 = hash.slice(8, 12);
  const p3 = `4${hash.slice(13, 16)}`;
  const variantNibble = (8 + (parseInt(hash.slice(16, 17), 16) % 4)).toString(
    16
  );
  const p4 = `${variantNibble}${hash.slice(17, 20)}`;
  const p5 = hash.slice(20, 32);
  return `${p1}-${p2}-${p3}-${p4}-${p5}`;
}

function normalizeGenshinServer(rawServer?: string): string {
  const clean = (rawServer ?? "").trim().toLowerCase();
  if (!clean || clean.includes("asia")) return "Asia";
  if (clean.includes("eu")) return "Europe";
  if (
    clean.includes("na") ||
    clean.includes("america") ||
    clean.includes("us")
  ) {
    return "America";
  }
  if (
    clean.includes("tw") ||
    clean.includes("hk") ||
    clean.includes("mo")
  ) {
    return "TW_HK_MO";
  }
  return "Asia";
}

export function parseG2BulkDestination(
  rewardKey: string,
  destination: string
):
  | {
      ok: true;
      kind: "game";
      game: G2BulkRewardMapping & { kind: "game" };
      playerId: string;
      serverId?: string;
    }
  | {
      ok: true;
      kind: "product";
      product: G2BulkRewardMapping & { kind: "product" };
      recipientNote: string;
    }
  | { ok: false; error: string } {
  const mapping = G2BULK_REWARD_MAP[rewardKey];
  if (!mapping) {
    return {
      ok: false,
      error: `Энэ шагнал (${rewardKey}) автомат олголтод дэмжигдэхгүй.`,
    };
  }

  const clean = destination.trim();
  if (mapping.kind === "product") {
    return {
      ok: true,
      kind: "product",
      product: mapping,
      recipientNote: clean.slice(0, 120),
    };
  }

  if (mapping.game === "mlbb_br") {
    const match = clean.match(/(\d{5,14})\s*[\(\s,/:|-]+(\d{3,6})/);
    if (!match) {
      return {
        ok: false,
        error:
          "MLBB Player ID болон Zone ID (жнь: 443698397 (3945)) формат буруу байна.",
      };
    }
    return {
      ok: true,
      kind: "game",
      game: mapping,
      playerId: match[1],
      serverId: match[2],
    };
  }

  if (mapping.game === "genshin") {
    const uidMatch = clean.match(/(\d{8,12})/);
    if (!uidMatch) {
      return {
        ok: false,
        error: "Genshin Impact UID (8–12 оронтой тоо) буруу байна.",
      };
    }
    const serverMatch = clean.match(/\(([^)]+)\)|\b(asia|eu|europe|na|america|tw_hk_mo|tw|hk|mo)\b/i);
    const rawSrv = serverMatch ? (serverMatch[1] ?? serverMatch[2]) : "Asia";
    return {
      ok: true,
      kind: "game",
      game: mapping,
      playerId: uidMatch[1],
      serverId: normalizeGenshinServer(rawSrv),
    };
  }

  const idMatch = clean.match(/(\d{5,15})/);
  if (!idMatch) {
    return {
      ok: false,
      error: "Тоглогчийн тоон ID олдсонгүй.",
    };
  }
  return {
    ok: true,
    kind: "game",
    game: mapping,
    playerId: idMatch[1],
  };
}

async function g2bulkFetch<T>(
  path: string,
  options: {
    method?: "GET" | "POST";
    body?: unknown;
    auth?: boolean;
    idempotencyKey?: string;
    timeoutMs?: number;
  } = {}
): Promise<{ ok: boolean; status: number; data: T }> {
  const { apiKey, baseUrl } = getG2BulkConfig();
  const requireAuth = options.auth !== false;
  if (requireAuth && !apiKey) {
    throw new Error("G2BULK_API_KEY_MISSING");
  }

  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  if (requireAuth || apiKey) {
    headers["X-API-Key"] = apiKey;
  }
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (options.idempotencyKey && options.idempotencyKey.length === 36) {
    headers["X-Idempotency-Key"] = options.idempotencyKey;
  }

  const resp = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(options.timeoutMs ?? 12_000),
  });

  const data = (await resp.json().catch(() => ({}))) as T;
  return { ok: resp.ok, status: resp.status, data };
}

export interface G2BulkAccountInfo {
  success: boolean;
  userId?: string | number;
  firstName?: string;
  email?: string;
  balanceUsd: number;
}

export async function getG2BulkAccount(): Promise<G2BulkAccountInfo> {
  const { ok, status, data } = await g2bulkFetch<{
    success?: boolean;
    user_id?: string | number;
    first_name?: string;
    email?: string;
    balance?: number | string;
    message?: string;
  }>("/v1/getMe", { method: "GET", auth: true });

  if (!ok || data.success === false) {
    throw new Error(data.message || `G2BULK_GETME_FAILED:${status}`);
  }

  return {
    success: true,
    userId: data.user_id,
    firstName: data.first_name,
    email: data.email,
    balanceUsd: Number(data.balance ?? 0) || 0,
  };
}

export interface G2BulkCatalogueItem {
  id: number;
  name: string;
  amount: number;
}

export async function getG2BulkCatalogue(
  gameCode: string
): Promise<G2BulkCatalogueItem[]> {
  const { ok, status, data } = await g2bulkFetch<{
    catalogues?: Array<{ id?: number; name?: string; amount?: number | string }>;
    data?: Array<{ id?: number; name?: string; amount?: number | string }>;
    message?: string;
  }>(`/v1/games/${encodeURIComponent(gameCode)}/catalogue`, {
    method: "GET",
    auth: false,
  });

  if (!ok) {
    throw new Error(data.message || `G2BULK_CATALOGUE_FAILED:${status}`);
  }

  const list = Array.isArray(data.catalogues)
    ? data.catalogues
    : Array.isArray(data.data)
      ? data.data
      : [];

  return list
    .map((item) => ({
      id: Number(item.id ?? 0),
      name: String(item.name ?? "").trim(),
      amount: Number(item.amount ?? 0) || 0,
    }))
    .filter((item) => item.name.length > 0);
}

export interface G2BulkPlayerCheckResult {
  valid: boolean;
  unavailable?: boolean;
  name?: string;
  region?: string | null;
  openId?: string;
}

export async function checkG2BulkPlayerId(params: {
  game: string;
  userId: string;
  serverId?: string;
}): Promise<G2BulkPlayerCheckResult> {
  const payload: Record<string, string> = {
    game: params.game.trim(),
    user_id: params.userId.trim(),
  };
  if (params.serverId?.trim()) {
    payload.server_id = params.serverId.trim();
  }

  try {
    const { ok, status, data } = await g2bulkFetch<{
      valid?: string;
      name?: string;
      region?: string;
      openid?: string;
      message?: string;
    }>("/v1/games/checkPlayerId", {
      method: "POST",
      body: payload,
      auth: true,
      timeoutMs: 8_000,
    });

    if (status === 401 || status === 403 || status === 429 || status >= 500) {
      return { valid: false, unavailable: true };
    }

    const validStr = String(data.valid ?? "").toLowerCase();
    if (!ok || validStr === "invalid") {
      return { valid: false, unavailable: false };
    }

    return {
      valid: validStr === "valid" || Boolean(data.name),
      name: typeof data.name === "string" ? data.name.trim() : undefined,
      region:
        typeof data.region === "string" && data.region.trim()
          ? data.region.trim()
          : null,
      openId:
        typeof data.openid === "string" && data.openid.trim()
          ? data.openid.trim()
          : undefined,
    };
  } catch {
    return { valid: false, unavailable: true };
  }
}

export interface G2BulkGameOrderSummary {
  orderId: number | string;
  orderUid: string;
  status: string;
  game: string;
  catalogue: string;
  playerId: string;
  playerName?: string;
  priceUsd: number;
  remark?: string;
}

export async function createG2BulkGameOrder(params: {
  game: string;
  catalogueName: string;
  playerId: string;
  serverId?: string;
  callbackUrl?: string;
  remark?: string;
  idempotencyKey?: string;
}): Promise<G2BulkGameOrderSummary> {
  const payload: Record<string, string> = {
    catalogue_name: params.catalogueName,
    player_id: params.playerId,
  };
  if (params.serverId) payload.server_id = params.serverId;
  if (params.callbackUrl) payload.callback_url = params.callbackUrl;
  if (params.remark) payload.remark = params.remark.slice(0, 120);

  const { ok, status, data } = await g2bulkFetch<{
    success?: boolean;
    message?: string;
    order?: {
      order_id?: number | string;
      order_uid?: string;
      status?: string;
      game?: string;
      catalogue?: string;
      player_id?: string;
      player_name?: string;
      price?: number | string;
      remark?: string;
    };
  }>(`/v1/games/${encodeURIComponent(params.game)}/order`, {
    method: "POST",
    body: payload,
    auth: true,
    idempotencyKey: params.idempotencyKey,
  });

  if (!ok || data.success === false || !data.order) {
    throw new Error(data.message || `G2BULK_GAME_ORDER_FAILED:${status}`);
  }

  return {
    orderId: data.order.order_id ?? "",
    orderUid: String(data.order.order_uid ?? ""),
    status: String(data.order.status ?? "PENDING").toUpperCase(),
    game: String(data.order.game ?? params.game),
    catalogue: String(data.order.catalogue ?? params.catalogueName),
    playerId: String(data.order.player_id ?? params.playerId),
    playerName: data.order.player_name,
    priceUsd: Number(data.order.price ?? 0) || 0,
    remark: data.order.remark,
  };
}

export async function getG2BulkGameOrderStatus(params: {
  game: string;
  orderId: string | number;
}): Promise<G2BulkGameOrderSummary> {
  const isUid = typeof params.orderId === "string" && /^TOP/i.test(params.orderId);
  const body = isUid
    ? { game: params.game, order_uid: String(params.orderId) }
    : { game: params.game, order_id: params.orderId };

  const { ok, status, data } = await g2bulkFetch<{
    success?: boolean;
    message?: string;
    order?: {
      order_id?: number | string;
      order_uid?: string;
      status?: string;
      game?: string;
      catalogue?: string;
      player_id?: string;
      player_name?: string;
      price?: number | string;
      remark?: string;
    };
  }>("/v1/games/order/status", {
    method: "POST",
    body,
    auth: true,
  });

  if (!ok || data.success === false || !data.order) {
    throw new Error(data.message || `G2BULK_ORDER_STATUS_FAILED:${status}`);
  }

  return {
    orderId: data.order.order_id ?? params.orderId,
    orderUid: String(data.order.order_uid ?? ""),
    status: String(data.order.status ?? "PENDING").toUpperCase(),
    game: String(data.order.game ?? params.game),
    catalogue: String(data.order.catalogue ?? ""),
    playerId: String(data.order.player_id ?? ""),
    playerName: data.order.player_name,
    priceUsd: Number(data.order.price ?? 0) || 0,
    remark: data.order.remark,
  };
}

export interface G2BulkProductOrderSummary {
  orderId: number | string;
  orderUid: string;
  productId: number;
  productTitle: string;
  status: string;
  deliveryItems: string[];
  transactionUid?: string;
}

export async function purchaseG2BulkProduct(params: {
  productId: number;
  quantity?: number;
  callbackUrl?: string;
  description?: string;
  idempotencyKey?: string;
}): Promise<G2BulkProductOrderSummary> {
  const payload: Record<string, unknown> = {
    quantity: Math.max(1, Math.min(5, Math.floor(params.quantity ?? 1))),
  };
  if (params.callbackUrl) payload.callback_url = params.callbackUrl;
  if (params.description) payload.description = params.description.slice(0, 120);

  const { ok, status, data } = await g2bulkFetch<{
    success?: boolean;
    message?: string;
    order_id?: number | string;
    order_uid?: string;
    product_id?: number;
    product_title?: string;
    status?: string;
    delivery_items?: string[] | null;
    transaction_uid?: string;
  }>(`/v1/products/${encodeURIComponent(String(params.productId))}/purchase`, {
    method: "POST",
    body: payload,
    auth: true,
    idempotencyKey: params.idempotencyKey,
  });

  if (!ok || data.success === false || !data.order_id) {
    throw new Error(data.message || `G2BULK_PRODUCT_PURCHASE_FAILED:${status}`);
  }

  return {
    orderId: data.order_id,
    orderUid: String(data.order_uid ?? ""),
    productId: Number(data.product_id ?? params.productId),
    productTitle: String(data.product_title ?? ""),
    status: String(data.status ?? "PENDING").toUpperCase(),
    deliveryItems: Array.isArray(data.delivery_items)
      ? data.delivery_items.map(String)
      : [],
    transactionUid: data.transaction_uid,
  };
}

export async function getG2BulkProductDelivery(
  orderId: string | number
): Promise<G2BulkProductOrderSummary> {
  const { ok, status, data } = await g2bulkFetch<{
    success?: boolean;
    message?: string;
    order_id?: number | string;
    order_uid?: string;
    product_id?: number;
    product_title?: string;
    status?: string;
    delivery_items?: string[] | null;
  }>(`/v1/orders/${encodeURIComponent(String(orderId))}/delivery`, {
    method: "GET",
    auth: true,
  });

  if (!ok || data.success === false) {
    throw new Error(data.message || `G2BULK_DELIVERY_FAILED:${status}`);
  }

  return {
    orderId: data.order_id ?? orderId,
    orderUid: String(data.order_uid ?? ""),
    productId: Number(data.product_id ?? 0),
    productTitle: String(data.product_title ?? ""),
    status: String(data.status ?? "PENDING").toUpperCase(),
    deliveryItems: Array.isArray(data.delivery_items)
      ? data.delivery_items.map(String)
      : [],
  };
}

export interface G2BulkFulfillResult {
  kind: "game" | "product";
  orderId: number | string;
  orderUid: string;
  status: string;
  priceUsd?: number;
  deliveryItems?: string[];
  deliveryNote: string;
}

export async function fulfillRewardWithG2Bulk(params: {
  rewardKey: string;
  destination: string;
  redemptionId: string;
  callbackUrl?: string;
}): Promise<G2BulkFulfillResult> {
  const parsed = parseG2BulkDestination(params.rewardKey, params.destination);
  if (!parsed.ok) {
    throw new Error(parsed.error);
  }

  const idempotencyKey = buildIdempotencyUuid(params.redemptionId);

  if (parsed.kind === "product") {
    const res = await purchaseG2BulkProduct({
      productId: parsed.product.productId,
      quantity: 1,
      callbackUrl: params.callbackUrl,
      description: `red:${params.redemptionId} (${parsed.recipientNote})`,
      idempotencyKey,
    });
    const codeText =
      res.deliveryItems.length > 0 ? res.deliveryItems.join(", ") : null;
    const shortRef = params.redemptionId.replace(/-/g, "").slice(0, 6).toUpperCase();
    return {
      kind: "product",
      orderId: res.orderId,
      orderUid: res.orderUid,
      status: res.status,
      deliveryItems: res.deliveryItems,
      deliveryNote: codeText
        ? `Код: ${codeText} (#CX-${shortRef})`
        : res.status === "COMPLETED"
          ? `Автомат системээр олгогдлоо (#CX-${shortRef})`
          : res.status === "FAILED"
            ? `Хүсэлт амжилтгүй тул оноо буцаагдлаа (#CX-${shortRef})`
            : `Автомат системээр боловсруулж байна (#CX-${shortRef})`,
    };
  }

  const order = await createG2BulkGameOrder({
    game: parsed.game.game,
    catalogueName: parsed.game.catalogueName,
    playerId: parsed.playerId,
    serverId: parsed.serverId,
    callbackUrl: params.callbackUrl,
    remark: `red:${params.redemptionId}`,
    idempotencyKey,
  });

  const shortRef = params.redemptionId.replace(/-/g, "").slice(0, 6).toUpperCase();
  return {
    kind: "game",
    orderId: order.orderId,
    orderUid: order.orderUid,
    status: order.status,
    priceUsd: order.priceUsd,
    deliveryNote:
      order.status === "COMPLETED"
        ? `Автомат системээр олгогдлоо (#CX-${shortRef})`
        : order.status === "FAILED"
          ? `Хүсэлт амжилтгүй тул оноо буцаагдлаа (#CX-${shortRef})`
          : `Автомат системээр боловсруулж байна (#CX-${shortRef})`,
  };
}

/**
 * Verifies G2Bulk Standard Webhooks HMAC-SHA256 signatures:
 * expected = "v1," + base64(hmac_sha256(base64_decode(secret without "whsec_"), `${id}.${ts}.${rawBody}`))
 */
export function verifyG2BulkWebhookSignature(params: {
  rawBody: string;
  webhookId: string | null;
  webhookTimestamp: string | null;
  webhookSignature: string | null;
  secret?: string;
  nowMs?: number;
}): boolean {
  const secret = (params.secret ?? getG2BulkConfig().webhookSecret).trim();
  if (
    !secret ||
    !params.webhookId ||
    !params.webhookTimestamp ||
    !params.webhookSignature
  ) {
    return false;
  }

  const tsNum = Number(params.webhookTimestamp);
  if (!Number.isFinite(tsNum)) return false;
  const nowSec = Math.floor((params.nowMs ?? Date.now()) / 1000);
  if (Math.abs(nowSec - tsNum) > 300) {
    return false;
  }

  const cleanSecret = secret.replace(/^whsec_/, "");
  const key = Buffer.from(cleanSecret, "base64");
  if (key.length === 0) return false;

  const signedContent = `${params.webhookId}.${params.webhookTimestamp}.${params.rawBody}`;
  const expected =
    "v1," + crypto.createHmac("sha256", key).update(signedContent).digest("base64");
  const expectedBuf = Buffer.from(expected, "utf8");

  return params.webhookSignature
    .trim()
    .split(/\s+/)
    .some((candidate) => {
      const candBuf = Buffer.from(candidate, "utf8");
      if (candBuf.length !== expectedBuf.length) return false;
      return crypto.timingSafeEqual(candBuf, expectedBuf);
    });
}
