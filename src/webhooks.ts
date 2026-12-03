import type { TrendyolClient } from "./client.ts";
import { TrendyolMalformedResponseError, TrendyolRequestError } from "./errors.ts";
import { buildPath } from "./path.ts";
import { type TrendyolWebhook, TrendyolWebhookList } from "./seller-schemas.ts";
import { TrendyolWebhookCreated } from "./webhook-schemas.ts";

export const WEBHOOK_AUTHENTICATION_TYPES = ["BASIC_AUTHENTICATION", "API_KEY"] as const;
export type WebhookAuthenticationType = (typeof WEBHOOK_AUTHENTICATION_TYPES)[number];

/** Statuses Trendyol documents. The set is open, so any other non-empty string is passed through. */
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
  /** Callback URL. Must be `https`. May embed secrets, so it is never echoed back or put in errors. */
  url: string;
  authenticationType: WebhookAuthenticationType;
  /** Basic authentication user. Required with `BASIC_AUTHENTICATION` on create. */
  username?: string;
  /** Basic authentication password. Required with `BASIC_AUTHENTICATION` on create. */
  password?: string;
  /** Sent by Trendyol as the `x-api-key` header. Required with `API_KEY` on create. */
  apiKey?: string;
  /** Empty or omitted means every status, including ones Trendyol adds later. */
  subscribedStatuses?: readonly WebhookSubscribedStatus[];
}

type CallOptions = { signal?: AbortSignal };

const WEBHOOKS = "webhook/sellers/{sellerId}/webhooks";

function signalOption(signal: AbortSignal | undefined): { signal?: AbortSignal } {
  return signal ? { signal } : {};
}

function assertOptionalString(value: unknown, name: string): void {
  if (value !== undefined && (typeof value !== "string" || value === "")) {
    throw new TrendyolRequestError(`\`${name}\` must be a non-empty string`);
  }
}

// Messages name fields only; no value from the input may end up in an error (ADR-0005).
function webhookBody(input: WebhookInput, requireCredentials: boolean) {
  if (typeof input !== "object" || input === null) {
    throw new TrendyolRequestError("The webhook must be an object");
  }
  const { url, authenticationType, username, password, apiKey, subscribedStatuses } = input;
  if (typeof url !== "string" || url === "") {
    throw new TrendyolRequestError("`url` must be a non-empty string");
  }
  let protocol: string;
  try {
    protocol = new URL(url).protocol;
  } catch {
    throw new TrendyolRequestError("`url` must be a valid https URL");
  }
  if (protocol !== "https:") throw new TrendyolRequestError("`url` must use https");
  if (!WEBHOOK_AUTHENTICATION_TYPES.includes(authenticationType)) {
    throw new TrendyolRequestError(
      `\`authenticationType\` must be one of ${WEBHOOK_AUTHENTICATION_TYPES.join(", ")}`,
    );
  }
  assertOptionalString(username, "username");
  assertOptionalString(password, "password");
  assertOptionalString(apiKey, "apiKey");
  if (requireCredentials) {
    if (authenticationType === "BASIC_AUTHENTICATION") {
      if (username === undefined || password === undefined) {
        throw new TrendyolRequestError(
          "`username` and `password` are required with BASIC_AUTHENTICATION",
        );
      }
    } else if (apiKey === undefined) {
      throw new TrendyolRequestError("`apiKey` is required with API_KEY");
    }
  }
  if (subscribedStatuses !== undefined) {
    if (
      !Array.isArray(subscribedStatuses) ||
      subscribedStatuses.some((status) => typeof status !== "string" || status === "")
    ) {
      throw new TrendyolRequestError("`subscribedStatuses` must be an array of non-empty strings");
    }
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
  async list(options: CallOptions = {}): Promise<TrendyolWebhook[]> {
    const payload = await this.#client.get(
      buildPath(WEBHOOKS, { sellerId: this.#client.sellerId }),
      signalOption(options.signal),
    );
    const parsed = TrendyolWebhookList.safeParse(payload);
    if (!parsed.success) throw new TrendyolMalformedResponseError();
    return parsed.data;
  }

  /**
   * Registers a webhook and resolves with its id. `BASIC_AUTHENTICATION` needs `username` and `password`,
   * `API_KEY` needs `apiKey`. Not retried on 5xx or network errors: check `outcomeUnknown` and `list()`
   * before creating again, or you may register it twice.
   * @experimental Run against stage on 2026-12-03; still experimental per ADR-0008.
   */
  async create(input: WebhookInput, options: CallOptions = {}): Promise<TrendyolWebhookCreated> {
    const body = webhookBody(input, true);
    const payload = await this.#client.post(
      buildPath(WEBHOOKS, { sellerId: this.#client.sellerId }),
      {
        body,
        ...signalOption(options.signal),
      },
    );
    const parsed = TrendyolWebhookCreated.safeParse(payload);
    if (!parsed.success) throw new TrendyolMalformedResponseError();
    return parsed.data;
  }

  /**
   * Replaces a webhook's URL, authentication type and subscribed statuses: send all of them, as Trendyol
   * rejects a partial body. Credentials may be left out to keep the stored ones.
   * @experimental Run against stage on 2026-12-03; still experimental per ADR-0008.
   */
  async update(id: string, input: WebhookInput, options: CallOptions = {}): Promise<void> {
    const body = webhookBody(input, false);
    await this.#client.put(buildPath(`${WEBHOOKS}/{id}`, { sellerId: this.#client.sellerId, id }), {
      body,
      pacingKey: `PUT ${WEBHOOKS}/{id}`,
      ...signalOption(options.signal),
    });
  }

  /**
   * Deletes a webhook. A webhook that does not exist is a `TrendyolApiError` with status 404.
   * @experimental Run against stage on 2026-12-03; still experimental per ADR-0008.
   */
  async delete(id: string, options: CallOptions = {}): Promise<void> {
    await this.#client.delete(
      buildPath(`${WEBHOOKS}/{id}`, { sellerId: this.#client.sellerId, id }),
      { pacingKey: `DELETE ${WEBHOOKS}/{id}`, ...signalOption(options.signal) },
    );
  }

  /**
   * Turns a webhook on (status `ACTIVE`). Activating an active one is a no-op.
   * @experimental Run against stage on 2026-12-03; still experimental per ADR-0008.
   */
  async activate(id: string, options: CallOptions = {}): Promise<void> {
    await this.#client.put(
      buildPath(`${WEBHOOKS}/{id}/activate`, { sellerId: this.#client.sellerId, id }),
      { pacingKey: `PUT ${WEBHOOKS}/{id}/activate`, ...signalOption(options.signal) },
    );
  }

  /**
   * Turns a webhook off (status `PASSIVE`) without deleting it. Deactivating a passive one is a no-op.
   * @experimental Run against stage on 2026-12-03; still experimental per ADR-0008.
   */
  async deactivate(id: string, options: CallOptions = {}): Promise<void> {
    await this.#client.put(
      buildPath(`${WEBHOOKS}/{id}/deactivate`, { sellerId: this.#client.sellerId, id }),
      { pacingKey: `PUT ${WEBHOOKS}/{id}/deactivate`, ...signalOption(options.signal) },
    );
  }
}
