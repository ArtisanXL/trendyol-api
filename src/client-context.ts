// The internal view of a client's settings that its sub-modules and `StageApi` share (ADR-0012). Only
// `client.ts`, the `*Api` modules and `stage.ts` import this file, and no entry point re-exports it
// (`test/architecture.test.ts`). The bundler puts it in one chunk that `index.js` and `stage.js` both import,
// so the two entries see one `WeakMap`.

import type { Clock } from "./clock.ts";
import { TrendyolConfigError } from "./errors.ts";

/** What a sub-module may read from its client. */
export interface ClientContext {
  /** The client's clock itself, so every sub-module runs on the same timeline (ADR-0011). */
  readonly clock: Clock;
  /** The resolved `maxLookbackDays` option. */
  readonly lookbackDays: number;
  /** The effective base URL, without trailing slashes: the value requests are built from. */
  readonly baseUrl: string;
}

const contexts = new WeakMap<object, ClientContext>();

/**
 * Records `client`'s context; the client constructor calls it once. The `*Api` field initialisers run before
 * the constructor body, so sub-modules read the context at call time, never in their own constructors.
 */
export function registerContext(client: object, context: ClientContext): void {
  contexts.set(client, Object.freeze({ ...context }));
}

/** The context of `client`, or `undefined` when this copy of the package did not create it. */
export function tryContextOf(client: unknown): ClientContext | undefined {
  return typeof client === "object" && client !== null ? contexts.get(client) : undefined;
}

/** The context of `client`. Throws `TrendyolConfigError` when this copy of the package did not create it. */
export function contextOf(client: object): ClientContext {
  const context = tryContextOf(client);
  if (context === undefined) {
    throw new TrendyolConfigError(
      "This TrendyolClient was not created by this copy of @artisanxl/trendyol-api",
    );
  }
  return context;
}
