// The Trendyol hosts. Kept apart from `client.ts` so the fake Trendyol (`./testing`) can default to the same
// production URL without reaching a module that declares endpoints (ADR-0011).

/** The production base URL, the client's default. */
export const DEFAULT_BASE_URL = "https://apigw.trendyol.com/integration";
/** The public stage (test) host. Stage-only APIs refuse the production host locally (ADR-0001). */
export const STAGE_BASE_URL = "https://stageapigw.trendyol.com/integration";
