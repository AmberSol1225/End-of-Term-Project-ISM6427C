// public/js/console/state.js — in-memory state shared by console views. Nothing here is persisted anywhere
// (not localStorage, not sessionStorage); a reload or sign-out drops it all.

export const state = {
  me: null, // {id,email,role,aal} from /api/me; the email is shown only in the Account sheet
  agents: null, // GET /api/agents result (array), cached for the page's life
};

export const STATUS_WORDS = {
  pending: "Pending",
  approving: "Publishing",
  committed: "Published",
  rejected: "Rejected",
  stale: "Out of date",
  failed: "Not published",
};

export const STATUS_FILTERS = [
  ["pending", "Pending"],
  ["committed", "Published"],
  ["rejected", "Rejected"],
  ["stale", "Out of date"],
  ["failed", "Not published"],
  ["approving", "Publishing"],
  ["all", "All"],
];

const PROPOSAL_ID = /^[A-Za-z0-9-]{1,64}$/;
export const isProposalId = (v) => typeof v === "string" && PROPOSAL_ID.test(v);
