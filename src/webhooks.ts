import type { CallOptions } from "./call-options.ts";
import type { TrendyolClient } from "./client.ts";
import { callEndpoint, defineEndpoint, json, noBody } from "./endpoint.ts";
import {
  type TrendyolWebhook,
  TrendyolWebhookCreated,
  TrendyolWebhookList,
  type WebhookInput,
  type WebhookUpdateInput,
  webhookBody,
} from "./webhook-schemas.ts";

// Pacing: our own `webhooks` group (no Trendyol limit is documented), shared by all six webhook calls below.
const write = <const P extends string>(method: "PUT" | "DELETE", path: P) =>
  defineEndpoint({ method, path, kind: "write", pacing: "webhooks", response: noBody });

/**
 * All six share our own `webhooks` pacing group, as Trendyol documents no limit for them.
 * @internal See `MODULE_ENDPOINTS` in endpoint-registry.ts.
 */
export const WEBHOOK_ENDPOINTS = {
  getWebhooks: defineEndpoint({
    method: "GET",
    path: "webhook/sellers/{sellerId}/webhooks",
    kind: "read",
    pacing: "webhooks",
    response: json(TrendyolWebhookList),
  }),
  createWebhook: defineEndpoint({
    method: "POST",
    path: "webhook/sellers/{sellerId}/webhooks",
    kind: "write",
    pacing: "webhooks",
    response: json(TrendyolWebhookCreated),
  }),
  updateWebhook: write("PUT", "webhook/sellers/{sellerId}/webhooks/{id}"),
  deleteWebhook: write("DELETE", "webhook/sellers/{sellerId}/webhooks/{id}"),
  activateWebhook: write("PUT", "webhook/sellers/{sellerId}/webhooks/{id}/activate"),
  deactivateWebhook: write("PUT", "webhook/sellers/{sellerId}/webhooks/{id}/deactivate"),
} as const;

/** Webhook management: list, create, update, delete, activate and deactivate. */
export class WebhooksApi {
  readonly #client: TrendyolClient;

  /** Built by `TrendyolClient`; use `client.webhooks`. @internal */
  constructor(client: TrendyolClient) {
    this.#client = client;
  }

  /**
   * The registered webhooks: id, dates, status, authentication type and subscribed statuses. The callback URL
   * and every credential are dropped. Stage-checked on 2026-12-03: created webhooks were listed back (ADR-0008).
   */
  async list(options: CallOptions = {}): Promise<TrendyolWebhook[]> {
    return callEndpoint(this.#client, WEBHOOK_ENDPOINTS.getWebhooks, {}, options);
  }

  /**
   * Registers a webhook and resolves with its id. `BASIC_AUTHENTICATION` needs `username` and `password`,
   * `API_KEY` needs `apiKey`. Not retried on 5xx or network errors: check `outcomeUnknown` and `list()`
   * before creating again, or you may register it twice. `retry: false` disables the 429 retry.
   * On `writeAccepted`, do not send it again: the new webhook is among the ids {@link list} returns that your
   * store does not know yet.
   * Stage-checked on 2026-12-03: answered 201 `{ id }` and the webhook was listed back (ADR-0008).
   */
  async create(input: WebhookInput, options: CallOptions = {}): Promise<TrendyolWebhookCreated> {
    const body = webhookBody(input, "create");
    return callEndpoint(this.#client, WEBHOOK_ENDPOINTS.createWebhook, { body }, options);
  }

  /**
   * Replaces a webhook's URL, authentication type and subscribed statuses: send all of them, as Trendyol
   * rejects a partial body. `subscribedStatuses` is required here because Trendyol resets an omitted one to
   * ALL statuses, which would silently widen the subscription; pass `[]` to mean all on purpose. Credentials
   * may be left out: stage kept the stored `username`, but whether a stored password or apiKey is kept is
   * unverified (they cannot be read back), so resend them when in doubt.
   * Stage-checked on 2026-12-03: the full-replacement effect was observed (ADR-0008).
   */
  async update(id: string, input: WebhookUpdateInput, options: CallOptions = {}): Promise<void> {
    const body = webhookBody(input, "update");
    await callEndpoint(
      this.#client,
      WEBHOOK_ENDPOINTS.updateWebhook,
      { params: { id }, body },
      options,
    );
  }

  /**
   * Deletes a webhook. A webhook that does not exist is a `TrendyolApiError` with status 404.
   * @experimental Stage answered 200 on 2026-12-03, but the effect was never observed (ADR-0008).
   */
  async delete(id: string, options: CallOptions = {}): Promise<void> {
    await callEndpoint(this.#client, WEBHOOK_ENDPOINTS.deleteWebhook, { params: { id } }, options);
  }

  /**
   * Turns a webhook on (status `ACTIVE`). Activating an active one is a no-op.
   * @experimental Stage answered 200 on 2026-12-03, but the effect was never observed (ADR-0008).
   */
  async activate(id: string, options: CallOptions = {}): Promise<void> {
    await callEndpoint(
      this.#client,
      WEBHOOK_ENDPOINTS.activateWebhook,
      { params: { id } },
      options,
    );
  }

  /**
   * Turns a webhook off (status `PASSIVE`) without deleting it. Deactivating a passive one is a no-op.
   * @experimental Stage answered 200 on 2026-12-03, but the effect was never observed (ADR-0008).
   */
  async deactivate(id: string, options: CallOptions = {}): Promise<void> {
    await callEndpoint(
      this.#client,
      WEBHOOK_ENDPOINTS.deactivateWebhook,
      { params: { id } },
      options,
    );
  }
}
