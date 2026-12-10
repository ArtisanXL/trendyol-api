// Reply helpers of the fake Trendyol. Every reply is plain data: the fake turns it into a fresh `Response`
// (or a rejection) each time it is served, so one reply can be served any number of times.

/** Answers with `status`, `headers` and `body`, JSON-encoded. `body: undefined` sends an empty body. */
export interface BodyReply {
  readonly kind: "body";
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: unknown;
}

/** `fetch` rejects with a `TypeError`, as it does when the connection fails. */
export interface NetworkErrorReply {
  readonly kind: "network-error";
  readonly message: string;
}

/** `fetch` never settles until the request signal aborts, then rejects with the signal's reason. */
export interface HangReply {
  readonly kind: "hang";
}

/** Sends status and headers, then a body that never ends until the request signal aborts. */
export interface HangBodyReply {
  readonly kind: "hang-body";
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
}

/** Answers with `reply` after `ms` of virtual time (or rejects if the request aborts first). */
export interface DelayReply {
  readonly kind: "delay";
  readonly ms: number;
  readonly reply: Reply;
}

/** What a fake Trendyol route answers. Build one with the reply helpers. */
export type Reply = BodyReply | NetworkErrorReply | HangReply | HangBodyReply | DelayReply;

export interface ReplyInit {
  /** Default 200. */
  status?: number;
  headers?: Record<string, string>;
}

/** The one place a body reply is built; `headers` is copied so later changes to it do not leak in. */
function bodyReply(code: number, body: unknown, headers: Record<string, string> = {}): BodyReply {
  return { kind: "body", status: code, headers: { ...headers }, body };
}

/** A JSON answer, 200 unless `status` says otherwise. */
export function jsonResponse(body: unknown, init: ReplyInit = {}): BodyReply {
  return bodyReply(init.status ?? 200, body, init.headers);
}

/** An answer with `code` and, when given, a JSON body; without one the body is empty. */
export function status(code: number, body?: unknown): BodyReply {
  return bodyReply(code, body);
}

/** A 429, with a `Retry-After` header (seconds) when `retryAfter` is given. */
export function rateLimited(options: { retryAfter?: number | string } = {}): BodyReply {
  const { retryAfter } = options;
  return bodyReply(
    429,
    undefined,
    retryAfter === undefined ? {} : { "retry-after": String(retryAfter) },
  );
}

/**
 * A stage-style error answer: `body` as stage sends it (for example a stage error capture), with
 * `status` 400 unless given.
 */
export function stageError(body: unknown, options: { status?: number } = {}): BodyReply {
  return bodyReply(options.status ?? 400, body);
}

/** `fetch` rejects with a `TypeError("fetch failed")`, like a refused connection. */
export function networkError(message = "fetch failed"): NetworkErrorReply {
  return { kind: "network-error", message };
}

/** Never answers; `fetch` rejects once the request signal aborts (the client's timeout or the caller). */
export function hang(): HangReply {
  return { kind: "hang" };
}

/** Sends `status` (default 200) and its headers, then a body that never ends until the request aborts. */
export function hangBody(init: ReplyInit = {}): HangBodyReply {
  return { kind: "hang-body", status: init.status ?? 200, headers: { ...init.headers } };
}

/** Answers with `reply` after `ms` of virtual time. */
export function delay(ms: number, reply: Reply): DelayReply {
  return { kind: "delay", ms, reply };
}

/** Every `kind` of the {@link Reply} union; `satisfies` fails typecheck on a missing or unknown one. */
const KINDS = {
  body: true,
  "network-error": true,
  hang: true,
  "hang-body": true,
  delay: true,
} as const satisfies Record<Reply["kind"], true>;

/** Whether `value` is a reply built by the helpers above (as opposed to a raw `Response`). */
export function isReply(value: unknown): value is Reply {
  if (typeof value !== "object" || value === null || value instanceof Response) return false;
  const { kind } = value as { kind?: unknown };
  return typeof kind === "string" && Object.hasOwn(KINDS, kind);
}
