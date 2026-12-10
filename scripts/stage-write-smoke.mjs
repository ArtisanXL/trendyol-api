// Manual smoke test of the stage-only test-order APIs. Never run by vitest or CI.
//
// Uses the BUILT package, so run `pnpm build` first. Creates a real test order on Trendyol STAGE, walks one
// package to Shipped and Delivered, creates a return claim on it and moves that claim to WaitingInAction. Prints statuses and shapes
// (key names, types, counts) only, never bodies, ids of customers, credentials or hosts.
//
//   pnpm build
//   TRENDYOL_STAGE_BASE_URL=... TRENDYOL_SUPPLIER_ID=... TRENDYOL_API_KEY=... TRENDYOL_API_SECRET=... \
//     TRENDYOL_STAGE_BARCODE=... node scripts/stage-write-smoke.mjs [--steps create,ship,deliver,claim,waiting]
//
// Environment:
//   TRENDYOL_STAGE_BASE_URL   required, the stage base URL including `/integration` (or a forwarder to it)
//   TRENDYOL_STAGE_HEADERS    optional JSON object of extra request headers (for a forwarder's secret)
//   TRENDYOL_STAGE_BARCODE    required, a barcode of a stocked, approved product of the stage seller
//   TRENDYOL_STAGE_SHIPMENT_COMPANY_ID   optional, `shipmentCompanyId` of the claim (default 4)
//   TRENDYOL_SUPPLIER_ID, TRENDYOL_API_KEY, TRENDYOL_API_SECRET   required stage credentials
// Refuses the production host, like the library does.

import { TrendyolClient } from "../dist/index.js";
import { StageApi } from "../dist/stage.js";

const DAY_MS = 86_400_000;

const env = process.env;
const missing = [
  "TRENDYOL_STAGE_BASE_URL",
  "TRENDYOL_STAGE_BARCODE",
  "TRENDYOL_SUPPLIER_ID",
  "TRENDYOL_API_KEY",
  "TRENDYOL_API_SECRET",
].filter((name) => !env[name]);
if (missing.length > 0) {
  console.error(`Missing environment variables: ${missing.join(", ")}`);
  process.exit(2);
}

const stepsArg = process.argv.includes("--steps")
  ? process.argv[process.argv.indexOf("--steps") + 1]
  : "create,ship,deliver,claim,waiting";
const steps = new Set(stepsArg.split(","));
const known = ["create", "ship", "deliver", "return", "claim", "waiting"];
const unknown = [...steps].filter((name) => !known.includes(name));
if (unknown.length > 0 || (steps.size > 0 && !steps.has("create"))) {
  console.error(
    unknown.length > 0
      ? `Unknown steps: ${unknown.join(", ")}`
      : "Every step works on the order this run creates, so `create` must be among the steps",
  );
  process.exit(2);
}

function shape(value, depth = 0) {
  if (Array.isArray(value))
    return `array(${value.length})${value.length && depth < 2 ? `<${shape(value[0], depth + 1)}>` : ""}`;
  if (value === null) return "null";
  if (typeof value === "object") {
    if (depth >= 2) return "object";
    return `{${Object.entries(value)
      .map(([k, v]) => `${k}:${shape(v, depth + 1)}`)
      .join(",")}}`;
  }
  return typeof value;
}

let extraHeaders;
try {
  extraHeaders = env.TRENDYOL_STAGE_HEADERS ? JSON.parse(env.TRENDYOL_STAGE_HEADERS) : undefined;
} catch {
  extraHeaders = null;
}
if (
  extraHeaders === null ||
  (extraHeaders !== undefined &&
    (typeof extraHeaders !== "object" ||
      Array.isArray(extraHeaders) ||
      Object.values(extraHeaders).some((value) => typeof value !== "string")))
) {
  console.error("TRENDYOL_STAGE_HEADERS must be a JSON object whose values are strings");
  process.exit(2);
}

const client = new TrendyolClient({
  sellerId: env.TRENDYOL_SUPPLIER_ID,
  apiKey: env.TRENDYOL_API_KEY,
  apiSecret: env.TRENDYOL_API_SECRET,
  baseUrl: env.TRENDYOL_STAGE_BASE_URL,
  ...(extraHeaders && { headers: extraHeaders }),
});
let stage;
try {
  stage = new StageApi(client);
} catch (error) {
  console.error(`Refused: ${error.message}`);
  process.exit(2);
}

async function step(name, run) {
  try {
    const result = await run();
    console.log(`${name}: ok${result === undefined ? "" : ` ${shape(result)}`}`);
    return { ok: true, result };
  } catch (error) {
    console.log(`${name}: FAILED ${error.name} status=${error.status ?? "-"}`);
    return { ok: false };
  }
}

const person = { first: "Test", last: "Buyer" };
const address = {
  addressText: "Test address 1",
  city: "Istanbul",
  district: "Kadikoy",
  phone: "5551112233",
  email: "test@example.com",
};
let orderNumber;
let pkg;

if (steps.has("create")) {
  const created = await step("createTestOrder", () =>
    stage.createTestOrder({
      customer: { customerFirstName: person.first, customerLastName: person.last },
      invoiceAddress: { ...address, invoiceFirstName: person.first, invoiceLastName: person.last },
      shippingAddress: {
        ...address,
        shippingFirstName: person.first,
        shippingLastName: person.last,
      },
      lines: [{ barcode: env.TRENDYOL_STAGE_BARCODE, quantity: 1 }],
    }),
  );
  if (!created.ok) process.exit(1);
  orderNumber = created.result.orderNumber;
}

async function findPackage() {
  const now = Date.now();
  for (let attempt = 0; attempt < 6; attempt++) {
    const page = await client.orders.getPackagesStream({
      lastModifiedStartDate: now - 2 * DAY_MS,
      lastModifiedEndDate: now + 60_000,
      size: 200,
    });
    const found = page.content.find((p) => p.orderNumber === orderNumber);
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 5000));
  }
  throw new Error("package not found in the order stream");
}

if (orderNumber !== undefined) {
  const found = await step("find package in order stream", async () => {
    pkg = await findPackage();
    return { status: pkg.status, lines: pkg.lines.length };
  });
  if (!found.ok) process.exit(1);
}

const advance = async (name, status) => {
  if (!pkg) return;
  await step(`updateTestOrderStatus ${name}`, async () => {
    await stage.updateTestOrderStatus(pkg.shipmentPackageId, {
      status,
      lines: pkg.lines.map((line) => ({ lineId: line.lineId, quantity: line.quantity ?? 1 })),
    });
  });
};
if (steps.has("ship")) await advance("Shipped", "Shipped");
if (steps.has("deliver")) await advance("Delivered", "Delivered");
// A `Returned` test status makes Trendyol open a claim that is accepted automatically within seconds, so it
// never rests in WaitingInAction. A claim created on a Delivered package stays `Created` and can be moved.
if (steps.has("return")) await advance("Returned", "Returned");

async function findClaim() {
  for (let attempt = 0; attempt < 20; attempt++) {
    const now = Date.now();
    const page = await client.claims.getClaims(
      { startDate: now - 2 * DAY_MS, endDate: now },
      { page: 0, size: 50 },
    );
    const found = page.content.find((claim) => claim.orderNumber === orderNumber);
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  throw new Error("claim not found");
}

let claim;
if (steps.has("claim") && pkg) {
  await step("createClaim (raw, not part of the package API)", () =>
    client.post(`order/sellers/${client.sellerId}/claims/create`, {
      body: {
        orderNumber,
        shipmentCompanyId: Number(env.TRENDYOL_STAGE_SHIPMENT_COMPANY_ID ?? 4),
        claimItems: [{ barcode: env.TRENDYOL_STAGE_BARCODE, quantity: 1, reasonId: 401 }],
      },
    }),
  );
}
if ((steps.has("claim") || steps.has("return")) && pkg) {
  const found = await step("find claim", async () => {
    claim = await findClaim();
    return {
      orderShipmentPackageIdIsPackageId: claim.orderShipmentPackageId === pkg.shipmentPackageId,
    };
  });
  if (!found.ok) process.exit(1);
}
if (steps.has("waiting") && claim) {
  await step("moveTestClaimToWaitingInAction", async () => {
    await stage.moveTestClaimToWaitingInAction(claim.orderShipmentPackageId);
  });
  await step("read claim status", async () => {
    const now = Date.now();
    const raw = await client.get(`order/sellers/${client.sellerId}/claims`, {
      query: { startDate: now - 2 * DAY_MS, endDate: now, size: 50, page: 0 },
    });
    const mine = raw.content.find((c) => String(c.orderNumber) === orderNumber);
    console.log(
      `  claim item statuses: ${mine.items.flatMap((i) => i.claimItems.map((ci) => ci.claimItemStatus.name)).join(",")}`,
    );
  });
}
