import type { TrendyolClient } from "./client.ts";
import { assertWindow } from "./dates.ts";
import { TrendyolMalformedResponseError, TrendyolRequestError } from "./errors.ts";
import { TrendyolOrderStreamPage } from "./order-schemas.ts";
import { iterateStream, type StreamIterateOptions, type StreamResult } from "./pagination.ts";

export const ORDER_STREAM_MAX_SIZE = 200;
export const ORDER_STREAM_MAX_WINDOW_DAYS = 14;
/** Trendyol asks for at least this much time between stream calls. */
export const ORDER_STREAM_MIN_INTERVAL_MS = 5_000;

export interface OrderStreamQuery {
  /** Epoch milliseconds, by last modification. The window may span at most 14 days. */
  lastModifiedStartDate: number;
  lastModifiedEndDate: number;
  /** Restrict to these package item statuses. Without it Trendyol also returns cancelled packages. */
  packageItemStatuses?: readonly string[];
  /** 1 to 200. */
  size?: number;
}

/**
 * Order packages through the cursor-based stream endpoint. The paged v2 endpoint stops at 10,000
 * records and is deliberately not offered.
 */
export class OrdersApi {
  readonly #client: TrendyolClient;

  constructor(client: TrendyolClient) {
    this.#client = client;
  }

  async getPackagesStream(
    query: OrderStreamQuery & { nextCursor?: string },
  ): Promise<TrendyolOrderStreamPage> {
    const { lastModifiedStartDate, lastModifiedEndDate, packageItemStatuses, size, nextCursor } =
      query;
    assertWindow(
      { startDate: lastModifiedStartDate, endDate: lastModifiedEndDate },
      {
        maxDays: ORDER_STREAM_MAX_WINDOW_DAYS,
        maxLookbackDays: this.#client.maxLookbackDays,
        now: this.#client.now(),
      },
    );
    if (
      size !== undefined &&
      (!Number.isInteger(size) || size < 1 || size > ORDER_STREAM_MAX_SIZE)
    ) {
      throw new TrendyolRequestError(
        `\`size\` must be an integer from 1 to ${ORDER_STREAM_MAX_SIZE}`,
      );
    }
    if (nextCursor === "") throw new TrendyolRequestError("`nextCursor` must not be empty");
    if (packageItemStatuses?.some((status) => status === "" || status.includes(","))) {
      throw new TrendyolRequestError("`packageItemStatuses` entries must be non-empty, comma-free");
    }

    const payload = await this.#client.get(`order/sellers/${this.#client.sellerId}/orders/stream`, {
      query: {
        lastModifiedStartDate,
        lastModifiedEndDate,
        size,
        nextCursor,
        packageItemStatuses: packageItemStatuses?.length
          ? packageItemStatuses.join(",")
          : undefined,
      },
      minIntervalMs: ORDER_STREAM_MIN_INTERVAL_MS,
    });
    const parsed = TrendyolOrderStreamPage.safeParse(payload);
    if (!parsed.success) throw new TrendyolMalformedResponseError();
    return parsed.data;
  }

  /** Walks the stream. A stored `nextCursor` only resumes with the same query. */
  iteratePackagesStream(
    query: OrderStreamQuery,
    options: StreamIterateOptions = {},
  ): AsyncGenerator<StreamResult<TrendyolOrderStreamPage>> {
    const size = query.size ?? ORDER_STREAM_MAX_SIZE;
    return iterateStream(
      (nextCursor) => this.getPackagesStream({ ...query, size, ...(nextCursor && { nextCursor }) }),
      options,
    );
  }
}
