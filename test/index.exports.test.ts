// The public surface of the three package entries, name by name with each export's kind (ADR-0012). A value
// is public only if a caller needs it to build a valid request or interpret a response; a type is public only
// if it appears in the signature of a public value. Everything else is internal and may change in a minor
// release. Adding or removing an export means editing this list on purpose.
//
// The checks run against the source entries and against a build into a temporary directory
// (`test/setup/build-package.ts`): runtime keys, the names each built `.d.ts` exports, and a consumer file
// type-checked against those `.d.ts` files.

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, inject, it } from "vitest";
import {
  declarationBodies,
  ENTRIES,
  exportedNames,
  referencesTo,
  type Subpath,
} from "./fixtures/package-build.ts";

const SURFACE: Record<Subpath, { values: readonly string[]; types: readonly string[] }> = {
  ".": {
    values: [
      "ANSWER_MAX_LENGTH",
      "ANSWER_MIN_LENGTH",
      "ARCHIVE_PRODUCTS_MAX_ITEMS",
      "ATTRIBUTE_VALUES_MAX_SIZE",
      "BRANDS_MAX_SIZE",
      "BRAND_IMAGES_MAX",
      "CARGO_PROVIDER_CODES",
      "CLAIMS_MAX_SIZE",
      "CLAIM_ISSUE_DESCRIPTION_MAX_LENGTH",
      "CLAIM_ISSUE_FILE_MAX_BYTES",
      "COMPENSATION_TICKETS_MAX_SIZE",
      "DEFAULT_BASE_URL",
      "DELETE_PRODUCTS_MAX_ITEMS",
      "DIGITAL_CODE_MAX_LENGTH",
      "DIGITAL_CODE_MIN_LENGTH",
      "ENDPOINT_PACING",
      "FINANCE_MAX_WINDOW_DAYS",
      "INVOICE_FILE_MAX_BYTES",
      "INVOICE_NUMBER_PATTERN",
      "MAX_PAGE_SIZE",
      "ORDER_STREAM_MAX_SIZE",
      "ORDER_STREAM_MAX_WINDOW_DAYS",
      "PAGE_TOKEN_THRESHOLD",
      "PRICE_INVENTORY_MAX_QUANTITY",
      "PRODUCT_BARCODE_MAX_LENGTH",
      "PRODUCT_IMAGES_MAX",
      "PRODUCT_TITLE_MAX_LENGTH",
      "PRODUCT_WRITE_MAX_ITEMS",
      "QUESTIONS_MAX_SIZE",
      "STAGE_BASE_URL",
      "TrendyolApiError",
      "TrendyolClient",
      "TrendyolConfigError",
      "TrendyolError",
      "TrendyolForbiddenError",
      "TrendyolMalformedResponseError",
      "TrendyolNetworkError",
      "TrendyolRateLimitError",
      "TrendyolRedirectError",
      "TrendyolRequestError",
      "TrendyolResponseTooLargeError",
      "TrendyolTimeoutError",
      "TrendyolUnauthorizedError",
      "UNLOCK_PRODUCTS_MAX_ITEMS",
      "UNSUPPLIED_REASON_IDS",
      "WEBHOOK_AUTHENTICATION_TYPES",
      "orderDateToUtc",
      "writeOutcome",
    ],
    types: [
      "AlternativeDeliveryInput",
      "ArchiveItem",
      "BarcodeItem",
      "BoxInfoInput",
      "CallOptions",
      "CancelPackageItemInput",
      "CargoProviderCode",
      "CatalogApi",
      "CatalogOptions",
      "CategoryAttributesOptions",
      "CategoryTreeOptions",
      "ClaimsApi",
      "ClaimsQuery",
      "Clock",
      "CompensationTicketsQuery",
      "CreateBrandInput",
      "CreateBrandOptions",
      "CreateClaimInput",
      "CreateClaimIssueInput",
      "CreateClaimItem",
      "CreateCommonLabelInput",
      "CreateProductItem",
      "DeleteInvoiceLinkInput",
      "EndpointPacing",
      "FinanceApi",
      "FinancialQuery",
      "ForgivenField",
      "HttpMethod",
      "InvoicesApi",
      "IterateOptions",
      "LaborCost",
      "LineId",
      "LocationApi",
      "OrderStreamQuery",
      "OrdersApi",
      "OtherFinancialQuery",
      "OtherFinancialTransactionSubType",
      "OtherFinancialTransactionType",
      "PacingGroup",
      "PacingOptions",
      "PacingSpec",
      "PacingTier",
      "PackageLineQuantity",
      "PageCursor",
      "PageRequest",
      "PageResult",
      "PriceAndInventoryItem",
      "ProductAttribute",
      "ProductDeliveryOption",
      "ProductImage",
      "ProductWriteOptions",
      "ProductsApi",
      "QueryValue",
      "QuestionsApi",
      "QuestionsQuery",
      "RateLimit",
      "RequestOptions",
      "SellerAddressesOptions",
      "SellerApi",
      "SendInvoiceLinkInput",
      "SettlementTransactionType",
      "SplitByQuantityInput",
      "SplitByQuantityLines",
      "SplitByQuantityPackages",
      "StreamIterateOptions",
      "StreamResult",
      "TrendyolAttributeValuePage",
      "TrendyolBatchAccepted",
      "TrendyolBatchItem",
      "TrendyolBatchResult",
      "TrendyolBrand",
      "TrendyolBrandPage",
      "TrendyolBuyboxInfo",
      "TrendyolCargoInvoiceItem",
      "TrendyolCargoInvoicePage",
      "TrendyolCargoProvider",
      "TrendyolCategory",
      "TrendyolCategoryAttributes",
      "TrendyolClaim",
      "TrendyolClaimIssueReason",
      "TrendyolClaimItemAudit",
      "TrendyolClaimPage",
      "TrendyolClientOptions",
      "TrendyolCommonLabel",
      "TrendyolCompensationTicket",
      "TrendyolCompensationTicketPage",
      "TrendyolContent",
      "TrendyolContentPage",
      "TrendyolCountry",
      "TrendyolCreatedBrand",
      "TrendyolCreatedClaim",
      "TrendyolErrorCode",
      "TrendyolFinancialPage",
      "TrendyolFinancialTransaction",
      "TrendyolInventoryItem",
      "TrendyolInventoryPage",
      "TrendyolInventoryVariant",
      "TrendyolLocalizedLocation",
      "TrendyolLocation",
      "TrendyolNeighborhood",
      "TrendyolOrderLine",
      "TrendyolOrderPackage",
      "TrendyolOrderStreamPage",
      "TrendyolPaymentOrder",
      "TrendyolPaymentOrderPage",
      "TrendyolProductBase",
      "TrendyolQuestion",
      "TrendyolQuestionPage",
      "TrendyolSellerAddress",
      "TrendyolSellerAddresses",
      "TrendyolSplitResult",
      "TrendyolUnapprovedContent",
      "TrendyolUnapprovedContentPage",
      "TrendyolUnapprovedVariant",
      "TrendyolUpdateAudit",
      "TrendyolUpdateAuditPage",
      "TrendyolUpdateAuditRejectReason",
      "TrendyolUpdateAuditUpdate",
      "TrendyolVariant",
      "TrendyolWebhook",
      "TrendyolWebhookCreated",
      "UnsuppliedReasonId",
      "UpdateAuditsOptions",
      "UpdateContentItem",
      "UpdateDeliveryInfoItem",
      "UpdatePackageStatusInput",
      "UpdateUnapprovedProductItem",
      "UpdateVariantItem",
      "UploadInvoiceFileInput",
      "WaitForBatchOptions",
      "WebhookAuthenticationType",
      "WebhookInput",
      "WebhookSubscribedStatus",
      "WebhookUpdateInput",
      "WebhooksApi",
      "WriteCallOptions",
      "WriteOptions",
    ],
  },
  "./stage": {
    values: ["StageApi", "TEST_ORDER_STATUSES"],
    types: [
      "CreateTestOrderInput",
      "TestOrderCustomer",
      "TestOrderInvoiceAddress",
      "TestOrderLine",
      "TestOrderMicroRegion",
      "TestOrderShippingAddress",
      "TestOrderStatus",
      "TrendyolTestOrderCreated",
      "UpdateTestOrderStatusInput",
    ],
  },
  "./testing": {
    values: [
      "batchResultCaptures",
      "buyboxCaptures",
      "cargoInvoiceCaptures",
      "claimCaptures",
      "claimItemAuditCaptures",
      "commonLabelCaptures",
      "createFakeTrendyol",
      "createRecordingFetch",
      "createVirtualClock",
      "delay",
      "financeByPaymentOrderCaptures",
      "financeCaptures",
      "hang",
      "hangBody",
      "jsonResponse",
      "networkError",
      "orderStreamCaptures",
      "paymentOrderCaptures",
      "rateLimited",
      "stageError",
      "stageTestOrderCaptures",
      "status",
    ],
    types: [
      "BodyReply",
      "CapturedPages",
      "CapturedPagesFor",
      "DelayReply",
      "FakeClientOptions",
      "FakeHandler",
      "FakeRequest",
      "FakeRequestOutcome",
      "FakeStep",
      "FakeTrendyol",
      "FakeTrendyolOptions",
      "HangBodyReply",
      "HangReply",
      "NetworkErrorReply",
      "RecordedRequest",
      "Reply",
      "ReplyInit",
      "StageCapture",
      "StageTestOrderCaptures",
      "VirtualClock",
      "VirtualClockOptions",
    ],
  },
};

/** Types kept public only as deprecated aliases of `CallOptions`, until 0.7.0. No signature uses them. */
const DEPRECATED_ALIASES = ["ProductWriteOptions", "WriteCallOptions", "WriteOptions"];

/** The service groups, written out: a new or renamed group must change the public `PacingGroup` union here. */
const PACING_GROUPS = [
  "product-read",
  "product-write",
  "inventory-price-write",
  "order-package-status",
  "order-split",
  "order-alt-delivery-final",
  "common-label",
  "claims-approve",
  "claims-issue",
  "qna-read",
  "qna-answer",
  "webhooks",
];

const REPO = fileURLToPath(new URL("../", import.meta.url));
const SUBPATHS = Object.keys(ENTRIES) as Subpath[];
const sorted = (names: Iterable<string>) => [...names].sort();

describe("the export list", () => {
  it("never lists a name as both a value and a type", () => {
    for (const subpath of SUBPATHS) {
      const { values, types } = SURFACE[subpath];
      expect(
        values.filter((name) => types.includes(name)),
        subpath,
      ).toEqual([]);
    }
  });
});

describe.each(SUBPATHS)("the %s entry", (subpath) => {
  const entry = ENTRIES[subpath];
  const { values, types } = SURFACE[subpath];
  const build = inject("packageBuild");

  it("exports exactly the listed values from source", async () => {
    const module = await import(`../src/${entry}.ts`);
    expect(sorted(Object.keys(module))).toEqual(sorted(values));
  });

  it("exports exactly the listed values from the build", async () => {
    const module = await import(join(build.dist, `${entry}.js`));
    expect(sorted(Object.keys(module))).toEqual(sorted(values));
  });

  it("declares exactly the listed values and types in its .d.ts", () => {
    const dts = readFileSync(join(build.dist, `${entry}.d.ts`), "utf8");
    expect(exportedNames(dts)).toEqual(sorted([...values, ...types]));
  });

  it("exports only types that a public signature uses", () => {
    const bodies = declarationBodies(build.dist);
    const unused = types.filter(
      (name) => !DEPRECATED_ALIASES.includes(name) && referencesTo(name, bodies) === 0,
    );
    expect(unused).toEqual([]);
  });
});

describe("a consumer of the built package", () => {
  it("type-checks against the built .d.ts files", () => {
    const build = inject("packageBuild");
    const dir = mkdtempSync(join(build.root, "consumer-"));
    const imports = SUBPATHS.map((subpath) => {
      const { values, types } = SURFACE[subpath];
      const names = [...values, ...types.map((name) => `type ${name}`)].join(",\n  ");
      const from =
        subpath === "." ? "@artisanxl/trendyol-api" : `@artisanxl/trendyol-api${subpath.slice(1)}`;
      return `import {\n  ${names},\n} from "${from}";`;
    });
    const apis = SURFACE["."].types.filter((name) => name.endsWith("Api"));
    const consumer = [
      ...imports,
      `import { ${apis.map((name) => `${name} as ${name}Value`).join(", ")} } from "@artisanxl/trendyol-api";`,
      "",
      "type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;",
      "",
      `export const pacingGroups: Equal<PacingGroup, ${PACING_GROUPS.map((group) => `"${group}"`).join(" | ")}> = true;`,
      "export const aliases: [",
      "  Equal<WriteOptions, CallOptions>,",
      "  Equal<WriteCallOptions, CallOptions>,",
      "  Equal<ProductWriteOptions, CallOptions>,",
      "] = [true, true, true];",
      "",
      'export const reasons: Equal<ForgivenField["reason"], "wrong-type" | "dropped-object" | "dropped-entry"> = true;',
      'export const forgivenKeys: Equal<keyof ForgivenField, "operation" | "path" | "reason" | "count"> = true;',
      'export const outcomes: Equal<ReturnType<typeof writeOutcome>, "accepted" | "unknown" | "rejected"> = true;',
      'export const onForgivenField: TrendyolClientOptions["onForgivenField"] = (field: ForgivenField): void => {',
      "  field.count satisfies number;",
      "};",
      "",
      "declare const client: TrendyolClient;",
      "export const lookbackDays: number = client.maxLookbackDays;",
      "export const baseUrl: string = client.baseUrl;",
      "// @ts-expect-error `now()` is internal (ADR-0012).",
      "client.now();",
      "// @ts-expect-error `wait()` is internal (ADR-0012).",
      "client.wait(1);",
      // A value export would make each of these compile: the constructors are `@internal`, so stripped.
      ...apis.flatMap((name) => [
        `// @ts-expect-error \`${name}\` is a type-only export; use \`client.<group>\`.`,
        `new ${name}Value();`,
      ]),
      "",
    ].join("\n");
    writeFileSync(join(dir, "consumer.ts"), consumer);
    writeFileSync(
      join(dir, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          target: "ES2024",
          lib: ["ES2024"],
          module: "NodeNext",
          moduleResolution: "NodeNext",
          strict: true,
          noEmit: true,
          exactOptionalPropertyTypes: true,
          noUncheckedIndexedAccess: true,
          types: ["node"],
        },
        files: ["consumer.ts"],
      }),
    );
    writeFileSync(join(dir, "package.json"), JSON.stringify({ type: "module" }));

    const tsc = join(REPO, "node_modules", ".bin", "tsc");
    let output = "";
    try {
      execFileSync(tsc, ["-p", dir], { encoding: "utf8", stdio: "pipe" });
    } catch (error) {
      const { stdout, stderr } = error as { stdout?: string; stderr?: string };
      output = `${stdout ?? ""}${stderr ?? ""}` || String(error);
    }
    expect(output).toBe("");
  }, 60_000);
});
