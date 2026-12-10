// The fake Trendyol (ADR-0011): an in-memory Trendyol at the client's `fetch` seam. It routes by method and
// path template from its own hand-written table (`fake-routes.ts`, never the endpoint declarations), serves the
// live captures by default, plays scripted replies and logs every request, all on a virtual clock.

import { DEFAULT_BASE_URL } from "../base-urls.ts";
import { CAPTURE_SOURCES, type CaptureSource, TRENDYOL_ROUTES } from "./fake-routes.ts";
import { isReply, jsonResponse, type Reply } from "./replies.ts";
import {
  createVirtualClock,
  type VirtualClock,
  type VirtualClockOptions,
} from "./virtual-clock.ts";

const METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);
/** Query parameters a capture never has to name: paging, which picks the page instead. */
const PAGING = new Set(["page", "size", "nextCursor"]);

/** One request the fake received. Header names are lower-cased. */
export interface FakeRequest {
  readonly method: string;
  readonly url: URL;
  /** The matched route as `"METHOD /path/{template}"`, or `undefined` when no route matched. */
  readonly route: string | undefined;
  /** Path parameters by template name, decoded. */
  readonly params: Readonly<Record<string, string>>;
  readonly query: Readonly<Record<string, string>>;
  readonly headers: Readonly<Record<string, string>>;
  /** The parsed JSON body, the `FormData` of a multipart call, or `undefined` for a bodiless request. */
  readonly body: unknown;
  /** The `redirect` mode of the request init (the client always sends `"manual"`), if one was given. */
  readonly redirect: RequestInit["redirect"];
  /** Virtual time (`clock.now()`) when the request arrived. */
  readonly at: number;
  /**
   * `answered` once a response was handed back, `aborted` when the request signal aborted first (or while a
   * `hangBody` body was still open), `unmatched` when no route, reply or capture covered it, and `pending`
   * while it is still in flight. Read-only to callers, but it changes as the request progresses: the fake
   * updates it in place.
   */
  readonly outcome: FakeRequestOutcome;
}

export type FakeRequestOutcome = "pending" | "answered" | "aborted" | "unmatched";

/** The fake's own view of a logged request: the one field it updates in place is writable. */
type LoggedRequest = Omit<FakeRequest, "outcome"> & { outcome: FakeRequestOutcome };

/** Answers one request: a reply from the helpers, or a raw `Response` for anything they cannot express. */
export type FakeHandler = (request: FakeRequest) => Reply | Response | Promise<Reply | Response>;

/** A scripted one-shot answer: a reply, a raw `Response` (served once), or a handler called once. */
export type FakeStep = Reply | Response | FakeHandler;

export interface FakeTrendyolOptions {
  /** The seller id `clientOptions()` hands out. Default `1111`, the seller id of the captures. */
  sellerId?: string | number;
  /** The base URL `clientOptions()` hands out. Default the production base URL. */
  baseUrl?: string;
  /**
   * `true` matches only requests under `baseUrl`. By default any host matches, with or without the
   * `/integration` prefix, so production and stage clients both reach the routes.
   */
  strictHost?: boolean;
  /** Options of the fake's virtual clock. */
  clock?: VirtualClockOptions;
}

/** What `clientOptions()` returns, to spread into `new TrendyolClient({...})` or the stage client. */
export interface FakeClientOptions {
  sellerId: string;
  apiKey: string;
  apiSecret: string;
  baseUrl: string;
  fetch: typeof globalThis.fetch;
  clock: VirtualClock;
  random: () => number;
}

export interface FakeTrendyol {
  /** The fake, to pass as the client's `fetch`. */
  readonly fetch: typeof globalThis.fetch;
  /** The virtual clock; hanging replies tell it so pending timeouts fire. */
  readonly clock: VirtualClock;
  /** Every request, in arrival order. */
  readonly requests: readonly FakeRequest[];
  /** `{ sellerId, apiKey, apiSecret, baseUrl, fetch, clock, random: () => 0 }`. */
  clientOptions(): FakeClientOptions;
  /**
   * Sets the default answer of `"METHOD /path/{template}"`, replacing the built-in one (and adding the route
   * if the fake does not know it). An array is a queue served in order; once it is empty, requests are
   * unmatched.
   */
  route(route: string, answer: FakeHandler | readonly FakeStep[]): FakeTrendyol;
  /** One-shot steps served in order before the route's default answer. */
  script(route: string, ...steps: FakeStep[]): FakeTrendyol;
  /**
   * Throws if any request was unmatched, any scripted step was never used, or a `route(key, [...])` queue
   * still holds replies.
   */
  assertDone(): void;
}

interface Route {
  key: string;
  method: string;
  segments: string[];
  answer: FakeHandler | FakeStep[] | undefined;
  captures: CaptureSource[] | undefined;
  steps: FakeStep[];
}

/**
 * The fake cannot answer the request: no route, reply or capture covers it, or a hanging reply has no
 * signal that could ever end it. The request is logged as `unmatched` and reported by `assertDone`.
 */
class Unmatched extends Error {}

/** `promise`, or a rejection with `signal.reason` as soon as `signal` aborts, whichever comes first. */
function untilAborted<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) return promise;
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => reject(signal.reason);
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

function parseRoute(route: string): { method: string; segments: string[]; key: string } {
  const match = /^([A-Z]+) +(\S+)$/.exec(route.trim());
  const method = match?.[1];
  if (!match || !method || !METHODS.has(method)) {
    throw new TypeError(`route must look like "GET /path/{param}", got ${JSON.stringify(route)}`);
  }
  const segments = splitPath(match[2] as string);
  return { method, segments, key: `${method} /${segments.join("/")}` };
}

function splitPath(path: string): string[] {
  return path.split("/").filter((segment) => segment !== "");
}

const isParam = (segment: string): boolean => /^\{[^{}]+\}$/.test(segment);

/** Path params when `segments` fits `route`, else `undefined`. */
function matchSegments(route: Route, segments: string[]): Record<string, string> | undefined {
  if (route.segments.length !== segments.length) return undefined;
  const params: Record<string, string> = {};
  for (const [index, part] of route.segments.entries()) {
    const actual = segments[index] as string;
    if (isParam(part)) params[part.slice(1, -1)] = actual;
    else if (part !== actual) return undefined;
  }
  return params;
}

/** Literal segments beat parameters, compared left to right. */
function moreSpecific(a: Route, b: Route): boolean {
  for (const [index, part] of a.segments.entries()) {
    const aLiteral = !isParam(part);
    const bLiteral = !isParam(b.segments[index] as string);
    if (aLiteral !== bLiteral) return aLiteral;
  }
  return false;
}

function decode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function stripTrailingSlashes(value: string): string {
  return value.replace(/\/+$/, "");
}

function parseBody(body: unknown): unknown {
  if (typeof body !== "string") return body ?? undefined;
  try {
    return JSON.parse(body);
  } catch {
    return body;
  }
}

function describe(request: { method: string; url: URL }): string {
  return `${request.method} ${request.url.pathname}${request.url.search}`;
}

export function createFakeTrendyol(options: FakeTrendyolOptions = {}): FakeTrendyol {
  const clock = createVirtualClock(options.clock);
  const sellerId = String(options.sellerId ?? 1111);
  const baseUrl = stripTrailingSlashes(options.baseUrl ?? DEFAULT_BASE_URL);
  const basePath = splitPath(new URL(baseUrl).pathname);
  const requests: LoggedRequest[] = [];
  const failures = new Map<FakeRequest, string>();
  /** How many times each `polls` capture was read, to serve its pages in turn. */
  const captureReads = new Map<CaptureSource, number>();
  const routes = new Map<string, Route>();

  const addRoute = (route: string): Route => {
    const parsed = parseRoute(route);
    let entry = routes.get(parsed.key);
    if (!entry) {
      entry = {
        ...parsed,
        answer: undefined,
        captures: (CAPTURE_SOURCES as Record<string, CaptureSource[] | undefined>)[parsed.key],
        steps: [],
      };
      routes.set(parsed.key, entry);
    }
    return entry;
  };
  const builtIn = new Set<string>(TRENDYOL_ROUTES.map((route) => addRoute(route).key));

  /** The route path of `url` (the part after the base URL), or `undefined` when the host is refused. */
  const routePath = (url: URL): string[] | undefined => {
    const segments = splitPath(url.pathname);
    if (url.href.startsWith(`${baseUrl}/`)) return segments.slice(basePath.length);
    if (options.strictHost) return undefined;
    return segments[0] === "integration" ? segments.slice(1) : segments;
  };

  const findRoute = (method: string, url: URL) => {
    const path = routePath(url);
    if (!path) return undefined;
    const segments = path.map(decode);
    let best: { route: Route; params: Record<string, string> } | undefined;
    for (const route of routes.values()) {
      if (route.method !== method) continue;
      const params = matchSegments(route, segments);
      if (params && (!best || moreSpecific(route, best.route))) best = { route, params };
    }
    return best;
  };

  const fromCaptures = (route: Route, request: FakeRequest): Reply => {
    const captures = route.captures ?? [];
    const selectors = new Set(captures.flatMap((source) => Object.keys(source.headers ?? {})));
    for (const source of captures) {
      const page = capturedPage(source, request, selectors, captureReads);
      if (page !== NO_PAGE) return jsonResponse(page);
    }
    throw new Unmatched(`no capture covers ${describe(request)}`);
  };

  /** The answer for `request` on `route`: a scripted step first, then the route's own answer. */
  const answerFor = async (route: Route, request: FakeRequest): Promise<Reply | Response> => {
    const step = route.steps.shift() ?? nextQueued(route, request);
    if (step !== undefined) return typeof step === "function" ? step(request) : step;
    if (route.captures) return fromCaptures(route, request);
    if (builtIn.has(route.key)) return jsonResponse({});
    throw new Unmatched(`no reply for ${describe(request)} on ${route.key}`);
  };

  const nextQueued = (route: Route, request: FakeRequest): FakeStep | undefined => {
    const { answer } = route;
    if (answer === undefined) return undefined;
    if (typeof answer === "function") return answer;
    const next = answer.shift();
    if (next === undefined) throw new Unmatched(`no replies left for ${describe(request)}`);
    return next;
  };

  const settle = (request: LoggedRequest, outcome: FakeRequestOutcome): void => {
    request.outcome = outcome;
  };

  /**
   * Turns `reply` into the `Response` (or rejection) `fetch` hands back. A signal that is already aborted
   * rejects at once, as real `fetch` does. A hanging reply settles only through `signal`, so on a request
   * without one it is refused (as unmatched) instead of hanging the test.
   */
  const serve = async (
    request: LoggedRequest,
    reply: Reply | Response,
    signal: AbortSignal | undefined,
  ): Promise<Response> => {
    signal?.throwIfAborted();
    if (!isReply(reply)) return reply;
    const neverSettles = () =>
      new Unmatched(
        `${reply.kind} on ${describe(request)}, a request without a signal, would never settle`,
      );
    switch (reply.kind) {
      case "body": {
        const headers: Record<string, string> =
          reply.body === undefined ? {} : { "content-type": "application/json" };
        return new Response(reply.body === undefined ? null : JSON.stringify(reply.body), {
          status: reply.status,
          headers: { ...headers, ...reply.headers },
        });
      }
      case "network-error":
        throw new TypeError(reply.message);
      case "delay":
        await clock.sleep(reply.ms, signal);
        return serve(request, reply.reply, signal);
      case "hang":
        if (!signal) throw neverSettles();
        return new Promise<Response>((_, reject) => {
          clock.hang(signal);
          signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        });
      case "hang-body": {
        if (!signal) throw neverSettles();
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            clock.hang(signal);
            signal.addEventListener(
              "abort",
              () => {
                settle(request, "aborted");
                controller.error(signal.reason);
              },
              { once: true },
            );
          },
        });
        return new Response(body, { status: reply.status, headers: reply.headers });
      }
    }
  };

  const fetch = async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const method = (init.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    const signal =
      init.signal ?? (input instanceof Request ? input.signal : undefined) ?? undefined;
    const matched = findRoute(method, url);
    const request: LoggedRequest = {
      method,
      url,
      route: matched?.route.key,
      params: matched?.params ?? {},
      query: Object.fromEntries(url.searchParams),
      headers: Object.fromEntries(
        new Headers(init.headers ?? (input instanceof Request ? input.headers : undefined)),
      ),
      body: parseBody(init.body),
      redirect: init.redirect ?? (input instanceof Request ? input.redirect : undefined),
      at: clock.now(),
      outcome: "pending",
    };
    requests.push(request);

    try {
      signal?.throwIfAborted();
      if (!matched) throw new Unmatched(`no route for ${describe(request)}`);
      // Like real `fetch`, an abort rejects at once, even while an async handler is still working.
      const reply = await untilAborted(answerFor(matched.route, request), signal);
      const response = await serve(request, reply, signal);
      if (request.outcome === "pending") settle(request, "answered");
      return response;
    } catch (error) {
      if (error instanceof Unmatched) {
        settle(request, "unmatched");
        failures.set(request, error.message);
        throw new Error(`Fake Trendyol: ${error.message}`);
      }
      if (signal?.aborted) settle(request, "aborted");
      throw error;
    }
  };

  const fake: FakeTrendyol = {
    fetch: fetch as typeof globalThis.fetch,
    clock,
    requests,
    clientOptions: () => ({
      sellerId,
      apiKey: "key",
      apiSecret: "secret",
      baseUrl,
      fetch: fake.fetch,
      clock,
      random: () => 0,
    }),
    route(route, answer) {
      addRoute(route).answer = typeof answer === "function" ? answer : [...answer];
      return fake;
    },
    script(route, ...steps) {
      addRoute(route).steps.push(...steps);
      return fake;
    },
    assertDone() {
      const problems = [...failures.values()].map((message) => `unmatched: ${message}`);
      for (const route of routes.values()) {
        if (route.steps.length > 0) {
          problems.push(`unused: ${route.steps.length} scripted step(s) on ${route.key}`);
        }
        if (Array.isArray(route.answer) && route.answer.length > 0) {
          problems.push(`unused: ${route.answer.length} queued reply(ies) on ${route.key}`);
        }
      }
      if (problems.length > 0) {
        throw new Error(`Fake Trendyol is not done:\n- ${problems.join("\n- ")}`);
      }
    },
  };
  return fake;
}

const NO_PAGE: unique symbol = Symbol("no page");

/**
 * The page of `source` that answers `request`, or `NO_PAGE`. Path params and every captured query param must
 * match; the request may add only paging params. Each header in `selectors` (the headers any capture of the
 * route was selected by) must carry the captured value, or be absent from both. `nextCursor` picks the page
 * after the one that returned it, `page` counts from the captured `page` (default 0), and a `polls` capture
 * serves its pages in turn, counted in `reads`.
 */
function capturedPage(
  source: CaptureSource,
  request: FakeRequest,
  selectors: ReadonlySet<string>,
  reads: Map<CaptureSource, number>,
): unknown {
  for (const name of selectors) {
    if (request.headers[name] !== source.headers?.[name]) return NO_PAGE;
  }
  for (const [name, value] of Object.entries(source.params ?? {})) {
    if (request.params[name] !== String(value)) return NO_PAGE;
  }
  const captured = source.query ?? {};
  for (const [name, value] of Object.entries(request.query)) {
    if (name === "page" || name === "nextCursor") continue;
    if (name in captured ? String(captured[name]) !== value : !PAGING.has(name)) return NO_PAGE;
  }
  for (const [name, value] of Object.entries(captured)) {
    if (name !== "page" && request.query[name] !== String(value)) return NO_PAGE;
  }
  const { pages } = source;
  let index: number;
  if (source.polls) {
    index = Math.min(reads.get(source) ?? 0, pages.length - 1);
    reads.set(source, index + 1);
  } else if (request.query.nextCursor !== undefined) {
    index =
      pages.findIndex(
        (page) =>
          (page as { nextCursor?: unknown } | null)?.nextCursor === request.query.nextCursor,
      ) + 1;
    if (index === 0) return NO_PAGE;
  } else {
    index = Number(request.query.page ?? 0) - Number(captured.page ?? 0);
  }
  return index >= 0 && index < pages.length ? pages[index] : NO_PAGE;
}
