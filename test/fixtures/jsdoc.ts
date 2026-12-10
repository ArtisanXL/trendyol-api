// A reader for the JSDoc `@experimental` tags of the `*Api` classes, and where each library api lives.
// Nothing here knows the endpoint registry, which only `.test.ts` files may import (ADR-0010).

/** The JSDoc of one `*Api` class: whether the class block and each public method's block carry `@experimental`. */
export interface ClassDoc {
  experimental: boolean;
  methods: Map<string, boolean>;
}

const EXPERIMENTAL_TAG = /^\s*\*\s*@experimental\b/m;

/**
 * Reads the JSDoc of `export class <name>` from a source text with a regex (the `typescript` package is the
 * native port, with no JS compiler API). A method is a line indented by two spaces that starts with an
 * optional `async` and `*`, then a name and `(` or `<`; its block is the JSDoc right above it, if any.
 * `#private` members and the constructor are skipped.
 */
export function classDocOf(source: string, name: string): ClassDoc {
  const start = new RegExp(
    `(?:/\\*\\*((?:(?!\\*/)[\\s\\S])*)\\*/\\s*)?^export class ${name}\\b`,
    "m",
  ).exec(source);
  if (start === undefined || start === null) throw new Error(`no class ${name}`);
  const bodyStart = start.index + start[0].length;
  const end = source.indexOf("\n}\n", bodyStart);
  const body = source.slice(bodyStart, end === -1 ? undefined : end);
  const methods = new Map<string, boolean>();
  const method =
    /(?:\/\*\*((?:(?!\*\/)[\s\S])*)\*\/\s*)?^ {2}(?:async\s+)?(?:\*\s*)?([A-Za-z_$][\w$]*)\s*[(<]/gm;
  for (const [, doc, member] of body.matchAll(method)) {
    if (member === undefined || member === "constructor") continue;
    methods.set(member, doc !== undefined && EXPERIMENTAL_TAG.test(doc));
  }
  return { experimental: start[1] !== undefined && EXPERIMENTAL_TAG.test(start[1]), methods };
}

/**
 * Where each library api lives: its methods are those of this class in this `src/` file. Keyed by the
 * registry's `LibraryApi`; the tests that read it type it as `Record<LibraryApi, ...>`, so a missing api
 * does not compile.
 */
export const API_CLASSES = {
  products: ["products.ts", "ProductsApi"],
  orders: ["orders.ts", "OrdersApi"],
  invoices: ["invoices.ts", "InvoicesApi"],
  claims: ["claims.ts", "ClaimsApi"],
  questions: ["questions.ts", "QuestionsApi"],
  finance: ["finance.ts", "FinanceApi"],
  seller: ["seller.ts", "SellerApi"],
  location: ["location.ts", "LocationApi"],
  catalog: ["catalog.ts", "CatalogApi"],
  webhooks: ["webhooks.ts", "WebhooksApi"],
  StageApi: ["stage.ts", "StageApi"],
} as const satisfies Readonly<Record<string, readonly [file: string, className: string]>>;

/** How a library method is written in the docs and keyed in the tests: `<api>.<method>`, e.g. `orders.getCommonLabel`. */
export const nameOf = ({ api, method }: { readonly api: string; readonly method: string }) =>
  `${api}.${method}`;
