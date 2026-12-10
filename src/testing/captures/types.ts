// Shapes shared by the live captures. A capture is typed with the *input* side of the package's own response
// schema (`Wire<typeof Schema>`), so a capture that stops matching its schema fails typecheck.

import type * as z from "zod/mini";

/** The raw wire JSON a response schema accepts. */
export type Wire<Schema extends z.ZodMiniType> = z.input<Schema>;

/**
 * One captured request: its query parameters, the request headers that select a different answer (such as
 * `storefrontcode`, lower-cased) when it sent any, and the raw response pages it returned, in order.
 */
export interface CapturedPages<Page, Params = Record<string, number | string>> {
  params: Params;
  headers?: Record<string, string>;
  pages: Page[];
}

/** Like {@link CapturedPages}, for captures keyed by a parent id (a payment order, a cargo invoice, a claim item). */
export interface CapturedPagesFor<Page> {
  parentId: number | string;
  pages: Page[];
}

/** A captured stage answer: the status code and the parsed JSON body (`null` for an empty body). */
export interface StageCapture<Body> {
  status: number;
  body: Body;
}
