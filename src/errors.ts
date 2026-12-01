export class TrendyolError extends Error {
  override name = "TrendyolError";
}

export class TrendyolApiError extends TrendyolError {
  override name = "TrendyolApiError";
  readonly status: number;
  readonly method: string;
  readonly url: string;
  readonly body: unknown;

  constructor(init: { status: number; method: string; url: string; body: unknown }) {
    super(`Trendyol API ${init.method} ${init.url} failed with status ${init.status}`);
    this.status = init.status;
    this.method = init.method;
    this.url = init.url;
    this.body = init.body;
  }
}

export class TrendyolTimeoutError extends TrendyolError {
  override name = "TrendyolTimeoutError";

  constructor(timeoutMs: number) {
    super(`Trendyol API request timed out after ${timeoutMs}ms`);
  }
}
