// Observed stage results of the claim write endpoints (2026-12-03, through a stage forwarder; the forwarder
// host is not recorded). Only status codes and the error body shape are kept; ids and timestamps are
// omitted. A claim must be in `WaitingInAction` (moved there with the stage test endpoint) for a dispute.
export const claimWriteResults = [
  { call: "createClaimIssue multipart, reason 401, one PNG as `files`", status: 200, body: null },
  { call: "createClaimIssue multipart, reason 451, no file", status: 200, body: null },
  { call: "createClaimIssue query form, reason 2101, no file", status: 200, body: null },
  { call: "createClaimIssue multipart, reason 401, PNG as `files[]`", status: 400, body: null },
  { call: "createClaimIssue multipart, reason 401, no file", status: 400, body: null },
  { call: "createClaimIssue, claim already `Unresolved`", status: 409, body: null },
  { call: "createClaimIssue, unknown claim item id", status: 404, body: null },
  { call: "approveClaimLineItems, unknown id only", status: 400, body: null },
  { call: "approveClaimLineItems, [valid, unknown]", status: 400, body: null },
  { call: "approveClaimLineItems, [valid, valid]", status: 200, body: null },
  { call: "approveClaimLineItems, already approved id", status: 200, body: null },
].map((entry) => ({
  ...entry,
  body: entry.status === 200 ? null : { exception: "Request Failed", errors: null },
}));
