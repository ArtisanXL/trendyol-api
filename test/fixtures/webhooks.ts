import { webhookListCapture } from "../../src/testing/captures/webhook-crud.ts";

// Hand-written from the docs and shaped like the stage captures. Every value is fake: the callback URLs use
// the reserved `.invalid` TLD and the credentials are obvious placeholders.
export const FAKE_URL = "https://hooks.example.invalid/trendyol";
export const FAKE_USERNAME = "fake-user";
export const FAKE_PASSWORD = "fake-password-0001";
export const FAKE_API_KEY = "fake-api-key-0001";

export const webhookId = "11111111-1111-4111-8111-111111111111";

export const listedWebhook = (id: string, extra: Record<string, unknown> = {}) => ({
  ...webhookListCapture[0],
  id,
  url: `${FAKE_URL}?token=SECRET-IN-URL`,
  username: FAKE_USERNAME,
  lastModifiedDate: null,
  subscribedStatuses: ["CREATED", "SHIPPED"],
  ...extra,
});

export const createdAnswer = { id: webhookId };

export const notFoundError = {
  timestamp: 1733317686667000,
  errors: [{ key: "webhook.not.found", message: "Webhook not found" }],
};
