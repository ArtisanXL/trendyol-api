import { afterEach, describe, expect, expectTypeOf, it } from "vitest";
import {
  TrendyolApiError,
  TrendyolClient,
  type TrendyolCreatedClaim,
  TrendyolMalformedResponseError,
  TrendyolRequestError,
} from "../src/index.ts";
import {
  createFakeTrendyol,
  type FakeRequest,
  type FakeTrendyol,
  jsonResponse,
  type Reply,
  status,
} from "../src/testing.ts";
import { createdClaim, createdClaimNumericTracking } from "./fixtures/claims.writes.ts";

const CREATE_CLAIM = "POST /order/sellers/{sellerId}/claims/create";
const APPROVE = "PUT /order/sellers/{sellerId}/claims/{claimId}/items/approve";
const ISSUE = "POST /order/sellers/{sellerId}/claims/{claimId}/issue";

const fakes: FakeTrendyol[] = [];
afterEach(() => {
  for (const fake of fakes.splice(0)) fake.assertDone();
});

function make(options: Partial<ConstructorParameters<typeof TrendyolClient>[0]> = {}) {
  const fake = createFakeTrendyol({ sellerId: 12345 });
  fakes.push(fake);
  const client = new TrendyolClient({ ...fake.clientOptions(), ...options });
  return { fake, client, requests: fake.requests };
}

/** A fake whose `route` always answers `answer`. */
function answering(
  route: string,
  answer: Reply | ((request: FakeRequest) => Reply),
  options?: Parameters<typeof make>[0],
) {
  const made = make(options);
  made.fake.route(route, typeof answer === "function" ? answer : () => answer);
  return made;
}

/** Virtual send times, relative to the first request. */
const sendTimes = (fake: FakeTrendyol) =>
  fake.requests.map((request) => request.at - (fake.requests[0]?.at ?? 0));

/** A 4xx whose body echoes the request, as a server might, so a leak into the error would be visible. */
function echoing(code = 400) {
  return (request: FakeRequest) => {
    const { body } = request;
    const echoed =
      body instanceof FormData
        ? [...body.entries()].map(([key, value]) => `${key}=${String(value)}`).join("&")
        : JSON.stringify(body);
    return status(code, { echoed });
  };
}

function expectNoLeak(error: unknown, ...secrets: string[]) {
  const e = error as TrendyolApiError;
  expect(e).toBeInstanceOf(TrendyolApiError);
  expect(JSON.stringify(e.body)).toContain(secrets[0]); // the fake does echo, so the checks below can fail
  for (const secret of secrets) {
    expect(e.message).not.toContain(secret);
    expect(e.url).not.toContain(secret);
    expect(String(e)).not.toContain(secret);
    expect(e.stack ?? "").not.toContain(secret);
  }
}

function fileOf(request: FakeRequest | undefined): File | undefined {
  const part = request?.body instanceof FormData ? request.body.get("files") : null;
  return part instanceof File ? part : undefined;
}

const claimInput = {
  orderNumber: "ORD-1",
  claimItems: [{ barcode: "A-1", quantity: 1, reasonId: 401 }],
};

describe("claims.createClaim", () => {
  it("posts the documented body and returns the ids as strings", async () => {
    const { client, requests } = answering(CREATE_CLAIM, jsonResponse(createdClaimNumericTracking));
    const input = {
      ...claimInput,
      claimItems: [{ barcode: "A-1", quantity: 2, reasonId: 401, customerNote: "note" }],
      customerId: 5,
      excludeListing: true,
      forcePackageCreation: false,
      shipmentCompanyId: 4,
    };
    await expect(client.claims.createClaim(input)).resolves.toEqual({
      ...createdClaim,
      cargoTrackingNumber: "7330000000",
    });
    expect(requests[0]?.method).toBe("POST");
    expect(requests[0]?.url.href).toBe(
      "https://apigw.trendyol.com/integration/order/sellers/12345/claims/create",
    );
    expect(JSON.stringify(requests[0]?.body)).toBe(JSON.stringify(input));
  });

  it("omits optional fields that are not set", async () => {
    const { client, requests } = answering(CREATE_CLAIM, jsonResponse(createdClaim));
    await client.claims.createClaim({ ...claimInput, claimItems: [...claimInput.claimItems] });
    expect(JSON.stringify(requests[0]?.body)).toBe(JSON.stringify(claimInput));
  });

  it("rejects invalid input before sending anything", async () => {
    const { client, requests } = answering(CREATE_CLAIM, jsonResponse(createdClaim));
    const bad: unknown[] = [
      null,
      { ...claimInput, orderNumber: 5 },
      { ...claimInput, claimItems: [] },
      { ...claimInput, claimItems: [{ barcode: 5, quantity: 1, reasonId: 401 }] },
      { ...claimInput, claimItems: [{ barcode: "A", quantity: 0, reasonId: 401 }] },
      { ...claimInput, claimItems: [{ barcode: "A", quantity: 1.5, reasonId: 401 }] },
      { ...claimInput, claimItems: [{ barcode: "A", quantity: 1, reasonId: "401" }] },
      {
        ...claimInput,
        claimItems: [{ barcode: "A", quantity: 1, reasonId: 401, customerNote: 1 }],
      },
      { ...claimInput, customerId: "5" },
      { ...claimInput, excludeListing: "yes" },
      { ...claimInput, shipmentCompanyId: 1.5 },
    ];
    for (const input of bad) {
      await expect(client.claims.createClaim(input as never)).rejects.toBeInstanceOf(
        TrendyolRequestError,
      );
    }
    expect(requests).toHaveLength(0);
  });

  it("parses leniently and throws on an unusable body", async () => {
    const lenient = answering(
      CREATE_CLAIM,
      jsonResponse({ claimId: 7, claimItemIds: null, extra: true }),
    );
    await expect(lenient.client.claims.createClaim(claimInput)).resolves.toEqual({
      claimId: "7",
      cargoTrackingNumber: undefined,
      claimItemIds: [],
    });
  });

  it.each([
    ["an object claimId", { claimId: {}, claimItemIds: ["1"] }],
    ["no claimId", { cargoTrackingNumber: "7", claimItemIds: ["1"] }],
  ])(
    "rejects %s as an accepted write: claimId is an identity field (#101)",
    async (_label, body) => {
      const { client } = answering(CREATE_CLAIM, jsonResponse(body));
      const error = await client.claims.createClaim(claimInput).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(TrendyolMalformedResponseError);
      expect(error).toHaveProperty("writeAccepted", true);
    },
  );

  it("types claimId as a plain string, and keeps the other fields forgiving", async () => {
    expectTypeOf<TrendyolCreatedClaim["claimId"]>().toEqualTypeOf<string>();
    const { client } = answering(
      CREATE_CLAIM,
      jsonResponse({ claimId: 7, cargoTrackingNumber: {}, claimItemIds: null }),
    );
    await expect(client.claims.createClaim(claimInput)).resolves.toEqual({
      claimId: "7",
      cargoTrackingNumber: undefined,
      claimItemIds: [],
    });
  });

  it("keeps the request out of a 5xx error", async () => {
    const { client } = answering(CREATE_CLAIM, echoing(500));
    const error = await client.claims
      .createClaim({
        orderNumber: "ORD-PRIVATE",
        claimItems: [{ barcode: "A-1", quantity: 1, reasonId: 401, customerNote: "Private note" }],
      })
      .catch((e: unknown) => e);
    expectNoLeak(error, "Private note", "ORD-PRIVATE");
  });

  it("accepts blank order numbers and barcodes (only a maximum is documented elsewhere)", async () => {
    const { client, requests } = answering(CREATE_CLAIM, jsonResponse(createdClaim));
    await client.claims.createClaim({
      orderNumber: "",
      claimItems: [{ barcode: "", quantity: 1, reasonId: 401 }],
    });
    expect(requests).toHaveLength(1);
  });
});

describe("claims.approveClaimLineItems", () => {
  it("puts the id list to the approve path, paced by claims-approve", async () => {
    const { fake, client, requests } = answering(APPROVE, status(200), {
      pacing: { groups: { "claims-approve": { limit: 1 } } },
    });
    await expect(client.claims.approveClaimLineItems("c-1", ["i-1", 2])).resolves.toBeUndefined();
    await client.claims.approveClaimLineItems("c-1", ["i-3"], { k: "v" });
    expect(requests[0]?.method).toBe("PUT");
    expect(requests[0]?.url.href).toBe(
      "https://apigw.trendyol.com/integration/order/sellers/12345/claims/c-1/items/approve",
    );
    expect(JSON.stringify(requests[0]?.body)).toBe(
      '{"claimLineItemIdList":["i-1","2"],"params":{}}',
    );
    expect(JSON.stringify(requests[1]?.body)).toBe(
      '{"claimLineItemIdList":["i-3"],"params":{"k":"v"}}',
    );
    expect(sendTimes(fake)).toEqual([0, 60_000]);
  });

  it("is limited to 5 per minute by default", async () => {
    const { fake, client } = answering(APPROVE, status(200));
    for (let i = 0; i < 6; i++) await client.claims.approveClaimLineItems("c", ["i"]);
    expect(sendTimes(fake)).toEqual([0, 0, 0, 0, 0, 60_000]);
  });

  it("rejects invalid input and path escapes before sending", async () => {
    const { client, requests } = make();
    const calls = [
      () => client.claims.approveClaimLineItems("", ["i"]),
      () => client.claims.approveClaimLineItems("..", ["i"]),
      () => client.claims.approveClaimLineItems("c", []),
      () => client.claims.approveClaimLineItems("c", [""]),
      () => client.claims.approveClaimLineItems("c", "i" as never),
      () => client.claims.approveClaimLineItems("c", ["i"], { k: 1 } as never),
      () => client.claims.approveClaimLineItems("c", ["i"], ["x"] as never),
      () => client.claims.approveClaimLineItems("c", [1.5]),
      () => client.claims.approveClaimLineItems("c", [2 ** 53]),
    ];
    for (const call of calls) await expect(call()).rejects.toBeInstanceOf(TrendyolRequestError);
    expect(requests).toHaveLength(0);
  });

  it("encodes the claim id as one path segment", async () => {
    const { client, requests } = make();
    await client.claims.approveClaimLineItems("a/b?c", ["i"]);
    expect(requests[0]?.url.href).toContain("/claims/a%2Fb%3Fc/items/approve");
  });

  it("keeps the request out of the error", async () => {
    const { client } = answering(APPROVE, echoing());
    const error = await client.claims.approveClaimLineItems("c", ["secret-item"]).catch((e) => e);
    expect(error.status).toBe(400);
    expectNoLeak(error, "secret-item");
  });
});

describe("claims.createClaimIssue", () => {
  const base = { claimIssueReasonId: 1651, claimItemIds: ["i-1", "i-2"], description: "Sample" };

  it("posts multipart form fields, never query parameters", async () => {
    const { client, requests } = answering(ISSUE, status(200));
    const file = new File([new Uint8Array([1, 2, 3])], "proof.pdf", { type: "application/pdf" });
    await expect(client.claims.createClaimIssue("c-1", { ...base, files: [file] })).resolves.toBe(
      undefined,
    );
    const request = requests[0];
    expect(request?.method).toBe("POST");
    expect(request?.url.href).toBe(
      "https://apigw.trendyol.com/integration/order/sellers/12345/claims/c-1/issue",
    );
    expect(request?.headers["content-type"]).toBeUndefined();
    const form = request?.body as FormData;
    expect(form.get("claimIssueReasonId")).toBe("1651");
    expect(form.get("claimItemIdList")).toBe("i-1,i-2");
    expect(form.get("description")).toBe("Sample");
    expect((form.get("files") as File).name).toBe("proof.pdf");
  });

  it("works without files and accepts exactly 500 characters and a 5 MB file", async () => {
    const { client, requests } = answering(ISSUE, status(200));
    await client.claims.createClaimIssue("c", { ...base, description: "x".repeat(500) });
    const big = new File([new Uint8Array(5 * 1024 * 1024)], "big.bin");
    await client.claims.createClaimIssue("c", { ...base, files: [big] });
    expect((requests[0]?.body as FormData | undefined)?.has("files")).toBe(false);
    expect(requests).toHaveLength(2);
  });

  it("rejects invalid input before sending anything", async () => {
    const { client, requests } = make();
    const tooBig = new File([new Uint8Array(5 * 1024 * 1024 + 1)], "big.bin");
    const bad: unknown[] = [
      { ...base, description: 5 },
      { ...base, description: "x".repeat(501) },
      { ...base, claimItemIds: [] },
      { ...base, claimItemIds: ["a,b"] },
      { ...base, claimIssueReasonId: "1651" },
      { ...base, files: [tooBig] },
      { ...base, files: ["not a file"] },
    ];
    for (const input of bad) {
      await expect(client.claims.createClaimIssue("c", input as never)).rejects.toBeInstanceOf(
        TrendyolRequestError,
      );
    }
    await expect(client.claims.createClaimIssue("..", base)).rejects.toBeInstanceOf(
      TrendyolRequestError,
    );
    expect(requests).toHaveLength(0);
  });

  it("accepts an empty description", async () => {
    const { client, requests } = answering(ISSUE, status(200));
    await client.claims.createClaimIssue("c", { ...base, description: "" });
    expect((requests[0]?.body as FormData | undefined)?.get("description")).toBe("");
  });

  it("sends a plain Blob as a part named file", async () => {
    const { client, requests } = answering(ISSUE, status(200));
    await client.claims.createClaimIssue("c", { ...base, files: [new Blob(["x"])] });
    expect(fileOf(requests[0])?.name).toBe("file");
  });

  it("is paced by claims-issue", async () => {
    const { fake, client } = answering(ISSUE, status(200));
    for (let i = 0; i < 6; i++) await client.claims.createClaimIssue("c", base);
    expect(sendTimes(fake)).toEqual([0, 0, 0, 0, 0, 60_000]);
  });

  it("keeps the description out of the error even when the server echoes it", async () => {
    const { client } = answering(ISSUE, echoing(409));
    const error = await client.claims
      .createClaimIssue("c", { ...base, description: "Private text" })
      .catch((e) => e);
    expectNoLeak(error, "Private text");
  });
});
