// Webhook: the registered webhooks, the answer of `createWebhook`, and the input rules and body of the
// webhook writes.
import * as z from "zod/mini";
import {
  fail,
  list,
  nonEmptyString,
  object,
  oneOf,
  optional,
  parseInput,
  refine,
} from "./input.ts";
import {
  anyId,
  forgivingInt,
  forgivingString,
  forgivingStringList,
  identity,
  listOf,
} from "./schemas.ts";

// The callback URL can embed secrets and the credentials are secrets: neither is listed here.
// Leniency follows the one rule in schemas.ts: only the webhook `id` is checked.
export const TrendyolWebhook = z.object({
  id: identity(anyId),
  createdDate: forgivingInt,
  lastModifiedDate: forgivingInt,
  authenticationType: forgivingString,
  status: forgivingString,
  subscribedStatuses: forgivingStringList,
});
export type TrendyolWebhook = z.infer<typeof TrendyolWebhook>;

export const TrendyolWebhookList = listOf(TrendyolWebhook);

/** Answer of `createWebhook`: only the new webhook's id. */
export const TrendyolWebhookCreated = z.object({ id: identity(anyId) });
export type TrendyolWebhookCreated = z.infer<typeof TrendyolWebhookCreated>;

// --- inputs ------------------------------------------------------------------

export const WEBHOOK_AUTHENTICATION_TYPES = ["BASIC_AUTHENTICATION", "API_KEY"] as const;
export type WebhookAuthenticationType = (typeof WEBHOOK_AUTHENTICATION_TYPES)[number];

/** Statuses Trendyol documents. Other strings type-check but stage rejects unknown statuses with a 400. */
export type WebhookSubscribedStatus =
  | "CREATED"
  | "PICKING"
  | "INVOICED"
  | "SHIPPED"
  | "CANCELLED"
  | "DELIVERED"
  | "UNDELIVERED"
  | "RETURNED"
  | "UNSUPPLIED"
  | "AWAITING"
  | "UNPACKED"
  | "AT_COLLECTION_POINT"
  | "VERIFIED"
  | (string & {});

export interface WebhookInput {
  /**
   * Callback URL, must be `https` (syntactic check only). May embed secrets, so it is never put in errors.
   * Credentials belong in the credential fields: a `user:pass@` part in the URL passes the check.
   */
  url: string;
  authenticationType: WebhookAuthenticationType;
  /** Basic authentication user. Required with `BASIC_AUTHENTICATION` on create. */
  username?: string;
  /** Basic authentication password. Required with `BASIC_AUTHENTICATION` on create. */
  password?: string;
  /** Sent by Trendyol as the `x-api-key` header. Required with `API_KEY` on create. */
  apiKey?: string;
  /** Empty means every status, including ones Trendyol adds later. Required on update (see `update`). */
  subscribedStatuses?: readonly WebhookSubscribedStatus[];
}

export type WebhookUpdateInput = WebhookInput & {
  subscribedStatuses: readonly WebhookSubscribedStatus[];
};

// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are rejected on purpose
const UNSAFE_URL_CHARS = /[\s\u0000-\u001f\u007f]/;
const HTTPS_URL = /^https:\/\/[^/]/;

// Messages name fields only; no value from the input may end up in an error (ADR-0005).
const nonEmpty = nonEmptyString();
const webhookRule = object({
  // A syntactic convenience check, not a security boundary. A userinfo part (`https://user:pass@host`) passes:
  // credentials belong in the credential fields, not in the URL. The url is sent exactly as given.
  url: refine(nonEmpty, (url) =>
    UNSAFE_URL_CHARS.test(url) || !HTTPS_URL.test(url) || !URL.canParse(url)
      ? "must be a valid https URL"
      : undefined,
  ),
  authenticationType: oneOf(WEBHOOK_AUTHENTICATION_TYPES),
  username: optional(nonEmpty),
  password: optional(nonEmpty),
  apiKey: optional(nonEmpty),
  subscribedStatuses: optional(list(nonEmpty)),
});

export function webhookBody(input: WebhookInput | WebhookUpdateInput, mode: "create" | "update") {
  const { url, authenticationType, username, password, apiKey, subscribedStatuses } = parseInput(
    webhookRule,
    input,
    "input",
  );
  if (mode === "create") {
    if (authenticationType === "BASIC_AUTHENTICATION") {
      if (username === undefined || password === undefined) {
        fail("input", "needs `username` and `password` with BASIC_AUTHENTICATION");
      }
    } else if (apiKey === undefined) {
      fail("input", "needs `apiKey` with API_KEY");
    }
  }
  if (subscribedStatuses === undefined && mode === "update") {
    fail(
      "input.subscribedStatuses",
      "is required on update: omitting it would subscribe to every status; pass [] for that",
    );
  }
  return { url, authenticationType, username, password, apiKey, subscribedStatuses };
}
