// Sanitized capture of live Trendyol STAGE responses (captured 2026-12-03 by one-off manual scripts, not kept
// in the repo; every webhook created by them was deleted again). Kept exactly: field names, the status codes,
// the empty write bodies, the error `key`s and messages, the `null`s. Changed: webhook ids are pseudonymized,
// callback URLs and usernames are placeholders, all timestamps, error `timestamp` values (microseconds) included, are shifted back by exactly 104 weeks.

import type { TrendyolWebhook } from "../../webhook-schemas.ts";
import type { Wire } from "./types.ts";

const webhookListCaptureRaw = [
  {
    id: "00000000-0000-4000-8000-000000000001",
    createdDate: 1733317686667,
    lastModifiedDate: 1734010262454,
    url: "https://hooks.example.invalid/a",
    username: "X",
    authenticationType: "BASIC_AUTHENTICATION",
    status: "ACTIVE",
    subscribedStatuses: ["CREATED", "PICKING", "INVOICED", "SHIPPED", "CANCELLED", "DELIVERED"],
    storeFrontCode: "TR",
    countryCodes: null,
    webhookType: "",
  },
  {
    id: "00000000-0000-4000-8000-000000000002",
    createdDate: 1733317686667,
    lastModifiedDate: null,
    url: "https://hooks.example.invalid/b",
    username: "",
    authenticationType: "API_KEY",
    status: "PASSIVE",
    subscribedStatuses: [],
    storeFrontCode: "",
    countryCodes: null,
    webhookType: "",
  },
];

/** Observed per call; write answers other than create have an empty body and no content type. */
export const webhookWriteOutcomes = {
  create: { status: 201, body: { id: "00000000-0000-4000-8000-000000000003" } },
  update: { status: 200, body: "" },
  delete: { status: 200, body: "" },
  activate: { status: 200, body: "" },
  deactivate: { status: 200, body: "" },
};

/** 400 and 404 bodies, keyed by what provoked them. */
export const webhookErrorCaptures = {
  basicWithoutCredentials: {
    status: 400,
    body: {
      timestamp: 1733422191925451,
      errors: [
        { key: "user.name.cannot.be.empty", message: "User name can not be empty" },
        { key: "password.cannot.be.empty", message: "Password can not be empty" },
      ],
    },
  },
  apiKeyWithoutKey: {
    status: 400,
    body: {
      timestamp: 1733422198531603,
      errors: [{ key: "api.key.cannot.be.empty", message: "Api key can not be empty" }],
    },
  },
  limitReached: {
    status: 400,
    body: {
      timestamp: 1733422198531603,
      errors: [{ key: "max.webhook.count.exceed", message: "Max webhook count exceed" }],
    },
  },
  unknownStatus: {
    status: 400,
    body: {
      timestamp: 1733422210099327,
      errors: [
        {
          key: "SubscribedStatuses[0]",
          message:
            "SubscribedStatuses[0] must be oneof  CREATED PICKING INVOICED SHIPPED CANCELLED DELIVERED UNDELIVERED RETURNED UNSUPPLIED AWAITING UNPACKED AT_COLLECTION_POINT VERIFIED",
        },
      ],
    },
  },
  updateWithoutAuthenticationType: {
    status: 400,
    body: {
      timestamp: 1733422232330524,
      errors: [
        {
          key: "AuthenticationType",
          message: "AuthenticationType must be oneof  BASIC_AUTHENTICATION API_KEY",
        },
      ],
    },
  },
  notFound: {
    status: 404,
    body: {
      timestamp: 1733422234851195,
      errors: [{ key: "webhook.not.found", message: "Webhook not found" }],
    },
  },
};

// The raw literals keep the undocumented fields the schemas drop; assigning them through a typed binding
// still fails typecheck when a capture stops matching its schema's input side.
export const webhookListCapture: Wire<typeof TrendyolWebhook>[] = webhookListCaptureRaw;
