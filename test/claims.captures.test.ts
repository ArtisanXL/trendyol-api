import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DAY_MS } from "../src/dates.ts";
import { TrendyolApiError, TrendyolClient } from "../src/index.ts";
import { claimIssueReasonCaptures } from "../src/testing/captures/claim-issue-reasons.ts";
import { claimItemAuditCaptures } from "../src/testing/captures/claim-item-audits.ts";
import { claimWriteResults } from "../src/testing/captures/claim-write-results.ts";
import { claimWindows } from "../src/testing/captures/claims.ts";
import { compensationTicketWindows } from "../src/testing/captures/compensation-tickets.ts";
import {
  stageClaimNotClaimable,
  stageClaimQuantityExceeded,
  stageClaimReasonNotFound,
  stageClaimRequestFailed,
  stageClaimShipmentCompanyInvalid,
  stageCreatedClaim,
} from "../src/testing/captures/stage-errors.ts";
import {
  createFakeTrendyol,
  type FakeTrendyol,
  jsonResponse,
  type Reply,
  stageError,
  status,
} from "../src/testing.ts";

// Sanitized captures of real responses (scripts/capture-fixtures.mjs), served by the fake Trendyol and read
// through the real methods.

const APPROVE = "PUT /order/sellers/{sellerId}/claims/{claimId}/items/approve";
const ISSUE = "POST /order/sellers/{sellerId}/claims/{claimId}/issue";

let fake: FakeTrendyol;
let client: TrendyolClient;

beforeEach(() => {
  fake = createFakeTrendyol();
  client = new TrendyolClient({ ...fake.clientOptions(), rateLimit: false });
});

afterEach(() => {
  fake.assertDone();
});

/** A fake whose clock starts at `start` (a day after the captured window, inside the lookback limits). */
function connect(start?: number) {
  const fake = createFakeTrendyol(start === undefined ? {} : { clock: { start } });
  const client = new TrendyolClient({ ...fake.clientOptions(), rateLimit: false });
  return { fake, client };
}

const rows = (pages: { content?: unknown[] | null | undefined }[]) =>
  pages.reduce((n, p) => n + (p.content?.length ?? 0), 0);

describe("captured claim issue reasons", () => {
  it("parses the reference list", async () => {
    const [capture] = claimIssueReasonCaptures;
    const pages = capture?.pages ?? [];
    const reasons = await client.claims.getClaimIssueReasons();
    expect(reasons).toHaveLength(pages[0]?.length ?? 0);
    expect(reasons.length).toBeGreaterThan(0);
    for (const reason of reasons) {
      expect(reason.id).toMatch(/^\d+$/);
      expect(reason.name).toEqual(expect.any(String));
    }
  });
});

describe("captured claim item audits", () => {
  const captures = claimItemAuditCaptures;

  it("parses every captured trail without actor data", async () => {
    expect(captures.length).toBeGreaterThan(0);
    for (const { parentId, pages } of captures) {
      const audits = await client.claims.getClaimItemAudits(String(parentId));
      expect(audits).toHaveLength(pages[0]?.length ?? 0);
      for (const audit of audits) {
        expect(audit.claimItemId).toBe(String(parentId));
        expect(audit.newStatus).toEqual(expect.any(String));
      }
      expect(JSON.stringify(audits)).not.toContain("executor");
    }
  });
});

describe("captured compensation tickets", () => {
  it("parses every captured page, including empty ones", async () => {
    const windows = compensationTicketWindows;
    expect(windows.length).toBeGreaterThan(0);
    for (const { params, pages } of windows) {
      let count = 0;
      for await (const { page } of client.claims.iterateCompensationTickets({
        startDate: params.startDate,
        endDate: params.endDate,
      })) {
        count += page.content.length;
      }
      expect(count).toBe(pages.reduce((n, p) => n + (p.data?.length ?? 0), 0));
    }
  });
});

describe("captured claims", () => {
  it("parses every captured page, including empty ones with null content", async () => {
    const windows = claimWindows;
    let claims = 0;
    for (const { params } of windows) {
      const { fake, client } = connect(Number(params.endDate) + DAY_MS);
      for await (const { page } of client.claims.iterateClaims({
        startDate: Number(params.startDate),
        endDate: Number(params.endDate),
      })) {
        claims += page.content.length;
      }
      fake.assertDone();
    }
    expect(claims).toBe(windows.reduce((n, w) => n + rows(w.pages), 0));
  });
});

// Observed stage answers (src/testing/captures/claim-write-results.ts) replayed through the real methods.
describe("observed claim write answers", () => {
  it("resolves on 200 and throws a typed error with the status otherwise", async () => {
    expect(claimWriteResults.length).toBeGreaterThan(0);
    for (const { call, status: code, body } of claimWriteResults) {
      const approve = call.startsWith("approve");
      fake.script(
        approve ? APPROVE : ISSUE,
        status(code, body === null ? undefined : { timestamp: 1, ...body }),
      );
      const outcome = approve
        ? client.claims.approveClaimLineItems("c", ["i"])
        : client.claims.createClaimIssue("c", {
            claimIssueReasonId: 451,
            claimItemIds: ["i"],
            description: "d",
          });
      if (code === 200) {
        await expect(outcome).resolves.toBeUndefined();
      } else {
        const error = await outcome.catch((e: unknown) => e);
        expect(error).toBeInstanceOf(TrendyolApiError);
        expect((error as TrendyolApiError).status).toBe(code);
        expect((error as Error).message).not.toContain("Request Failed");
      }
    }
    expect(fake.requests).toHaveLength(claimWriteResults.length);
  });
});

// Stage answers of 2026-12-07 (issues #37, #38, #39), replayed through the real methods. The library does
// not enforce any of these server rules (ADR-0003): the calls in the table and the createClaim loop reach the
// wire, and the typed error carries the status and the parsed body. The strict-`params` test is the one
// case that is refused locally, before any request.

const PACKAGE = "/order/sellers/{sellerId}/shipment-packages/{packageId}";
const MULTI_SPLIT = `POST ${PACKAGE}/multi-split`;
const CLAIM_ISSUE = "POST /order/sellers/{sellerId}/claims/{claimId}/issue";
const CREATE_CLAIM = "POST /order/sellers/{sellerId}/claims/create";
const CONTENT = "POST /product/sellers/{sellerId}/products/content-bulk-update";

const fakes: FakeTrendyol[] = [];

function make() {
  const fake = createFakeTrendyol({ sellerId: 12345 });
  fakes.push(fake);
  const client = new TrendyolClient({ ...fake.clientOptions(), rateLimit: false });
  return { fake, client, requests: fake.requests };
}

/** A fake whose `routes` always answer `reply`. */
function answering(routes: string | readonly string[], reply: Reply) {
  const made = make();
  for (const route of typeof routes === "string" ? [routes] : routes) {
    made.fake.route(route, () => reply);
  }
  return made;
}

const CLAIMS_CREATE = "https://apigw.trendyol.com/integration/order/sellers/12345/claims/create";
const claimInput = {
  orderNumber: "ORD-1",
  claimItems: [{ barcode: "A-1", quantity: 1, reasonId: 401 }],
};

type Case = [
  name: string,
  call: (c: TrendyolClient) => Promise<unknown>,
  status: number,
  body: unknown,
  method: string,
  url: string,
  route: string,
];

const ORDERS = "https://apigw.trendyol.com/integration/order/sellers/12345";
const CLAIMS = `${ORDERS}/claims`;

const refusals: Case[] = [
  [
    "claim issue: reason 1651 is always refused",
    (c) =>
      c.claims.createClaimIssue("c", {
        claimIssueReasonId: 1651,
        claimItemIds: ["i"],
        description: "d",
      }),
    400,
    stageClaimRequestFailed,
    "POST",
    `${CLAIMS}/c/issue`,
    CLAIM_ISSUE,
  ],
  [
    "claim issue: unknown reason is a 404",
    (c) =>
      c.claims.createClaimIssue("c", {
        claimIssueReasonId: 9999,
        claimItemIds: ["i"],
        description: "d",
      }),
    404,
    stageClaimRequestFailed,
    "POST",
    `${CLAIMS}/c/issue`,
    CLAIM_ISSUE,
  ],
  [
    "approve: 1001 entries are not capped locally",
    (c) =>
      c.claims.approveClaimLineItems(
        "c",
        Array.from({ length: 1001 }, () => "i"),
      ),
    500,
    stageClaimRequestFailed,
    "PUT",
    `${CLAIMS}/c/items/approve`,
    APPROVE,
  ],
];

const createClaimRefusals: [status: number, body: unknown][] = [
  [400, stageClaimShipmentCompanyInvalid],
  [404, stageClaimReasonNotFound],
  [400, stageClaimNotClaimable],
  [400, stageClaimQuantityExceeded],
];

describe("stage answers of 2026-12-07 replayed through the methods", () => {
  afterEach(() => {
    for (const fake of fakes.splice(0)) fake.assertDone();
  });

  it.each(refusals)("%s", async (_name, call, status, body, method, url, route) => {
    const { client, requests } = answering(route, stageError(body, { status }));
    const error = await call(client).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TrendyolApiError);
    expect((error as TrendyolApiError).status).toBe(status);
    expect((error as TrendyolApiError).body).toEqual(body);
    expect(requests).toHaveLength(1);
    expect(requests[0]?.method).toBe(method);
    expect(requests[0]?.url.href).toBe(url);
  });

  it("createClaim maps every refusal to a typed error with the status and body", async () => {
    for (const [status, body] of createClaimRefusals) {
      const { client, requests } = answering(CREATE_CLAIM, stageError(body, { status }));
      const error = await client.claims.createClaim(claimInput).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(TrendyolApiError);
      expect((error as TrendyolApiError).status).toBe(status);
      expect((error as TrendyolApiError).body).toEqual(body);
      expect(requests[0]?.method).toBe("POST");
      expect(requests[0]?.url.href).toBe(CLAIMS_CREATE);
    }
  });

  it("sends a duplicate line id across groups and a 1001-entry approve list unchanged", async () => {
    const { client, requests } = answering([MULTI_SPLIT, APPROVE], status(200));
    await client.orders.splitPackageByLines(7, [[1], [1, 2]]);
    await client.claims.approveClaimLineItems(
      "c",
      Array.from({ length: 1001 }, () => "i"),
    );
    expect((requests[0]?.body as { splitGroups: unknown[] } | undefined)?.splitGroups).toHaveLength(
      2,
    );
    expect(
      (requests[1]?.body as { claimLineItemIdList: unknown[] } | undefined)?.claimLineItemIdList,
    ).toHaveLength(1001);
  });

  it("sends reason 1651 without files and a title-only content update, as the docs allow", async () => {
    const { client, requests } = answering(
      [CLAIM_ISSUE, CONTENT],
      jsonResponse({ batchRequestId: "b" }),
    );
    await client.claims.createClaimIssue("c", {
      claimIssueReasonId: 1651,
      claimItemIds: ["i"],
      description: "d",
    });
    await client.products.updateContentBulk([{ contentId: 5001, title: "New title" }]);
    expect(requests).toHaveLength(2);
  });

  it("createClaim resolves on 201 with a numeric tracking number", async () => {
    const { client } = answering(CREATE_CLAIM, jsonResponse(stageCreatedClaim, { status: 201 }));
    await expect(client.claims.createClaim(claimInput)).resolves.toEqual({
      ...stageCreatedClaim,
      cargoTrackingNumber: "7330000000",
    });
  });

  it("approveClaimLineItems keeps params strict although stage accepts any value", async () => {
    const { client, requests } = answering(APPROVE, status(200));
    await expect(
      client.claims.approveClaimLineItems("c", ["i"], { a: 1 } as never),
    ).rejects.toThrow();
    expect(requests).toEqual([]);
  });
});
