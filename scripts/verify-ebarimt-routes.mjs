import assert from "node:assert/strict";
import fs from "node:fs";
import module from "node:module";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";

const ROOT = path.resolve(import.meta.dirname, "..");

// Shared mutable test harness state attached to globalThis so virtual mock modules read it dynamically
globalThis.__ROUTE_TEST_CTX__ = {
  supabaseAdmin: null,
  callerUserId: null,
  isAdmin: false,
  afterCallbacks: [],
};

// Minimal PostgREST predicate evaluator supporting eq, neq, in, is, lt, and nested and(...)/or(...)
function splitTopLevelCommas(expr) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < expr.length; i += 1) {
    const ch = expr[i];
    if (ch === "(") depth += 1;
    else if (ch === ")") depth -= 1;
    else if (ch === "," && depth === 0) {
      parts.push(expr.slice(start, i).trim());
      start = i + 1;
    }
  }
  const tail = expr.slice(start).trim();
  if (tail) parts.push(tail);
  return parts;
}

function evalPostgrestToken(row, token) {
  if (token.startsWith("and(") && token.endsWith(")")) {
    const inner = splitTopLevelCommas(token.slice(4, -1));
    return inner.every((t) => evalPostgrestToken(row, t));
  }
  if (token.startsWith("or(") && token.endsWith(")")) {
    const inner = splitTopLevelCommas(token.slice(3, -1));
    return inner.some((t) => evalPostgrestToken(row, t));
  }
  const firstDot = token.indexOf(".");
  const secondDot = token.indexOf(".", firstDot + 1);
  if (firstDot === -1 || secondDot === -1) return true;
  const col = token.slice(0, firstDot);
  const op = token.slice(firstDot + 1, secondDot);
  const val = token.slice(secondDot + 1);
  const rowVal = row[col];

  if (op === "is" && val === "null") return rowVal === null || rowVal === undefined;
  if (op === "eq") return rowVal !== null && rowVal !== undefined && String(rowVal) === val;
  if (op === "neq") return rowVal !== null && rowVal !== undefined && String(rowVal) !== val;
  if (op === "lt") {
    if (rowVal === null || rowVal === undefined) return false;
    return String(rowVal) < val;
  }
  if (op === "lte") {
    if (rowVal === null || rowVal === undefined) return false;
    return String(rowVal) <= val;
  }
  return true;
}

function createMockSupabase(initialTables = {}, hooks = {}) {
  const tables = {};
  for (const [k, rows] of Object.entries(initialTables)) {
    tables[k] = rows.map((r) => ({ ...r }));
  }

  class QueryBuilder {
    constructor(table) {
      this.table = table;
      this.op = "select";
      this.updatePayload = null;
      this.filters = [];
      this.orCalls = [];
      this.wantSingle = false;
      this.wantSelect = false;
      this.countMode = null;
      this.headOnly = false;
    }

    select(_cols, opts) {
      this.wantSelect = true;
      if (opts?.count) this.countMode = opts.count;
      if (opts?.head) this.headOnly = true;
      return this;
    }
    update(payload) {
      this.op = "update";
      this.updatePayload = payload;
      return this;
    }
    upsert(payload) {
      this.op = "upsert";
      this.updatePayload = payload;
      return this;
    }
    eq(col, val) {
      this.filters.push((r) => r[col] !== null && r[col] !== undefined && String(r[col]) === String(val));
      return this;
    }
    neq(col, val) {
      this.filters.push((r) => r[col] !== null && r[col] !== undefined && String(r[col]) !== String(val));
      return this;
    }
    in(col, arr) {
      const set = new Set(arr.map(String));
      this.filters.push((r) => r[col] !== null && r[col] !== undefined && set.has(String(r[col])));
      return this;
    }
    is(col, val) {
      if (val === null) {
        this.filters.push((r) => r[col] === null || r[col] === undefined);
      } else {
        this.filters.push((r) => r[col] === val);
      }
      return this;
    }
    lt(col, val) {
      this.filters.push((r) => r[col] !== null && r[col] !== undefined && r[col] < val);
      return this;
    }
    not(col, op, val) {
      if (op === "is" && val === null) {
        this.filters.push((r) => r[col] !== null && r[col] !== undefined);
      }
      return this;
    }
    delete() {
      this.op = "delete";
      return this;
    }
    or(expr) {
      this.orCalls.push(expr);
      const tokens = splitTopLevelCommas(expr);
      this.filters.push((r) => tokens.some((t) => evalPostgrestToken(r, t)));
      return this;
    }
    order() {
      return this;
    }
    limit() {
      return this;
    }
    maybeSingle() {
      this.wantSingle = true;
      return this;
    }
    single() {
      this.wantSingle = true;
      return this;
    }

    async _exec() {
      const rows = tables[this.table] ?? [];
      if (hooks.beforeQuery) {
        const override = hooks.beforeQuery(this, tables);
        if (override) return override;
      }

      if (this.op === "upsert") {
        tables[this.table] = rows;
        const idx = rows.findIndex((r) => r.key && r.key === this.updatePayload.key);
        if (idx >= 0) rows[idx] = { ...rows[idx], ...this.updatePayload };
        else rows.push({ ...this.updatePayload });
        return { data: this.updatePayload, error: null };
      }

      const matched = rows.filter((r) => this.filters.every((fn) => fn(r)));

      if (this.op === "delete") {
        const keep = rows.filter((r) => !this.filters.every((fn) => fn(r)));
        tables[this.table] = keep;
        return { data: null, error: null };
      }

      if (this.op === "update") {
        if (this.orCalls.length > 1) {
          throw new Error(`Multiple chained .or() calls detected on ${this.table}: ${JSON.stringify(this.orCalls)}`);
        }
        for (const r of matched) {
          Object.assign(r, this.updatePayload);
        }
        if (this.wantSingle) {
          return { data: matched[0] ? { ...matched[0] } : null, error: null };
        }
        return { data: this.wantSelect ? matched.map((r) => ({ ...r })) : null, error: null };
      }

      if (this.headOnly && this.countMode) {
        return { data: null, count: matched.length, error: null };
      }
      if (this.wantSingle) {
        return { data: matched[0] ? { ...matched[0] } : null, error: null };
      }
      return { data: matched.map((r) => ({ ...r })), count: matched.length, error: null };
    }

    then(resolve, reject) {
      return this._exec().then(resolve, reject);
    }
  }

  return {
    tables,
    from(table) {
      return new QueryBuilder(table);
    },
  };
}

// Register hooks BEFORE importing any route modules
module.registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") {
      return { shortCircuit: true, url: "data:text/javascript,export default {};" };
    }
    if (specifier === "next/server") {
      return { shortCircuit: true, url: "mock:next-server" };
    }
    if (specifier === "@/lib/supabase/server") {
      return { shortCircuit: true, url: "mock:supabase-server" };
    }
    if (specifier === "@/lib/supabase/serverAuth") {
      return { shortCircuit: true, url: "mock:supabase-auth" };
    }
    if (specifier === "@/lib/adminAuth") {
      return { shortCircuit: true, url: "mock:admin-auth" };
    }
    if (specifier === "@/lib/security") {
      return { shortCircuit: true, url: "mock:security" };
    }
    if (specifier.startsWith("@/")) {
      const rel = specifier.slice(2);
      const candidates = [
        path.join(ROOT, "src", `${rel}.ts`),
        path.join(ROOT, "src", `${rel}.tsx`),
        path.join(ROOT, "src", rel, "index.ts"),
      ];
      for (const cand of candidates) {
        if (fs.existsSync(cand)) {
          return { shortCircuit: true, url: pathToFileURL(cand).href };
        }
      }
    }
    if (specifier.startsWith("./") || specifier.startsWith("../")) {
      const parentDir = context.parentURL?.startsWith("file:")
        ? path.dirname(new URL(context.parentURL).pathname.replace(/^\/([A-Za-z]:)/, "$1"))
        : ROOT;
      const rawTarget = path.resolve(parentDir, specifier);
      if (!fs.existsSync(rawTarget)) {
        for (const ext of [".ts", ".tsx", ".js"]) {
          if (fs.existsSync(rawTarget + ext)) {
            return { shortCircuit: true, url: pathToFileURL(rawTarget + ext).href };
          }
        }
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === "mock:next-server") {
      return {
        shortCircuit: true,
        format: "module",
        source: `
          export class NextResponse extends Response {
            static json(body, init = {}) {
              const headers = new Headers(init.headers || {});
              if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json");
              return new NextResponse(JSON.stringify(body), { ...init, headers });
            }
          }
          export function after(fn) {
            globalThis.__ROUTE_TEST_CTX__.afterCallbacks.push(fn);
          }
        `,
      };
    }
    if (url === "mock:supabase-server") {
      return {
        shortCircuit: true,
        format: "module",
        source: `
          export function createSupabaseAdminClient() {
            return globalThis.__ROUTE_TEST_CTX__.supabaseAdmin;
          }
        `,
      };
    }
    if (url === "mock:supabase-auth") {
      return {
        shortCircuit: true,
        format: "module",
        source: `
          export async function createSupabaseServerAuthClient() {
            const uid = globalThis.__ROUTE_TEST_CTX__.callerUserId;
            return {
              auth: {
                async getUser() {
                  return { data: { user: uid ? { id: uid } : null } };
                }
              }
            };
          }
        `,
      };
    }
    if (url === "mock:admin-auth") {
      return {
        shortCircuit: true,
        format: "module",
        source: `
          export async function verifyAdminRequestAsync() {
            return Boolean(globalThis.__ROUTE_TEST_CTX__.isAdmin);
          }
        `,
      };
    }
    if (url === "mock:security") {
      return {
        shortCircuit: true,
        format: "module",
        source: `
          import crypto from "node:crypto";
          export async function guardBrowserApiAsync() { return null; }
          export async function checkRateLimitDistributed() { return { allowed: true, retryAfterSec: 0 }; }
          export function getClientIp() { return "127.0.0.1"; }
          export async function readJsonWithLimit(req) {
            try {
              return { ok: true, data: await req.json() };
            } catch {
              return { ok: false, error: "Invalid JSON", status: 400 };
            }
          }
          export function timingSafeEqualHex(a, b) {
            const ba = Buffer.from(String(a || "").toLowerCase(), "utf8");
            const bb = Buffer.from(String(b || "").toLowerCase(), "utf8");
            if (ba.length !== bb.length || ba.length === 0) return false;
            return crypto.timingSafeEqual(ba, bb);
          }
          export function timingSafeEqualSecret(a, b) {
            const ba = Buffer.from(String(a || ""), "utf8");
            const bb = Buffer.from(String(b || ""), "utf8");
            if (ba.length !== bb.length || ba.length === 0) return false;
            return crypto.timingSafeEqual(ba, bb);
          }
        `,
      };
    }
    return nextLoad(url, context);
  },
});

const qpayLib = await import("@/lib/qpay");
const ebarimtRoute = await import("@/app/api/qpay/ebarimt/route");
const cancelRoute = await import("@/app/api/qpay/ebarimt/cancel/route");
const refundRoute = await import("@/app/api/qpay/refund/route");
const invoiceRoute = await import("@/app/api/qpay/invoice/route");
const callbackRoute = await import("@/app/api/qpay/callback/route");
const checkRoute = await import("@/app/api/qpay/check/route");
const adminDataRoute = await import("@/app/api/admin/data/route");
const reconcileRoute = await import("@/app/api/cron/reconcile/route");

const USER_ID = "11111111-1111-1111-1111-111111111111";
const OTHER_USER_ID = "22222222-2222-2222-2222-222222222222";
const ORDER_ID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const TASK_ID = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";

function setupQPayEnv() {
  process.env.QPAY_BASE_URL = "https://mock.qpay.test";
  process.env.QPAY_USERNAME = "u";
  process.env.QPAY_PASSWORD = "p";
  process.env.QPAY_INVOICE_CODE = "INV";
  process.env.QPAY_CALLBACK_SECRET = "cb-secret";
  process.env.QPAY_DISTRICT_CODE = "3505";
  process.env.QPAY_CLASSIFICATION_CODE = "8311110";
  process.env.QPAY_TAX_TYPE = "1";
  process.env.QPAY_CALCULATE_VAT = "true";
  globalThis.__candyxenQpayTokenCache = null;
  globalThis.__candyxenQpay403Cooldown = new Map();
  globalThis.__candyxenQpayInvoices = new Map();
}

function makeJsonReq(url, body, method = "POST") {
  return new Request(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("Route: POST /api/qpay/invoice fails closed on null supabase, checks paid before cancel, and sanitizes DB title", async () => {
  setupQPayEnv();
  const origFetch = globalThis.fetch;

  try {
    // (1) Fail closed 503 when supabase === null
    globalThis.__ROUTE_TEST_CTX__.supabaseAdmin = null;
    globalThis.__ROUTE_TEST_CTX__.callerUserId = USER_ID;
    globalThis.__ROUTE_TEST_CTX__.isAdmin = false;
    const r503 = await invoiceRoute.POST(
      makeJsonReq("https://quest.candyxen.com/api/qpay/invoice", { paymentRef: "DAAL-TEST01" })
    );
    assert.equal(r503.status, 503);

    // (2) Pre-check detects prior invoice already paid -> 409 ALREADY_PAID (never cancels paid invoice!)
    const dbPaidPreCheck = createMockSupabase({
      profiles: [{ id: USER_ID, is_banned: false, deleted_at: null }],
      advertiser_orders: [
        {
          id: ORDER_ID,
          creator_id: USER_ID,
          org_name: "Acme",
          campaign_payload: { title: 'Test: <Bad> "Quote"' },
          status: "awaiting_payment",
          estimated_price_mnt: 50000,
          payment_ref: "DAAL-TEST01",
          qpay_invoice_id: "inv-old-paid",
          qpay_invoice_ids: ["inv-old-paid"],
        },
      ],
    });
    globalThis.__ROUTE_TEST_CTX__.supabaseAdmin = dbPaidPreCheck;

    let cancelCalled = false;
    globalThis.fetch = async (url, init = {}) => {
      const u = String(url);
      if (u.endsWith("/v2/auth/token")) {
        return new Response(JSON.stringify({ access_token: "tok", expires_in: 3600 }), { status: 200 });
      }
      if (u.endsWith("/v2/payment/check")) {
        return new Response(
          JSON.stringify({
            paid_amount: 50000,
            rows: [{ payment_id: "pay-1", payment_status: "PAID", payment_amount: 50000 }],
          }),
          { status: 200 }
        );
      }
      if (init.method === "DELETE" && u.includes("/v2/invoice/")) {
        cancelCalled = true;
        return new Response("{}", { status: 200 });
      }
      return new Response("{}", { status: 404 });
    };

    const rAlreadyPaid = await invoiceRoute.POST(
      makeJsonReq("https://quest.candyxen.com/api/qpay/invoice", { paymentRef: "DAAL-TEST01" })
    );
    assert.equal(rAlreadyPaid.status, 409);
    assert.equal(cancelCalled, false);

    // (3) Prior invoice unpaid -> cancels it, generates unique suffix past 50 IDs, caps qpay_invoice_ids at 50
    const fiftyIds = Array.from({ length: 50 }, (_, i) => `inv-${i}`);
    const dbRegen = createMockSupabase({
      profiles: [{ id: USER_ID, is_banned: false, deleted_at: null }],
      advertiser_orders: [
        {
          id: ORDER_ID,
          creator_id: USER_ID,
          org_name: "Acme",
          campaign_payload: { title: 'My: <Survey> "2026"' },
          status: "awaiting_payment",
          estimated_price_mnt: 50000,
          payment_ref: "DAAL-TEST02",
          qpay_invoice_id: "inv-49",
          qpay_invoice_ids: fiftyIds,
        },
      ],
    });
    globalThis.__ROUTE_TEST_CTX__.supabaseAdmin = dbRegen;

    let sentInvoiceBody = null;
    globalThis.fetch = async (url, init = {}) => {
      const u = String(url);
      if (u.endsWith("/v2/auth/token")) {
        return new Response(JSON.stringify({ access_token: "tok", expires_in: 3600 }), { status: 200 });
      }
      if (u.endsWith("/v2/payment/check")) {
        return new Response(JSON.stringify({ paid_amount: 0, rows: [] }), { status: 200 });
      }
      if (init.method === "DELETE" && u.includes("/v2/invoice/inv-49")) {
        cancelCalled = true;
        return new Response("{}", { status: 200 });
      }
      if (u.endsWith("/v2/invoice")) {
        sentInvoiceBody = JSON.parse(String(init.body));
        return new Response(
          JSON.stringify({
            invoice_id: "inv-50",
            qr_image: "iVBORw0KGgo=",
            qr_text: "qr",
            qPay_shortUrl: "https://qpay.mn/q/50",
            urls: [],
          }),
          { status: 200 }
        );
      }
      return new Response("{}", { status: 404 });
    };

    const rRegen = await invoiceRoute.POST(
      makeJsonReq("https://quest.candyxen.com/api/qpay/invoice", {
        paymentRef: "DAAL-TEST02",
        description: "UNTRUSTED CLIENT TEXT",
      })
    );
    assert.equal(rRegen.status, 200);
    assert.equal(cancelCalled, true);
    assert.ok(sentInvoiceBody.sender_invoice_no.startsWith("DAAL-TEST02-R51-"));
    assert.equal(sentInvoiceBody.invoice_description, "CANDYXEN My Survey 2026");
    assert.equal(dbRegen.tables.advertiser_orders[0].qpay_invoice_ids.length, 50);
    assert.equal(dbRegen.tables.advertiser_orders[0].qpay_invoice_id, "inv-50");
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("Route: GET & POST /api/qpay/ebarimt enforce auth, cancelled block, stale-lock refund guard, TOCTOU race, and DB error checks", async () => {
  setupQPayEnv();
  const origFetch = globalThis.fetch;

  try {
    // (1) GET rejects non-owner with 403, returns persisted receipt to owner without raw
    const db = createMockSupabase({
      profiles: [{ id: USER_ID, is_banned: false, deleted_at: null }],
      advertiser_orders: [
        {
          id: ORDER_ID,
          creator_id: USER_ID,
          contact: "owner@example.com",
          org_name: "Acme",
          payment_ref: "DAAL-EB01",
          campaign_payload: { title: "Survey 1" },
          status: "live",
          refund_status: "none",
          ebarimt_status: "issued",
          qpay_payment_id: "pay-eb-1",
          qpay_ebarimt_id: "eb-id-1",
          ebarimt_ddtd: "000012345678901234567890123456789",
          qpay_ebarimt_data: {
            id: "eb-id-1",
            ddtd: "000012345678901234567890123456789",
            barimtStatus: "AUTO",
            receiverType: "CITIZEN",
            qrData: "QR_DATA_1",
            lottery: "AA 11223344",
            amount: 50000,
            vatAmount: 4545.45,
            cityTaxAmount: 0,
            raw: { secretInternalField: "should-not-leak" },
          },
          ebarimt_issued_at: "2026-12-20T00:00:00.000Z",
          ebarimt_cancelled_at: null,
          ebarimt_note: null,
        },
      ],
    });
    globalThis.__ROUTE_TEST_CTX__.supabaseAdmin = db;
    globalThis.__ROUTE_TEST_CTX__.isAdmin = false;
    globalThis.__ROUTE_TEST_CTX__.callerUserId = OTHER_USER_ID;

    const rGet403 = await ebarimtRoute.GET(
      new Request(`https://quest.candyxen.com/api/qpay/ebarimt?orderId=${ORDER_ID}`)
    );
    assert.equal(rGet403.status, 403);

    globalThis.__ROUTE_TEST_CTX__.callerUserId = USER_ID;
    const rGet200 = await ebarimtRoute.GET(
      new Request(`https://quest.candyxen.com/api/qpay/ebarimt?orderId=${ORDER_ID}`)
    );
    assert.equal(rGet200.status, 200);
    const getBody = await rGet200.json();
    assert.equal(getBody.ddtd, "000012345678901234567890123456789");
    assert.equal(getBody.ebarimt.qrData, "QR_DATA_1");
    assert.equal(getBody.ebarimt.raw, undefined);

    // (2) POST blocks re-issue on cancelled order (409 EBARIMT_ALREADY_CANCELLED)
    db.tables.advertiser_orders[0].ebarimt_status = "cancelled";
    const rCancelled = await ebarimtRoute.POST(
      makeJsonReq("https://quest.candyxen.com/api/qpay/ebarimt", {
        orderId: ORDER_ID,
        receiverType: "CITIZEN",
      })
    );
    assert.equal(rCancelled.status, 409);
    assert.equal((await rCancelled.json()).code, "EBARIMT_ALREADY_CANCELLED");

    // (3) Stale-lock recovery MUST NOT acquire lock when refund_status transitioned to 'requested' mid-flight!
    let qpayCreateCalled = false;
    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.endsWith("/v2/auth/token")) {
        return new Response(JSON.stringify({ access_token: "tok", expires_in: 3600 }), { status: 200 });
      }
      if (u.endsWith("/v2/ebarimt_v3/create")) {
        qpayCreateCalled = true;
        return new Response(JSON.stringify({ id: "eb-new", status: true }), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    };

    const staleTime = new Date(Date.now() - 120_000).toISOString();
    const dbStaleRace = createMockSupabase(
      {
        profiles: [{ id: USER_ID, is_banned: false, deleted_at: null }],
        advertiser_orders: [
          {
            id: ORDER_ID,
            creator_id: USER_ID,
            contact: "owner@example.com",
            org_name: "Acme",
            payment_ref: "DAAL-EB02",
            campaign_payload: { title: "Survey 2" },
            status: "live",
            refund_status: "none",
            ebarimt_status: "none",
            qpay_payment_id: "pay-eb-2",
            qpay_ebarimt_id: "ISSUING",
            ebarimt_lock_at: staleTime,
          },
        ],
      },
      {
        beforeQuery(qb, tables) {
          // Simulate a concurrent refund starting right before stale-lock UPDATE executes
          if (qb.table === "advertiser_orders" && qb.op === "update") {
            tables.advertiser_orders[0].refund_status = "requested";
          }
        },
      }
    );
    globalThis.__ROUTE_TEST_CTX__.supabaseAdmin = dbStaleRace;
    const rStaleBlocked = await ebarimtRoute.POST(
      makeJsonReq("https://quest.candyxen.com/api/qpay/ebarimt", {
        orderId: ORDER_ID,
        receiverType: "CITIZEN",
      })
    );
    assert.equal(rStaleBlocked.status, 409);
    assert.equal((await rStaleBlocked.json()).code, "EBARIMT_ISSUING_LOCKED");
    assert.equal(qpayCreateCalled, false, "Unresolved issuance must not be retried");
    assert.equal(dbStaleRace.tables.advertiser_orders[0].ebarimt_lock_at, staleTime);

    // (4) Normal issue persists full receipt (including numeric tax_type) & clears lock
    const dbHappy = createMockSupabase({
      profiles: [{ id: USER_ID, is_banned: false, deleted_at: null }],
      advertiser_orders: [
        {
          id: ORDER_ID,
          creator_id: USER_ID,
          contact: "owner@example.com",
          org_name: "Acme",
          payment_ref: "DAAL-EB03",
          campaign_payload: { title: "Survey 3" },
          status: "live",
          refund_status: null,
          ebarimt_status: "none",
          qpay_payment_id: "pay-eb-3",
          qpay_ebarimt_id: null,
          ebarimt_lock_at: null,
        },
      ],
    });
    globalThis.__ROUTE_TEST_CTX__.supabaseAdmin = dbHappy;
    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.endsWith("/v2/auth/token")) {
        return new Response(JSON.stringify({ access_token: "tok", expires_in: 3600 }), { status: 200 });
      }
      if (u.endsWith("/v2/ebarimt_v3/create")) {
        return new Response(
          JSON.stringify({
            id: "eb-ok-99",
            status: true,
            ebarimt_receipt_id: "999912345678901234567890123456789",
            ebarimt_qr_data: "QR_99",
            ebarimt_lottery: "MN 99887766",
            ebarimt_receiver_type: "COMPANY",
            ebarimt_receiver: "УБ90123456",
            ebarimt_district_code: 3505,
            tax_type: 1,
            amount: "110000",
            vat_amount: "10000",
            city_tax_amount: "0",
            barimt_status: "AUTO",
          }),
          { status: 200 }
        );
      }
      return new Response("{}", { status: 404 });
    };

    const rIssue = await ebarimtRoute.POST(
      makeJsonReq("https://quest.candyxen.com/api/qpay/ebarimt", {
        orderId: ORDER_ID,
        receiverType: "COMPANY",
        receiver: "уб90123456",
      })
    );
    assert.equal(rIssue.status, 200);
    const issueJson = await rIssue.json();
    assert.equal(issueJson.ebarimt.ddtd, "999912345678901234567890123456789");
    assert.equal(issueJson.ebarimt.taxType, "1");
    assert.equal(issueJson.ebarimt.districtCode, "3505");
    assert.equal(dbHappy.tables.advertiser_orders[0].ebarimt_status, "issued");
    assert.equal(dbHappy.tables.advertiser_orders[0].ebarimt_lock_at, null);
    assert.equal(dbHappy.tables.advertiser_orders[0].qpay_ebarimt_id, "eb-ok-99");
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("Route: POST /api/qpay/ebarimt/cancel preserves audit trail, accepts 0.0000 amount, and checks DB sync", async () => {
  setupQPayEnv();
  const origFetch = globalThis.fetch;

  try {
    globalThis.__ROUTE_TEST_CTX__.isAdmin = true;
    const db = createMockSupabase({
      advertiser_orders: [
        {
          id: ORDER_ID,
          contact: "owner@example.com",
          org_name: "Acme",
          payment_ref: "DAAL-CN01",
          campaign_payload: { title: "Survey CN" },
          qpay_payment_id: "pay-cn-1",
          ebarimt_status: "issued",
          qpay_ebarimt_id: "eb-hist-1",
          ebarimt_ddtd: "333312345678901234567890123456789",
          qpay_ebarimt_data: { id: "eb-hist-1", qrData: "QR" },
          refund_note: "Existing refund note",
        },
      ],
    });
    globalThis.__ROUTE_TEST_CTX__.supabaseAdmin = db;

    let sentNote = null;
    globalThis.fetch = async (url, init = {}) => {
      const u = String(url);
      if (u.endsWith("/v2/auth/token")) {
        return new Response(JSON.stringify({ access_token: "tok", expires_in: 3600 }), { status: 200 });
      }
      if (init.method === "DELETE" && u.includes("/v2/ebarimt_v3/pay-cn-1")) {
        sentNote = JSON.parse(String(init.body)).note;
        return new Response(JSON.stringify({ amount: "0.0000" }), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    };

    const rOk = await cancelRoute.POST(
      makeJsonReq("https://quest.candyxen.com/api/qpay/ebarimt/cancel", {
        paymentId: "pay-cn-1",
        note: "Cancel for partial refund",
      })
    );
    assert.equal(rOk.status, 200);
    assert.equal(sentNote, "Cancel for partial refund");
    const row = db.tables.advertiser_orders[0];
    assert.equal(row.ebarimt_status, "cancelled");
    assert.equal(row.qpay_ebarimt_id, "eb-hist-1", "Must preserve qpay_ebarimt_id!");
    assert.equal(row.ebarimt_ddtd, "333312345678901234567890123456789", "Must preserve ebarimt_ddtd!");
    assert.ok(row.qpay_ebarimt_data, "Must preserve qpay_ebarimt_data!");
    assert.equal(row.refund_note, "Existing refund note", "Must not clobber refund_note!");
    assert.equal(row.ebarimt_note, "Cancel for partial refund");

    // Re-cancelling an already cancelled order -> 409 without calling QPay
    const rDup = await cancelRoute.POST(
      makeJsonReq("https://quest.candyxen.com/api/qpay/ebarimt/cancel", {
        paymentId: "pay-cn-1",
      })
    );
    assert.equal(rDup.status, 409);

    // DB sync failure after QPay cancel returns 500 with ebarimtId + ddtd
    const dbErrMock = createMockSupabase(
      {
        advertiser_orders: [
          {
            id: ORDER_ID,
            contact: "owner@example.com",
            org_name: "Acme",
            payment_ref: "DAAL-CN02",
            qpay_payment_id: "pay-cn-2",
            ebarimt_status: "issued",
            qpay_ebarimt_id: "eb-hist-2",
            ebarimt_ddtd: "444412345678901234567890123456789",
          },
        ],
      },
      {
        beforeQuery(qb) {
          if (qb.table === "advertiser_orders" && qb.op === "update") {
            return { data: null, error: { code: "XX000", message: "db failure" } };
          }
        },
      }
    );
    globalThis.__ROUTE_TEST_CTX__.supabaseAdmin = dbErrMock;
    globalThis.fetch = async (url, init = {}) => {
      const u = String(url);
      if (u.endsWith("/v2/auth/token")) {
        return new Response(JSON.stringify({ access_token: "tok", expires_in: 3600 }), { status: 200 });
      }
      if (init.method === "DELETE" && u.includes("/v2/ebarimt_v3/pay-cn-2")) {
        return new Response(JSON.stringify({ status: false, barimt_status: "CANCELLED" }), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    };
    const r500 = await cancelRoute.POST(
      makeJsonReq("https://quest.candyxen.com/api/qpay/ebarimt/cancel", { paymentId: "pay-cn-2" })
    );
    assert.equal(r500.status, 500);
    const body500 = await r500.json();
    assert.equal(body500.ebarimtId, "eb-hist-2");
    assert.equal(body500.ddtd, "444412345678901234567890123456789");
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("Route: POST /api/qpay/refund enforces paid status, ebarimt guard, pending/quota guard, single composite .or(), and rollback", async () => {
  setupQPayEnv();
  const origFetch = globalThis.fetch;

  try {
    globalThis.__ROUTE_TEST_CTX__.isAdmin = true;

    // (1) Blocks pending submissions > 0 and restores task is_active + refund_status
    const dbPending = createMockSupabase({
      advertiser_orders: [
        {
          id: ORDER_ID,
          status: "live",
          refund_status: null,
          ebarimt_status: null, // Legacy NULL row must still lock cleanly!
          qpay_ebarimt_id: null,
          qpay_payment_id: "pay-ref-1",
          package_type: "survey",
          estimated_price_mnt: 50000,
          published_task_id: TASK_ID,
        },
      ],
      tasks: [{ id: TASK_ID, quota_used: 0, is_active: true }],
      task_submissions: [{ id: "sub-1", task_id: TASK_ID, status: "pending" }],
    });
    globalThis.__ROUTE_TEST_CTX__.supabaseAdmin = dbPending;

    const rPending = await refundRoute.POST(
      makeJsonReq("https://quest.candyxen.com/api/qpay/refund", { paymentId: "pay-ref-1" })
    );
    assert.equal(rPending.status, 409);
    assert.equal((await rPending.json()).code, "PARTIAL_COMPLETION_USE_BANK_REFUND");
    assert.equal(dbPending.tables.tasks[0].is_active, true, "Task must be restored on rejection!");
    assert.equal(dbPending.tables.advertiser_orders[0].refund_status, null, "Lock must be released!");

    // (2) Succeeds on legacy ebarimt_status = null row when quota_used=0 and pending=0
    dbPending.tables.task_submissions = [];
    globalThis.fetch = async (url, init = {}) => {
      const u = String(url);
      if (u.endsWith("/v2/auth/token")) {
        return new Response(JSON.stringify({ access_token: "tok", expires_in: 3600 }), { status: 200 });
      }
      if (init.method === "DELETE" && u.includes("/v2/payment/refund/pay-ref-1")) {
        // Verify task was paused while QPay refund is in flight!
        assert.equal(dbPending.tables.tasks[0].is_active, false);
        assert.equal(dbPending.tables.advertiser_orders[0].refund_status, "processing");
        return new Response(JSON.stringify({ message: "Refunded" }), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    };

    const order = dbPending.tables.advertiser_orders[0];
    order.qpay_ebarimt_id = "ISSUING";
    order.ebarimt_lock_at = new Date(Date.now() - 120_000).toISOString();
    const unresolvedRefund = await refundRoute.POST(
      makeJsonReq("https://quest.candyxen.com/api/qpay/refund", { paymentId: "pay-ref-1" })
    );
    assert.equal(unresolvedRefund.status, 409);
    assert.equal((await unresolvedRefund.json()).code, "EBARIMT_MUST_CANCEL_FIRST");
    assert.equal(order.qpay_ebarimt_id, "ISSUING");
    assert.equal(dbPending.tables.tasks[0].is_active, true);
    order.qpay_ebarimt_id = null;
    order.ebarimt_lock_at = null;

    const rRefundOk = await refundRoute.POST(
      makeJsonReq("https://quest.candyxen.com/api/qpay/refund", { paymentId: "pay-ref-1" })
    );
    assert.equal(rRefundOk.status, 200);
    assert.equal(dbPending.tables.advertiser_orders[0].status, "refunded");
    assert.equal(dbPending.tables.advertiser_orders[0].refund_status, "completed");

    // (3) Blocks unpaid (awaiting_payment) order
    const dbUnpaid = createMockSupabase({
      advertiser_orders: [
        {
          id: ORDER_ID,
          status: "awaiting_payment",
          refund_status: null,
          ebarimt_status: "none",
          qpay_ebarimt_id: null,
          qpay_payment_id: "pay-unpaid",
          package_type: "survey",
          estimated_price_mnt: 50000,
          published_task_id: null,
        },
      ],
    });
    globalThis.__ROUTE_TEST_CTX__.supabaseAdmin = dbUnpaid;
    const rUnpaid = await refundRoute.POST(
      makeJsonReq("https://quest.candyxen.com/api/qpay/refund", { paymentId: "pay-unpaid" })
    );
    assert.equal(rUnpaid.status, 409);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("Route: POST /api/admin/data complete_bank_refund closes TOCTOU race and mark_ebarimt_cancelled preserves refund_note", async () => {
  globalThis.__ROUTE_TEST_CTX__.isAdmin = true;

  // (1) TOCTOU race: order transitions to qpay_ebarimt_id='ISSUING' between SELECT and UPDATE -> 409!
  const dbRace = createMockSupabase(
    {
      advertiser_orders: [
        {
          id: ORDER_ID,
          status: "live",
          payment_method: "invoice_auto",
          estimated_price_mnt: 50000,
          refund_status: "requested",
          refunded_mnt: 25000,
          ebarimt_status: "none",
          qpay_ebarimt_id: null,
          package_type: "survey",
          published_task_id: null,
        },
      ],
    },
    {
      beforeQuery(qb, tables) {
        if (qb.table === "advertiser_orders" && qb.op === "update") {
          tables.advertiser_orders[0].qpay_ebarimt_id = "ISSUING";
        }
      },
    }
  );
  globalThis.__ROUTE_TEST_CTX__.supabaseAdmin = dbRace;
  const rRace = await adminDataRoute.POST(
    makeJsonReq("https://quest.candyxen.com/api/admin/data", {
      action: "complete_bank_refund",
      payload: { id: ORDER_ID, refundMode: "bank", refundNote: "Bank ref #1" },
    })
  );
  assert.equal(rRace.status, 409);
  assert.equal(dbRace.tables.advertiser_orders[0].status, "live");

  // (2) mark_ebarimt_cancelled preserves refund_note, qpay_ebarimt_id, ebarimt_ddtd, qpay_ebarimt_data
  const dbCancel = createMockSupabase({
    advertiser_orders: [
      {
        id: ORDER_ID,
        ebarimt_status: "issued",
        qpay_ebarimt_id: "eb-123",
        ebarimt_ddtd: "555512345678901234567890123456789",
        qpay_ebarimt_data: { id: "eb-123" },
        refund_note: "Keep this refund note intact",
      },
    ],
  });
  globalThis.__ROUTE_TEST_CTX__.supabaseAdmin = dbCancel;
  const rMark = await adminDataRoute.POST(
    makeJsonReq("https://quest.candyxen.com/api/admin/data", {
      action: "mark_ebarimt_cancelled",
      payload: { id: ORDER_ID, note: "Cancelled manually on ebarimt.mn" },
    })
  );
  assert.equal(rMark.status, 200);
  const row = dbCancel.tables.advertiser_orders[0];
  assert.equal(row.ebarimt_status, "cancelled");
  assert.equal(row.ebarimt_note, "Cancelled manually on ebarimt.mn");
  assert.equal(row.refund_note, "Keep this refund note intact");
  assert.equal(row.qpay_ebarimt_id, "eb-123");
  assert.equal(row.ebarimt_ddtd, "555512345678901234567890123456789");
});

test("Route: callback & check tolerate deleted candidate invoices, backfill qpay_payment_id, and reject prefix collision", async () => {
  setupQPayEnv();
  const origFetch = globalThis.fetch;

  try {
    // (1) Callback: latest invoice inv-2 returns 404, older invoice inv-1 is PAID -> backfills qpay_payment_id on already-live order!
    const dbCb = createMockSupabase({
      advertiser_orders: [
        {
          id: ORDER_ID,
          creator_id: USER_ID,
          status: "live",
          refund_status: null,
          payment_ref: "DAAL-CB01",
          estimated_price_mnt: 50000,
          qpay_invoice_id: "inv-2",
          qpay_invoice_ids: ["inv-1", "inv-2"],
          qpay_payment_id: null,
          qpay_receipt: null,
        },
      ],
    });
    globalThis.__ROUTE_TEST_CTX__.supabaseAdmin = dbCb;

    globalThis.fetch = async (url, init = {}) => {
      const u = String(url);
      if (u.endsWith("/v2/auth/token")) {
        return new Response(JSON.stringify({ access_token: "tok", expires_in: 3600 }), { status: 200 });
      }
      if (u.endsWith("/v2/payment/check")) {
        const body = JSON.parse(String(init.body));
        if (body.object_id === "inv-2") {
          return new Response(JSON.stringify({ error: "INVOICE_NOTFOUND" }), { status: 404 });
        }
        if (body.object_id === "inv-1") {
          return new Response(
            JSON.stringify({
              paid_amount: 50000,
              rows: [{ payment_id: "pay-backfill-1", payment_status: "PAID", payment_amount: 50000 }],
            }),
            { status: 200 }
          );
        }
      }
      return new Response("{}", { status: 404 });
    };

    const sig = qpayLib.signQPayCallbackRef("DAAL-CB01");
    const rCb = await callbackRoute.GET(
      new Request(`https://quest.candyxen.com/api/qpay/callback?ref=DAAL-CB01&sig=${sig}`)
    );
    assert.equal(rCb.status, 200);
    assert.equal(dbCb.tables.advertiser_orders[0].qpay_payment_id, "pay-backfill-1");

    // (2) Callback rejects prefix collision DAAL-12345 when ref=DAAL-1234
    const dbPrefix = createMockSupabase({
      advertiser_orders: [
        {
          id: ORDER_ID,
          creator_id: USER_ID,
          status: "awaiting_payment",
          refund_status: null,
          payment_ref: "DAAL-1234",
          estimated_price_mnt: 50000,
          qpay_invoice_id: null,
          qpay_invoice_ids: [],
          qpay_payment_id: null,
        },
      ],
    });
    globalThis.__ROUTE_TEST_CTX__.supabaseAdmin = dbPrefix;
    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.endsWith("/v2/auth/token")) {
        return new Response(JSON.stringify({ access_token: "tok", expires_in: 3600 }), { status: 200 });
      }
      if (u.includes("/v2/payment/pay-other")) {
        return new Response(
          JSON.stringify({
            payment_id: "pay-other",
            payment_status: "PAID",
            payment_amount: 50000,
            sender_invoice_no: "DAAL-12345",
          }),
          { status: 200 }
        );
      }
      return new Response("{}", { status: 404 });
    };
    const sigPrefix = qpayLib.signQPayCallbackRef("DAAL-1234");
    const rPrefix = await callbackRoute.GET(
      new Request(`https://quest.candyxen.com/api/qpay/callback?ref=DAAL-1234&sig=${sigPrefix}&qpay_payment_id=pay-other`)
    );
    assert.equal(rPrefix.status, 400);

    // (3) Check route also tolerates 404 on inv-2 and backfills qpay_payment_id from inv-1
    const dbCheck = createMockSupabase({
      advertiser_orders: [
        {
          id: ORDER_ID,
          creator_id: USER_ID,
          status: "live",
          refund_status: null,
          payment_ref: "DAAL-CK01",
          estimated_price_mnt: 50000,
          qpay_invoice_id: "inv-2",
          qpay_invoice_ids: ["inv-1", "inv-2"],
          qpay_payment_id: null,
          qpay_receipt: null,
        },
      ],
    });
    globalThis.__ROUTE_TEST_CTX__.supabaseAdmin = dbCheck;
    globalThis.__ROUTE_TEST_CTX__.callerUserId = USER_ID;
    globalThis.__ROUTE_TEST_CTX__.isAdmin = false;
    globalThis.fetch = async (url, init = {}) => {
      const u = String(url);
      if (u.endsWith("/v2/auth/token")) {
        return new Response(JSON.stringify({ access_token: "tok", expires_in: 3600 }), { status: 200 });
      }
      if (u.endsWith("/v2/payment/check")) {
        const body = JSON.parse(String(init.body));
        if (body.object_id === "inv-2") {
          return new Response(JSON.stringify({ error: "INVOICE_NOTFOUND" }), { status: 404 });
        }
        return new Response(
          JSON.stringify({
            paid_amount: 50000,
            rows: [{ payment_id: "pay-check-backfill", payment_status: "PAID", payment_amount: 50000 }],
          }),
          { status: 200 }
        );
      }
      return new Response("{}", { status: 404 });
    };

    const rCheck = await checkRoute.POST(
      makeJsonReq("https://quest.candyxen.com/api/qpay/check", { paymentRef: "DAAL-CK01" })
    );
    assert.equal(rCheck.status, 200);
    assert.equal(dbCheck.tables.advertiser_orders[0].qpay_payment_id, "pay-check-backfill");
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("Route: P1/P2/P3 regressions — complete_bank_refund pending quota & REFUND_IN_PROGRESS, EBARIMT_ALREADY_CREATED guard, stale ISSUING & processing locks, admin GET pending_count", async () => {
  setupQPayEnv();
  const origFetch = globalThis.fetch;

  try {
    globalThis.__ROUTE_TEST_CTX__.isAdmin = true;
    globalThis.__ROUTE_TEST_CTX__.callerUserId = USER_ID;

    // (1) EBARIMT_ALREADY_CREATED sets ebarimt_status='issued' + ALREADY_CREATED_QPAY (blocks downstream refunds!)
    const dbAlready = createMockSupabase({
      profiles: [{ id: USER_ID, is_banned: false, deleted_at: null }],
      advertiser_orders: [
        {
          id: ORDER_ID,
          creator_id: USER_ID,
          contact: "owner@example.com",
          org_name: "Acme",
          payment_ref: "DAAL-AC01",
          campaign_payload: { title: "Survey AC" },
          status: "live",
          refund_status: null,
          ebarimt_status: "none",
          qpay_payment_id: "pay-ac-1",
          qpay_ebarimt_id: null,
          ebarimt_lock_at: null,
        },
      ],
    });
    globalThis.__ROUTE_TEST_CTX__.supabaseAdmin = dbAlready;
    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.endsWith("/v2/auth/token")) {
        return new Response(JSON.stringify({ access_token: "tok", expires_in: 3600 }), { status: 200 });
      }
      if (u.endsWith("/v2/ebarimt_v3/create")) {
        return new Response(JSON.stringify({ error: "EBARIMT_ALREADY_CREATED" }), { status: 400 });
      }
      return new Response("{}", { status: 404 });
    };
    const rAlready = await ebarimtRoute.POST(
      makeJsonReq("https://quest.candyxen.com/api/qpay/ebarimt", {
        orderId: ORDER_ID,
        receiverType: "CITIZEN",
      })
    );
    assert.equal(rAlready.status, 409);
    assert.equal(dbAlready.tables.advertiser_orders[0].ebarimt_status, "issued");
    assert.equal(dbAlready.tables.advertiser_orders[0].qpay_ebarimt_id, "ALREADY_CREATED_QPAY");
    assert.equal(dbAlready.tables.advertiser_orders[0].ebarimt_lock_at, null);
    assert.ok(
      String(dbAlready.tables.advertiser_orders[0].ebarimt_note).includes("EBARIMT_ALREADY_CREATED")
    );

    // Downstream complete_bank_refund MUST now block with EBARIMT_MUST_CANCEL_FIRST
    const rBlockedBank = await adminDataRoute.POST(
      makeJsonReq("https://quest.candyxen.com/api/admin/data", {
        action: "complete_bank_refund",
        payload: { id: ORDER_ID, refundMode: "bank", refundNote: "try refund" },
      })
    );
    assert.equal(rBlockedBank.status, 409);
    assert.equal((await rBlockedBank.json()).code, "EBARIMT_MUST_CANCEL_FIRST");

    // (2) complete_bank_refund returns 409 REFUND_IN_PROGRESS when refund_status === 'processing'
    const dbProc = createMockSupabase({
      advertiser_orders: [
        {
          id: ORDER_ID,
          status: "live",
          payment_method: "invoice_auto",
          estimated_price_mnt: 50000,
          refund_status: "processing",
          refund_lock_at: new Date().toISOString(),
          ebarimt_status: "none",
          qpay_ebarimt_id: null,
          package_type: "survey",
          published_task_id: null,
        },
      ],
    });
    globalThis.__ROUTE_TEST_CTX__.supabaseAdmin = dbProc;
    const rProc = await adminDataRoute.POST(
      makeJsonReq("https://quest.candyxen.com/api/admin/data", {
        action: "complete_bank_refund",
        payload: { id: ORDER_ID, refundMode: "bank" },
      })
    );
    assert.equal(rProc.status, 409);
    assert.equal((await rProc.json()).code, "REFUND_IN_PROGRESS");

    // (3) complete_bank_refund clears stale ISSUING (>90s) AND preserves pending worker submissions in quota_total
    const staleEbarimtAt = new Date(Date.now() - 120_000).toISOString();
    const dbBankQuota = createMockSupabase({
      advertiser_orders: [
        {
          id: ORDER_ID,
          status: "live",
          payment_method: "invoice_auto",
          estimated_price_mnt: 50000,
          refund_status: "requested",
          refunded_mnt: 20000,
          ebarimt_status: "none",
          qpay_ebarimt_id: "ISSUING",
          ebarimt_lock_at: staleEbarimtAt,
          package_type: "survey",
          published_task_id: TASK_ID,
        },
      ],
      tasks: [{ id: TASK_ID, quota_total: 10, quota_used: 3, is_active: true }],
      task_submissions: [
        { id: "p1", task_id: TASK_ID, status: "pending" },
        { id: "p2", task_id: TASK_ID, status: "pending" },
      ],
    });
    globalThis.__ROUTE_TEST_CTX__.supabaseAdmin = dbBankQuota;
    const rBankOk = await adminDataRoute.POST(
      makeJsonReq("https://quest.candyxen.com/api/admin/data", {
        action: "complete_bank_refund",
        payload: { id: ORDER_ID, refundMode: "bank", refundNote: "Paid #99" },
      })
    );
    assert.equal(rBankOk.status, 200);
    assert.equal(dbBankQuota.tables.advertiser_orders[0].status, "refunded");
    assert.equal(dbBankQuota.tables.advertiser_orders[0].qpay_ebarimt_id, null);
    assert.equal(dbBankQuota.tables.advertiser_orders[0].ebarimt_lock_at, null);
    assert.equal(dbBankQuota.tables.tasks[0].quota_total, 5, "Must preserve quota_used (3) + pending (2) = 5!");

    // (4) /api/qpay/refund reconciles stale 'processing' lock (>120s) when QPay reports REFUNDED
    const staleRefundAt = new Date(Date.now() - 180_000).toISOString();
    const dbStaleRef = createMockSupabase({
      advertiser_orders: [
        {
          id: ORDER_ID,
          status: "live",
          refund_status: "processing",
          refund_lock_at: staleRefundAt,
          ebarimt_status: "none",
          qpay_ebarimt_id: null,
          qpay_payment_id: "pay-stale-1",
          package_type: "survey",
          estimated_price_mnt: 50000,
          published_task_id: TASK_ID,
        },
      ],
      tasks: [{ id: TASK_ID, quota_total: 5, quota_used: 0, is_active: true }],
      task_submissions: [],
    });
    globalThis.__ROUTE_TEST_CTX__.supabaseAdmin = dbStaleRef;
    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.endsWith("/v2/auth/token")) {
        return new Response(JSON.stringify({ access_token: "tok", expires_in: 3600 }), { status: 200 });
      }
      if (u.includes("/v2/payment/pay-stale-1")) {
        return new Response(
          JSON.stringify({ payment_id: "pay-stale-1", payment_status: "REFUNDED", payment_amount: 50000 }),
          { status: 200 }
        );
      }
      return new Response("{}", { status: 404 });
    };
    const rReconciled = await refundRoute.POST(
      makeJsonReq("https://quest.candyxen.com/api/qpay/refund", { paymentId: "pay-stale-1" })
    );
    assert.equal(rReconciled.status, 200);
    const recBody = await rReconciled.json();
    assert.equal(recBody.reconciled, true);
    assert.equal(dbStaleRef.tables.advertiser_orders[0].status, "refunded");
    assert.equal(dbStaleRef.tables.advertiser_orders[0].refund_status, "completed");
    assert.equal(dbStaleRef.tables.advertiser_orders[0].refund_lock_at, null);
    assert.equal(dbStaleRef.tables.tasks[0].is_active, false);

    // (5) GET /api/admin/data attaches pending_count per task
    const dbGetAdmin = createMockSupabase({
      tasks: [{ id: TASK_ID, title: "T1", quota_total: 10, quota_used: 1 }],
      task_submissions: [
        { id: "s1", task_id: TASK_ID, user_id: USER_ID, status: "pending" },
        { id: "s2", task_id: TASK_ID, user_id: OTHER_USER_ID, status: "pending" },
      ],
      redemptions: [],
      promo_codes: [],
      advertiser_orders: [],
      profiles: [],
      creator_access_requests: [],
      support_tickets: [],
    });
    globalThis.__ROUTE_TEST_CTX__.supabaseAdmin = dbGetAdmin;
    const rGetAdmin = await adminDataRoute.GET(
      new Request("https://quest.candyxen.com/api/admin/data")
    );
    assert.equal(rGetAdmin.status, 200);
    const adminJson = await rGetAdmin.json();
    assert.equal(adminJson.allTasks[0].pending_count, 2);

    // (6) complete_bank_refund preserves quota_total when pending count query errors
    const dbQuotaErr = createMockSupabase(
      {
        advertiser_orders: [
          {
            id: ORDER_ID,
            status: "live",
            payment_method: "invoice_auto",
            estimated_price_mnt: 50000,
            refund_status: "requested",
            refunded_mnt: 20000,
            ebarimt_status: "none",
            qpay_ebarimt_id: null,
            package_type: "survey",
            published_task_id: TASK_ID,
          },
        ],
        tasks: [{ id: TASK_ID, quota_total: 10, quota_used: 3, is_active: true }],
        task_submissions: [{ id: "p1", task_id: TASK_ID, status: "pending" }],
      },
      {
        beforeQuery(qb) {
          if (qb.table === "task_submissions" && qb.headOnly) {
            return { data: null, count: null, error: { code: "XX000", message: "timeout" } };
          }
        },
      }
    );
    globalThis.__ROUTE_TEST_CTX__.supabaseAdmin = dbQuotaErr;
    const rBankQuotaErr = await adminDataRoute.POST(
      makeJsonReq("https://quest.candyxen.com/api/admin/data", {
        action: "complete_bank_refund",
        payload: { id: ORDER_ID, refundMode: "bank", refundNote: "Paid #100" },
      })
    );
    assert.equal(rBankQuotaErr.status, 200);
    assert.equal(dbQuotaErr.tables.tasks[0].is_active, false);
    assert.equal(dbQuotaErr.tables.tasks[0].quota_total, 10, "Must NOT clobber quota_total when pending count errors!");

    // (7) complete_bank_refund stale-lock guard NEVER wipes a real historical qpay_ebarimt_id
    const dbHistGuard = createMockSupabase(
      {
        advertiser_orders: [
          {
            id: ORDER_ID,
            status: "live",
            payment_method: "invoice_auto",
            estimated_price_mnt: 50000,
            refund_status: "requested",
            refunded_mnt: 20000,
            ebarimt_status: "none",
            qpay_ebarimt_id: "ISSUING",
            ebarimt_lock_at: staleEbarimtAt,
            package_type: "survey",
            published_task_id: null,
          },
        ],
      },
      {
        beforeQuery(qb, tables) {
          if (qb.table === "advertiser_orders" && qb.op === "update") {
            tables.advertiser_orders[0].ebarimt_status = "cancelled";
            tables.advertiser_orders[0].qpay_ebarimt_id = "eb-real-history-id";
          }
        },
      }
    );
    globalThis.__ROUTE_TEST_CTX__.supabaseAdmin = dbHistGuard;
    const rHistBlocked = await adminDataRoute.POST(
      makeJsonReq("https://quest.candyxen.com/api/admin/data", {
        action: "complete_bank_refund",
        payload: { id: ORDER_ID, refundMode: "bank" },
      })
    );
    assert.equal(rHistBlocked.status, 409);
    assert.equal(
      dbHistGuard.tables.advertiser_orders[0].qpay_ebarimt_id,
      "eb-real-history-id",
      "Stale ISSUING recovery must NEVER wipe a real historical qpay_ebarimt_id!"
    );

    // (8) /api/qpay/refund fails closed (500 + rolls back lock & task) when pending count errors
    let qpayRefundCalledOnErr = false;
    globalThis.fetch = async (url, init = {}) => {
      const u = String(url);
      if (u.endsWith("/v2/auth/token")) {
        return new Response(JSON.stringify({ access_token: "tok", expires_in: 3600 }), { status: 200 });
      }
      if (init.method === "DELETE" && u.includes("/v2/payment/refund/")) {
        qpayRefundCalledOnErr = true;
        return new Response(JSON.stringify({ message: "Refunded" }), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    };
    const dbRefCountErr = createMockSupabase(
      {
        advertiser_orders: [
          {
            id: ORDER_ID,
            status: "live",
            refund_status: null,
            ebarimt_status: "none",
            qpay_ebarimt_id: null,
            qpay_payment_id: "pay-cnt-err",
            package_type: "survey",
            estimated_price_mnt: 50000,
            published_task_id: TASK_ID,
          },
        ],
        tasks: [{ id: TASK_ID, quota_total: 10, quota_used: 0, is_active: true }],
        task_submissions: [{ id: "p1", task_id: TASK_ID, status: "pending" }],
      },
      {
        beforeQuery(qb) {
          if (qb.table === "task_submissions" && qb.headOnly) {
            return { data: null, count: null, error: { code: "XX000", message: "db error" } };
          }
        },
      }
    );
    globalThis.__ROUTE_TEST_CTX__.supabaseAdmin = dbRefCountErr;
    const rRefCountErr = await refundRoute.POST(
      makeJsonReq("https://quest.candyxen.com/api/qpay/refund", { paymentId: "pay-cnt-err" })
    );
    assert.equal(rRefCountErr.status, 500);
    assert.equal(qpayRefundCalledOnErr, false, "Must NOT call QPay refund when pending count query fails!");
    assert.equal(dbRefCountErr.tables.tasks[0].is_active, true, "Task must be restored on fail-closed abort!");
    assert.equal(dbRefCountErr.tables.advertiser_orders[0].refund_status, null, "Processing lock must be released!");

    // (9) /api/cron/reconcile preserves both unresolved ISSUING locks
    process.env.CRON_SECRET = "cron-test-secret";
    const freshEbarimtAt = new Date(Date.now() - 10_000).toISOString();
    const dbCron = createMockSupabase({
      advertiser_orders: [
        {
          id: "cccccccc-cccc-cccc-cccc-cccccccccccc",
          ebarimt_status: "none",
          qpay_ebarimt_id: "ISSUING",
          ebarimt_lock_at: staleEbarimtAt,
        },
        {
          id: "dddddddd-dddd-dddd-dddd-dddddddddddd",
          ebarimt_status: "none",
          qpay_ebarimt_id: "ISSUING",
          ebarimt_lock_at: freshEbarimtAt,
        },
      ],
      tasks: [],
      site_settings: [],
      admin_revoked_sessions: [],
      rate_limit_buckets: [],
    });
    globalThis.__ROUTE_TEST_CTX__.supabaseAdmin = dbCron;
    const rCron = await reconcileRoute.GET(
      new Request("https://quest.candyxen.com/api/cron/reconcile", {
        headers: { Authorization: "Bearer cron-test-secret" },
      })
    );
    assert.equal(rCron.status, 200);
    const cronJson = await rCron.json();
    assert.equal(cronJson.clearedStaleEbarimtLocks, 0);
    assert.equal(dbCron.tables.advertiser_orders[0].qpay_ebarimt_id, "ISSUING");
    assert.equal(dbCron.tables.advertiser_orders[1].qpay_ebarimt_id, "ISSUING");

    // (10) GET /api/admin/data falls back to exact per-task count when bulk pending scan errors
    const dbAdminFallback = createMockSupabase(
      {
        tasks: [{ id: TASK_ID, title: "T1", quota_total: 10, quota_used: 1 }],
        task_submissions: [
          { id: "s1", task_id: TASK_ID, user_id: USER_ID, status: "pending" },
          { id: "s2", task_id: TASK_ID, user_id: OTHER_USER_ID, status: "pending" },
          { id: "s3", task_id: TASK_ID, user_id: "33333333-3333-3333-3333-333333333333", status: "pending" },
        ],
        redemptions: [],
        promo_codes: [],
        advertiser_orders: [
          {
            id: ORDER_ID,
            status: "live",
            refund_status: null,
            qpay_payment_id: "pay-fb-1",
            published_task_id: TASK_ID,
          },
        ],
        profiles: [],
        creator_access_requests: [],
        support_tickets: [],
      },
      {
        beforeQuery(qb) {
          if (qb.table === "task_submissions" && !qb.headOnly && qb.filters.length === 1) {
            return { data: null, error: { code: "XX000", message: "bulk scan failed" } };
          }
        },
      }
    );
    globalThis.__ROUTE_TEST_CTX__.supabaseAdmin = dbAdminFallback;
    const rAdminFallback = await adminDataRoute.GET(
      new Request("https://quest.candyxen.com/api/admin/data")
    );
    assert.equal(rAdminFallback.status, 200);
    const adminFbJson = await rAdminFallback.json();
    assert.equal(adminFbJson.allTasks[0].pending_count, 3);
  } finally {
    globalThis.fetch = origFetch;
  }
});
