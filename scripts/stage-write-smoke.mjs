// Manual smoke test of the stage-only test-order APIs. Never run by vitest or CI.
//
// Uses the BUILT package, so run `pnpm build` first. Creates a real test order on Trendyol STAGE, walks one
// package forward and, with --returned, moves its claim to WaitingInAction. Prints statuses and shapes
// (key names, types, counts) only, never bodies, ids of customers, credentials or hosts.
//
//   pnpm build
//   TRENDYOL_STAGE_BASE_URL=... TRENDYOL_SUPPLIER_ID=... TRENDYOL_API_KEY=... TRENDYOL_API_SECRET=... \
//     TRENDYOL_STAGE_BARCODE=... node scripts/stage-write-smoke.mjs [--steps create,ship,deliver,return,claim]
//
// Environment:
//   TRENDYOL_STAGE_BASE_URL   required, the stage base URL including `/integration` (or a forwarder to it)
//   TRENDYOL_STAGE_HEADERS    optional JSON object of extra request headers (for a forwarder's secret)
//   TRENDYOL_STAGE_BARCODE    required, a barcode of a stocked, approved product of the stage seller
//   TRENDYOL_SUPPLIER_ID, TRENDYOL_API_KEY, TRENDYOL_API_SECRET   required stage credentials
// Refuses the production host, like the library does.

import { DAY_MS, TrendyolClient } from "../dist/index.js";
import { StageApi } from "../dist/stage.js";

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
  : "create,ship,deliver,return,claim";
const steps = new Set(stepsArg.split(","));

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
  console.error("TRENDYOL_STAGE_HEADERS must be a JSON object");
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
    const found = page.content.find(
      (p) => orderNumber === undefined || p.orderNumber === orderNumber,
    );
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
if (steps.has("return")) await advance("Returned", "Returned");

if (steps.has("claim") && pkg) {
  await step("moveTestClaimToWaitingInAction", async () => {
    await stage.moveTestClaimToWaitingInAction(pkg.shipmentPackageId);
  });
}
