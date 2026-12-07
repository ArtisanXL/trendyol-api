import type { TrendyolClient } from "./client.ts";
import { TrendyolMalformedResponseError } from "./errors.ts";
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
import { buildPath } from "./path.ts";
import { type TrendyolWebhook, TrendyolWebhookList } from "./seller-schemas.ts";
import { TrendyolWebhookCreated } from "./webhook-schemas.ts";
import { signalOption, type WriteOptions, writeRequestOptions } from "./write-input.ts";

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

const WEBHOOKS = "webhook/sellers/{sellerId}/webhooks";
const PACING = { group: "webhooks" } as const;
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

function webhookBody(input: WebhookInput | WebhookUpdateInput, mode: "create" | "update") {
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

/** Webhook management: list, create, update, delete, activate and deactivate. */
export class WebhooksApi {
  readonly #client: TrendyolClient;

  constructor(client: TrendyolClient) {
    this.#client = client;
  }

  /**
   * The registered webhooks: id, dates, status, authentication type and subscribed statuses. The callback URL
   * and every credential are dropped.
   * @experimental Run against stage on 2026-12-03; still experimental per ADR-0008.
   */
  async list(options: Pick<WriteOptions, "signal"> = {}): Promise<TrendyolWebhook[]> {
    const payload = await this.#client.get(
      buildPath(WEBHOOKS, { sellerId: this.#client.sellerId }),
      { pacing: PACING, ...signalOption(options.signal) },
    );
    const parsed = TrendyolWebhookList.safeParse(payload);
    if (!parsed.success) throw new TrendyolMalformedResponseError();
    return parsed.data;
  }

  /**
   * Registers a webhook and resolves with its id. `BASIC_AUTHENTICATION` needs `username` and `password`,
   * `API_KEY` needs `apiKey`. Not retried on 5xx or network errors: check `outcomeUnknown` and `list()`
   * before creating again, or you may register it twice. `retry: false` disables the 429 retry.
   * @experimental Run against stage on 2026-12-03; still experimental per ADR-0008.
   */
  async create(input: WebhookInput, options: WriteOptions = {}): Promise<TrendyolWebhookCreated> {
    const body = webhookBody(input, "create");
    const payload = await this.#client.post(
      buildPath(WEBHOOKS, { sellerId: this.#client.sellerId }),
      { body, pacing: PACING, ...writeRequestOptions(options) },
    );
    const parsed = TrendyolWebhookCreated.safeParse(payload);
    if (!parsed.success) throw new TrendyolMalformedResponseError();
    return parsed.data;
  }

  /**
   * Replaces a webhook's URL, authentication type and subscribed statuses: send all of them, as Trendyol
   * rejects a partial body. `subscribedStatuses` is required here because Trendyol resets an omitted one to
   * ALL statuses, which would silently widen the subscription; pass `[]` to mean all on purpose. Credentials
   * may be left out: stage kept the stored `username`, but whether a stored password or apiKey is kept is
   * unverified (they cannot be read back), so resend them when in doubt.
   * @experimental Run against stage on 2026-12-03; still experimental per ADR-0008.
   */
  async update(id: string, input: WebhookUpdateInput, options: WriteOptions = {}): Promise<void> {
    const body = webhookBody(input, "update");
    await this.#client.put(buildPath(`${WEBHOOKS}/{id}`, { sellerId: this.#client.sellerId, id }), {
      body,
      pacing: PACING,
      ...writeRequestOptions(options),
    });
  }

  /**
   * Deletes a webhook. A webhook that does not exist is a `TrendyolApiError` with status 404.
   * @experimental Run against stage on 2026-12-03; still experimental per ADR-0008.
   */
  async delete(id: string, options: WriteOptions = {}): Promise<void> {
    await this.#client.delete(
      buildPath(`${WEBHOOKS}/{id}`, { sellerId: this.#client.sellerId, id }),
      { pacing: PACING, ...writeRequestOptions(options) },
    );
  }

  /**
   * Turns a webhook on (status `ACTIVE`). Activating an active one is a no-op.
   * @experimental Run against stage on 2026-12-03; still experimental per ADR-0008.
   */
  async activate(id: string, options: WriteOptions = {}): Promise<void> {
    await this.#client.put(
      buildPath(`${WEBHOOKS}/{id}/activate`, { sellerId: this.#client.sellerId, id }),
      { pacing: PACING, ...writeRequestOptions(options) },
    );
  }

  /**
   * Turns a webhook off (status `PASSIVE`) without deleting it. Deactivating a passive one is a no-op.
   * @experimental Run against stage on 2026-12-03; still experimental per ADR-0008.
   */
  async deactivate(id: string, options: WriteOptions = {}): Promise<void> {
    await this.#client.put(
      buildPath(`${WEBHOOKS}/{id}/deactivate`, { sellerId: this.#client.sellerId, id }),
      { pacing: PACING, ...writeRequestOptions(options) },
    );
  }
}
