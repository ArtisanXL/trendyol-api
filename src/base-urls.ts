// The Trendyol hosts. Kept apart from `client.ts` so the fake Trendyol (`./testing`) can default to the same
// production URL without reaching a module that declares endpoints (ADR-0011).

/** The production base URL, the client's default. */
export const DEFAULT_BASE_URL = "https://apigw.trendyol.com/integration";
/** The public stage (test) host. Stage-only APIs refuse the production host locally (ADR-0001). */
export const STAGE_BASE_URL = "https://stageapigw.trendyol.com/integration";
/** The host of {@link STAGE_BASE_URL}: the one `trendyol.com` host the stage guard accepts. Not exported by any entry. */
export const STAGE_HOST = new URL(STAGE_BASE_URL).hostname;

/** `value` without its trailing `/`s. A plain loop, linear even on long runs of slashes (no regex). */
export function stripTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value.charCodeAt(end - 1) === 47) end--;
  return value.slice(0, end);
}
