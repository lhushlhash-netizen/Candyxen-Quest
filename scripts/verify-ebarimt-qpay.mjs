import assert from "node:assert/strict";
import fs from "node:fs";
import module from "node:module";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import QRCode from "qrcode";

const ROOT = path.resolve(import.meta.dirname, "..");

// Register Node 24 resolve/load hooks so we can import `@/*` TS files and stub `server-only`
module.registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") {
      return {
        shortCircuit: true,
        url: "data:text/javascript,export default {};",
      };
    }
    if (specifier === "next/server") {
      return nextResolve("next/server.js", context);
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
});

const ebarimtLib = await import("@/lib/ebarimt");
const qpayLib = await import("@/lib/qpay");

// =============================================================================
// 1. P0-1: eBarimt 3.0 Tax Fields on POST /v2/invoice
// =============================================================================
test("P0-1: buildEbarimtInvoiceTaxFields returns null when unconfigured or invalid", () => {
  assert.equal(ebarimtLib.buildEbarimtInvoiceTaxFields(50_000, "Test", {}), null);
  assert.equal(
    ebarimtLib.buildEbarimtInvoiceTaxFields(50_000, "Test", {
      districtCode: "3505",
      classificationCode: "",
    }),
    null
  );
  assert.equal(
    ebarimtLib.buildEbarimtInvoiceTaxFields(50_000, "Test", {
      districtCode: "35",
      classificationCode: "8311110",
    }),
    null
  );
  assert.equal(
    ebarimtLib.buildEbarimtInvoiceTaxFields(50_000, "Test", {
      districtCode: "3505",
      classificationCode: "123",
    }),
    null
  );
});

test("P0-1: buildEbarimtInvoiceTaxFields computes Non-VAT (default tax_type=2) and VAT+CityTax math to 4 decimals", () => {
  const nonVat = ebarimtLib.buildEbarimtInvoiceTaxFields(50_000, "Survey: A/B <test>", {
    districtCode: "3505",
    classificationCode: "8311110",
  });
  assert.ok(nonVat);
  assert.equal(nonVat.district_code, "3505");
  assert.equal(nonVat.tax_type, "2");
  assert.equal(nonVat.calculate_vat, false);
  assert.equal(nonVat.lines.length, 1);
  assert.equal(nonVat.lines[0].line_quantity, "1.0000");
  assert.equal(nonVat.lines[0].line_unit_price, "50000.0000");
  assert.equal(nonVat.lines[0].classification_code, "8311110");
  assert.equal(nonVat.lines[0].taxes, undefined);
  assert.ok(!nonVat.lines[0].line_description.includes(":"));
  assert.ok(!nonVat.lines[0].line_description.includes("<"));

  // VAT payer (tax_type=1, calculateVat=true): 110,000 MNT -> VAT = 10,000.0000
  const vatExact = ebarimtLib.buildEbarimtInvoiceTaxFields(110_000, "CANDYXEN Survey", {
    districtCode: "3505",
    classificationCode: "8311110",
    taxType: "1",
    calculateVat: "true",
    cityTaxRate: "0",
  });
  assert.ok(vatExact);
  assert.equal(vatExact.tax_type, "1");
  assert.equal(vatExact.calculate_vat, true);
  assert.equal(vatExact.lines[0].taxes?.length, 1);
  assert.equal(vatExact.lines[0].taxes?.[0].tax_code, "VAT");
  assert.equal(vatExact.lines[0].taxes?.[0].amount, "10000.0000");

  // VAT 10% + City Tax 2%: 112,000 MNT -> VAT 10,000.0000, CITY_TAX 2,000.0000
  const vatAndCity = ebarimtLib.buildEbarimtInvoiceTaxFields(112_000, "Banner", {
    districtCode: "3505",
    classificationCode: "8311110",
    taxType: "1",
    calculateVat: "true",
    cityTaxRate: "2",
  });
  assert.ok(vatAndCity);
  assert.equal(vatAndCity.lines[0].taxes?.length, 2);
  assert.equal(vatAndCity.lines[0].taxes?.[0].amount, "10000.0000");
  assert.equal(vatAndCity.lines[0].taxes?.[1].tax_code, "CITY_TAX");
  assert.equal(vatAndCity.lines[0].taxes?.[1].amount, "2000.0000");

  // Tax-exempt (tax_type=3) forces calculate_vat=false
  const exempt = ebarimtLib.buildEbarimtInvoiceTaxFields(50_000, "Exempt", {
    districtCode: "3505",
    classificationCode: "8311110",
    taxType: "3",
    calculateVat: "true",
  });
  assert.ok(exempt);
  assert.equal(exempt.calculate_vat, false);
  assert.equal(exempt.lines[0].taxes, undefined);
});

// =============================================================================
// 2. P1-1: Receiver Validation (CITIZEN & COMPANY)
// =============================================================================
test("P1-1: validateEbarimtReceiver handles COMPANY TIN (7-11 digits), sole proprietor Cyrillic/Latin, and CITIZEN 8-digit/empty", () => {
  // Valid COMPANY corporate TINs
  for (const tin of ["1234567", "12345678", "1234567890", "12345678901"]) {
    const r = ebarimtLib.validateEbarimtReceiver("COMPANY", tin);
    assert.equal(r.ok, true, `Expected valid COMPANY TIN: ${tin}`);
    assert.equal(r.normalizedReceiver, tin);
  }
  // Valid COMPANY sole proprietor (Cyrillic lower -> uppercased, Latin -> uppercased)
  const spCyr = ebarimtLib.validateEbarimtReceiver("COMPANY", "уб90123456");
  assert.equal(spCyr.ok, true);
  assert.equal(spCyr.normalizedReceiver, "УБ90123456");

  const spLat = ebarimtLib.validateEbarimtReceiver("COMPANY", "ab90123456");
  assert.equal(spLat.ok, true);
  assert.equal(spLat.normalizedReceiver, "AB90123456");

  // Invalid COMPANY values
  for (const bad of ["", "   ", "123456", "123456789012", "У12345678", "УБ1234567"]) {
    const r = ebarimtLib.validateEbarimtReceiver("COMPANY", bad);
    assert.equal(r.ok, false, `Expected invalid COMPANY value: ${bad}`);
  }

  // Valid CITIZEN values (empty, phone, 8-digit Easy-Registration code starting with 0/1/2)
  assert.equal(ebarimtLib.validateEbarimtReceiver("CITIZEN", "").ok, true);
  assert.equal(ebarimtLib.validateEbarimtReceiver("CITIZEN", "   ").normalizedReceiver, undefined);
  assert.equal(ebarimtLib.validateEbarimtReceiver("CITIZEN", "99112233").ok, true);
  assert.equal(ebarimtLib.validateEbarimtReceiver("CITIZEN", "01234567").ok, true);
  assert.equal(ebarimtLib.validateEbarimtReceiver("CITIZEN", "10004567").ok, true);

  // Invalid CITIZEN values
  for (const bad of ["1234567", "123456789", "УБ90123456", "abc12345"]) {
    assert.equal(ebarimtLib.validateEbarimtReceiver("CITIZEN", bad).ok, false);
  }
});

// =============================================================================
// 3. P1-4: Sanitize invoice_description
// =============================================================================
test("P1-4: sanitizeQPayInvoiceDescription strips forbidden chars and preserves Mongolian Cyrillic", () => {
  const res = ebarimtLib.sanitizeQPayInvoiceDescription(
    'CANDYXEN: "Судалгаа" <script>/\\&🚀 ӨөҮүЁё-2026',
    "CANDYXEN Quest DAAL-123456"
  );
  assert.equal(res, "CANDYXEN Судалгаа script ӨөҮүЁё-2026");
  assert.ok(res.length <= 100);

  const fallback = ebarimtLib.sanitizeQPayInvoiceDescription(":::<<<>>>🚀", "CANDYXEN Quest DAAL-ABCDEF");
  assert.equal(fallback, "CANDYXEN Quest DAAL-ABCDEF");

  const longInput = "А".repeat(150);
  assert.equal(ebarimtLib.sanitizeQPayInvoiceDescription(longInput).length, 100);
});

// =============================================================================
// 4. P1-2, P0-2, P0-6: Error Mapping & Status/Data Row Hydration
// =============================================================================
test("P1-2: mapQPayEbarimtError maps known QPay error codes accurately", () => {
  assert.equal(ebarimtLib.mapQPayEbarimtError(new Error("QPAY_EBARIMT_FAILED:400:PAYMENT_NOT_PAID")).status, 409);
  assert.equal(ebarimtLib.mapQPayEbarimtError(new Error("QPAY_EBARIMT_FAILED:404:PAYMENT_NOTFOUND")).status, 404);
  assert.equal(ebarimtLib.mapQPayEbarimtError(new Error("QPAY_EBARIMT_FAILED:400:ValidationError invalid TIN")).status, 400);
  assert.equal(ebarimtLib.mapQPayEbarimtError(new Error("QPAY_EBARIMT_FAILED:403:QPAY_403_COOLDOWN")).status, 502);
  const dup = ebarimtLib.mapQPayEbarimtError(new Error("QPAY_EBARIMT_FAILED:400:EBARIMT_ALREADY_CREATED"));
  assert.equal(dup.status, 409);
  assert.equal(dup.alreadyCreated, true);
});

test("P0-2 & P0-6: mapEbarimtStatusFromRow never misclassifies ISSUING lock as issued", () => {
  assert.equal(ebarimtLib.mapEbarimtStatusFromRow("none", "ISSUING"), "none");
  assert.equal(ebarimtLib.mapEbarimtStatusFromRow(null, "ISSUING"), "none");
  assert.equal(ebarimtLib.mapEbarimtStatusFromRow(undefined, "barimt-real-id"), "issued");
  assert.equal(ebarimtLib.mapEbarimtStatusFromRow("cancelled", "historical-id"), "cancelled");

  assert.equal(ebarimtLib.mapEbarimtDataFromRow(null, "ISSUING", null), null);
  const hydrated = ebarimtLib.mapEbarimtDataFromRow({
    id: "eb-1",
    ebarimt_receipt_id: "000012345678901234567890123456789",
    ebarimt_qr_data: "QR_DATA_PAYLOAD",
    ebarimt_lottery: "AB 12345678",
    ebarimt_receiver_type: "COMPANY",
    ebarimt_receiver: "1234567",
    amount: "50000",
    vat_amount: "4545.45",
    city_tax_amount: "0",
    barimt_status: "AUTO",
  });
  assert.ok(hydrated);
  assert.equal(hydrated.ddtd, "000012345678901234567890123456789");
  assert.equal(hydrated.qrData, "QR_DATA_PAYLOAD");
  assert.equal(hydrated.lottery, "AB 12345678");
  assert.equal(hydrated.receiverType, "COMPANY");
  assert.equal(hydrated.vatAmount, 4545.45);
});

// =============================================================================
// 5. P0-2 & CSP: Local QR Code Generation (Zero External QR APIs)
// =============================================================================
test("P0-2: qrcode generates local CSP-safe data:image/png;base64 QR URL", async () => {
  const dataUrl = await QRCode.toDataURL("000012345678901234567890123456789|50000", {
    width: 220,
    margin: 1,
    errorCorrectionLevel: "M",
  });
  assert.ok(dataUrl.startsWith("data:image/png;base64,"));
  assert.ok(dataUrl.length > 200);
});

// =============================================================================
// 6. P0-1, P0-6, P1-6, P1-9: Mocked QPay Client Behavior (qpay.ts)
// =============================================================================
test("P0-1, P0-6, P1-6, P1-9: qpay.ts tax fields, strict ebarimt validation, cancel note+confirm, and 403 circuit breaker", async () => {
  const origFetch = globalThis.fetch;
  const origEnv = { ...process.env };
  const calls = [];

  process.env.QPAY_BASE_URL = "https://mock.qpay.test";
  process.env.QPAY_USERNAME = "merchant_u";
  process.env.QPAY_PASSWORD = "merchant_p";
  process.env.QPAY_INVOICE_CODE = "INV_CODE";
  process.env.QPAY_CALLBACK_SECRET = "test_cb_secret";
  process.env.QPAY_DISTRICT_CODE = "3505";
  process.env.QPAY_CLASSIFICATION_CODE = "8311110";
  process.env.QPAY_TAX_TYPE = "1";
  process.env.QPAY_CALCULATE_VAT = "true";
  process.env.QPAY_CITY_TAX_RATE = "0";

  // Reset global QPay caches
  globalThis.__candyxenQpayTokenCache = null;
  globalThis.__candyxenQpay403Cooldown = new Map();
  globalThis.__candyxenQpayInvoices = new Map();

  let mockHandler = async () => new Response("{}", { status: 200 });
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    calls.push({ url: u, method: init.method ?? "GET", body: init.body });
    if (u.endsWith("/v2/auth/token")) {
      return new Response(
        JSON.stringify({
          access_token: `tok_${calls.length}`,
          expires_in: Math.floor(Date.now() / 1000) + 3600,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    return mockHandler(u, init);
  };

  try {
    // (a) createQPayInvoice attaches eBarimt 3.0 tax fields & sanitized description
    let capturedInvoiceBody = null;
    mockHandler = async (u, init) => {
      if (u.endsWith("/v2/invoice")) {
        capturedInvoiceBody = JSON.parse(String(init.body));
        return new Response(
          JSON.stringify({
            invoice_id: "inv-123",
            qr_image: "iVBORw0KGgo=",
            qr_text: "qpay-qr-text",
            qPay_shortUrl: "https://qpay.mn/q/123",
            urls: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response("{}", { status: 404 });
    };

    const inv = await qpayLib.createQPayInvoice({
      senderInvoiceNo: "DAAL-TEST01-R2",
      callbackRef: "DAAL-TEST01",
      amountMnt: 110_000,
      description: 'CANDYXEN: "Судалгаа" <test>',
      forceNew: true,
    });
    assert.equal(inv.invoiceId, "inv-123");
    assert.equal(inv.senderInvoiceNo, "DAAL-TEST01");
    assert.ok(capturedInvoiceBody);
    assert.equal(capturedInvoiceBody.sender_invoice_no, "DAAL-TEST01-R2");
    assert.ok(capturedInvoiceBody.callback_url.includes("ref=DAAL-TEST01&sig="));
    assert.equal(capturedInvoiceBody.district_code, "3505");
    assert.equal(capturedInvoiceBody.tax_type, "1");
    assert.equal(capturedInvoiceBody.calculate_vat, true);
    assert.equal(capturedInvoiceBody.lines[0].classification_code, "8311110");
    assert.equal(capturedInvoiceBody.lines[0].taxes[0].amount, "10000.0000");
    assert.ok(!capturedInvoiceBody.invoice_description.includes(":"));

    // (b) createQPayEbarimt rejects status:false and does NOT fake missing barimt_status as REGISTERED
    mockHandler = async () =>
      new Response(
        JSON.stringify({ id: "eb-bad", status: false, message: "EBARIMT_FAILED" }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    await assert.rejects(
      () => qpayLib.createQPayEbarimt({ paymentId: "pay-1", receiverType: "CITIZEN" }),
      /QPAY_EBARIMT_FAILED/
    );

    mockHandler = async () =>
      new Response(
        JSON.stringify({
          id: "eb-ok-1",
          status: true,
          ebarimt_receipt_id: "000012345678901234567890123456789",
          ebarimt_qr_data: "QR_RAW_STRING",
          ebarimt_lottery: "ZX 88776655",
          ebarimt_receiver_type: "CITIZEN",
          amount: "110000",
          vat_amount: "10000",
          city_tax_amount: "0",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    const eb = await qpayLib.createQPayEbarimt({ paymentId: "pay-1", receiverType: "CITIZEN" });
    assert.equal(eb.id, "eb-ok-1");
    assert.equal(eb.ddtd, "000012345678901234567890123456789");
    assert.equal(eb.barimtStatus, "PENDING"); // Never faked as REGISTERED!
    assert.equal(eb.qrData, "QR_RAW_STRING");
    assert.equal(eb.lottery, "ZX 88776655");

    // (c) cancelQPayEbarimt forwards { note } and rejects unconfirmed 200 responses
    let capturedCancelBody = null;
    mockHandler = async (_u, init) => {
      capturedCancelBody = JSON.parse(String(init.body));
      return new Response(
        JSON.stringify({ status: true, barimt_status: "AUTO", amount: 110_000 }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    };
    const badCancel = await qpayLib.cancelQPayEbarimt("pay-1", "Admin refund note");
    assert.equal(badCancel.ok, false);
    assert.equal(badCancel.errorCode, "UNCONFIRMED_CANCELLATION");
    assert.equal(capturedCancelBody.note, "Admin refund note");

    mockHandler = async () =>
      new Response(
        JSON.stringify({ status: false, barimt_status: "CANCELLED", amount: 0 }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    const okCancel = await qpayLib.cancelQPayEbarimt("pay-1", "Refund approved");
    assert.equal(okCancel.ok, true);

    // (d) P1-9: Circuit breaker triggers 60s cooldown after 2x 403 and avoids hammering /v2/auth/token
    const callsBefore403 = calls.length;
    mockHandler = async () =>
      new Response(JSON.stringify({ error: "FORBIDDEN" }), {
        status: 403,
        headers: { "Content-Type": "application/json" },
      });

    const resp1 = await qpayLib.qpayAuthedFetch("/v2/ebarimt_v3/create", { method: "POST", body: "{}" });
    assert.equal(resp1.status, 403);
    const callsAfterFirst403Pair = calls.length;
    // Should have done: request1 (403) -> auth/token -> retry1 (403)
    assert.equal(callsAfterFirst403Pair - callsBefore403, 3);

    // Next call within 60s MUST short-circuit with 0 network calls!
    const resp2 = await qpayLib.qpayAuthedFetch("/v2/ebarimt_v3/create", { method: "POST", body: "{}" });
    assert.equal(resp2.status, 403);
    const resp2Body = await resp2.json();
    assert.equal(resp2Body.error, "QPAY_403_COOLDOWN");
    assert.equal(calls.length, callsAfterFirst403Pair);
  } finally {
    globalThis.fetch = origFetch;
    process.env = origEnv;
  }
});

// =============================================================================
// 7. SQL Migration & Schema Contract Checks (P0-2, P0-4, P1-7, P2 #22)
// =============================================================================
test("SQL migration and schema.sql contain all eBarimt 3.0 hardening invariants without mojibake", () => {
  const migrationPath = path.join(ROOT, "supabase", "migrations", "20261220_ebarimt_v3_hardening.sql");
  const schemaPath = path.join(ROOT, "supabase", "schema.sql");
  const mig = fs.readFileSync(migrationPath, "utf8");
  const schema = fs.readFileSync(schemaPath, "utf8");

  for (const [name, sql] of [
    ["migration", mig],
    ["schema.sql", schema],
  ]) {
    for (const col of [
      "qpay_ebarimt_data jsonb",
      "ebarimt_ddtd text",
      "ebarimt_lock_at timestamptz",
      "ebarimt_issued_at timestamptz",
      "ebarimt_cancelled_at timestamptz",
      "ebarimt_note text",
    ]) {
      assert.ok(sql.includes(col), `${name} missing column DDL: ${col}`);
    }
    assert.ok(
      sql.includes("qpay_ebarimt_id <> 'ISSUING'"),
      `${name} missing ISSUING exclusion in backfill`
    );
    assert.ok(
      sql.includes("'processing'"),
      `${name} missing 'processing' in refund_status CHECK`
    );
    assert.ok(
      sql.includes("EBARIMT_ISSUING_LOCKED"),
      `${name} missing EBARIMT_ISSUING_LOCKED guard in refund_campaign_order_atomic`
    );
    assert.ok(
      sql.includes("[Татвар / e-Баримт хяналт]"),
      `${name} missing admin tax alert ticket on points refund with issued e-Barimt`
    );
    assert.ok(
      !sql.includes("Ð—Ð°Ñ…"),
      `${name} contains UTF-8 mojibake`
    );
  }
});

// =============================================================================
// 8. Static Security, Audit-Trail, CSP & Zero Public Vendor Leak Verification
// =============================================================================
test("API routes & UI enforce P0/P1/P2 contracts and zero public vendor leaks", () => {
  const adminDataRoute = fs.readFileSync(path.join(ROOT, "src/app/api/admin/data/route.ts"), "utf8");
  const ebarimtRoute = fs.readFileSync(path.join(ROOT, "src/app/api/qpay/ebarimt/route.ts"), "utf8");
  const cancelRoute = fs.readFileSync(path.join(ROOT, "src/app/api/qpay/ebarimt/cancel/route.ts"), "utf8");
  const refundRoute = fs.readFileSync(path.join(ROOT, "src/app/api/qpay/refund/route.ts"), "utf8");
  const invoiceRoute = fs.readFileSync(path.join(ROOT, "src/app/api/qpay/invoice/route.ts"), "utf8");
  const managePage = fs.readFileSync(path.join(ROOT, "src/app/(quest)/advertise/manage/page.tsx"), "utf8");
  const adminClient = fs.readFileSync(path.join(ROOT, "src/components/admin/AdminDashboardClient.tsx"), "utf8");
  const envExample = fs.readFileSync(path.join(ROOT, ".env.example"), "utf8");

  // P0-4 & P0-5 & P0-7
  assert.ok(!cancelRoute.includes("qpay_ebarimt_id: null"), "cancel route must NEVER wipe qpay_ebarimt_id");
  const markCancelledSlice = adminDataRoute.slice(
    adminDataRoute.indexOf('if (action === "mark_ebarimt_cancelled")')
  );
  const cancelUpdateIdx = markCancelledSlice.indexOf('ebarimt_status: "cancelled"');
  assert.ok(cancelUpdateIdx > -1, "mark_ebarimt_cancelled must update ebarimt_status to cancelled");
  assert.ok(
    !markCancelledSlice.slice(cancelUpdateIdx).includes("qpay_ebarimt_id: null"),
    "admin mark_ebarimt_cancelled must NEVER wipe qpay_ebarimt_id when cancelling an issued receipt"
  );
  assert.ok(adminDataRoute.includes("ebarimt_note:"), "admin mark_ebarimt_cancelled must write ebarimt_note");
  assert.ok(adminDataRoute.includes(".limit(500)"), "admin advertiser_orders limit must be 500");
  assert.ok(adminDataRoute.includes("EBARIMT_MUST_CANCEL_FIRST"), "complete_bank_refund must block issued e-Barimt");
  assert.ok(adminDataRoute.includes("REFUND_IN_PROGRESS"), "complete_bank_refund must return REFUND_IN_PROGRESS when processing");
  assert.ok(refundRoute.includes("EBARIMT_MUST_CANCEL_FIRST"), "qpay/refund must block issued e-Barimt");
  assert.ok(refundRoute.includes("refund_lock_at"), "qpay/refund must write and clear refund_lock_at");
  assert.ok(refundRoute.includes("PARTIAL_COMPLETION_USE_BANK_REFUND"), "qpay/refund must block quota_used > 0");
  assert.ok(!refundRoute.includes("IN_FLIGHT_QPAY_REFUNDS"), "qpay/refund must use DB lock, not in-memory Set");
  assert.ok(ebarimtRoute.includes("export async function GET("), "ebarimt route must expose GET");
  assert.ok(ebarimtRoute.includes("EBARIMT_ALREADY_CANCELLED"), "ebarimt route must block cancelled re-issue");
  assert.ok(ebarimtRoute.includes("ALREADY_CREATED_QPAY"), "ebarimt route must block refunds on EBARIMT_ALREADY_CREATED");
  assert.ok(invoiceRoute.includes(".slice(-50)"), "invoice route must retain up to 50 invoice IDs");
  assert.ok(managePage.includes("<OrderEbarimtPanel"), "/advertise/manage must render persistent OrderEbarimtPanel");
  assert.ok(adminClient.includes("Гараар цуцалсан (ebarimt.mn)"), "Admin must include manual ebarimt.mn cancel button");
  assert.ok(adminClient.includes("e-Баримт олгосон (issued)"), "Admin must display issued e-Barimt badge");
  assert.ok(!envExample.includes("candyxen.mn"), ".env.example must use .com, not .mn");
  assert.ok(envExample.includes("QPAY_DISTRICT_CODE="), ".env.example must document QPAY_DISTRICT_CODE");

  // Zero public vendor leaks in customer-facing pages & new components
  const forbiddenVendors = [
    "G2Bulk",
    "FazerCards",
    "MessagePro",
    "CallPro",
    "Twilio",
    "Gemini",
    "NVIDIA",
    "Proxycheck",
    "TIMEWALL_SECRET_KEY",
  ];
  const publicFiles = [
    "src/components/advertise/EbarimtReceiptCard.tsx",
    "src/components/advertise/OrderEbarimtPanel.tsx",
    "src/components/advertise/QPayInvoicePanel.tsx",
    "src/app/(quest)/advertise/manage/page.tsx",
    "src/app/(quest)/refund-policy/page.tsx",
    "src/app/(quest)/faq/page.tsx",
  ];
  for (const rel of publicFiles) {
    const content = fs.readFileSync(path.join(ROOT, rel), "utf8");
    for (const vendor of forbiddenVendors) {
      assert.ok(
        !content.toLowerCase().includes(vendor.toLowerCase()),
        `Vendor leak '${vendor}' found in ${rel}`
      );
    }
  }
});

test("Zero-defect polish migration and schema.sql enforce refund_lock_at, processing blocklist, and stale ISSUING cleanup", () => {
  const migPath = path.join(ROOT, "supabase", "migrations", "20261220_zero_defect_polish.sql");
  const schemaPath = path.join(ROOT, "supabase", "schema.sql");
  const mig = fs.readFileSync(migPath, "utf8");
  const schema = fs.readFileSync(schemaPath, "utf8");

  for (const [name, sql] of [
    ["20261220_zero_defect_polish.sql", mig],
    ["schema.sql", schema],
  ]) {
    assert.ok(sql.includes("refund_lock_at timestamptz"), `${name} missing refund_lock_at column`);
    assert.ok(sql.includes("v_clear_stale_issuing"), `${name} missing stale ISSUING cleanup logic`);
    assert.ok(
      !sql.includes("ao.refund_status in ('requested', 'completed')"),
      `${name} still has refund_status blocklist missing 'processing'`
    );
    for (const fn of [
      "can_submit_to_task",
      "toggle_my_task_active",
      "complete_verified_survey",
      "complete_auto_task",
      "submit_my_task_proof",
      "refund_campaign_order_atomic",
    ]) {
      assert.ok(sql.includes(`public.${fn}(`), `${name} missing function ${fn}`);
    }
  }

  // Admin page must dynamically import AdminDashboardLoader (which lazy-loads AdminDashboardClient with ssr: false)
  const adminPage = fs.readFileSync(path.join(ROOT, "src/app/(quest)/admin/page.tsx"), "utf8");
  const adminLoader = fs.readFileSync(path.join(ROOT, "src/components/admin/AdminDashboardLoader.tsx"), "utf8");
  assert.ok(!adminPage.includes("AdminDashboardClient"), "admin/page.tsx must not reference AdminDashboardClient");
  assert.ok(adminPage.includes('await import('), "admin/page.tsx must dynamically import AdminDashboardLoader");
  assert.ok(adminLoader.includes("ssr: false"), "AdminDashboardLoader must use ssr: false dynamic import");

  // Proofs page must detect Free Fire before MLBB/diamond
  const proofsPage = fs.readFileSync(path.join(ROOT, "src/app/(quest)/proofs/page.tsx"), "utf8");
  assert.ok(
    proofsPage.indexOf('lower.includes("free fire")') < proofsPage.indexOf('lower.includes("mlbb")'),
    "proofs/page.tsx must check free fire before mlbb/diamond"
  );

  // campaigns/update and verify-proof must block 'processing'
  const campUpdate = fs.readFileSync(path.join(ROOT, "src/app/api/campaigns/update/route.ts"), "utf8");
  const verifyProof = fs.readFileSync(path.join(ROOT, "src/app/api/verify-proof/route.ts"), "utf8");
  assert.ok(campUpdate.includes('refund_status === "processing"'), "campaigns/update must block processing");
  assert.ok(verifyProof.includes("(requested,processing,completed)"), "verify-proof must block processing");

  // Genshin regex includes 'mo'
  const g2bulk = fs.readFileSync(path.join(ROOT, "src/lib/g2bulk.ts"), "utf8");
  assert.ok(g2bulk.includes("tw_hk_mo|tw|hk|mo"), "g2bulk.ts Genshin regex must include mo");

  // Sitemap lastModified updated
  const sitemap = fs.readFileSync(path.join(ROOT, "src/app/sitemap.ts"), "utf8");
  assert.ok(sitemap.includes('"2026-12-20"'), "sitemap.ts lastModified must be 2026-12-20");
});
