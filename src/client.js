// HTTP client for the public battle.training API (https://api.battle.training).
// Read endpoints need no key. Write endpoints are gated on the optional
// BATTLE_TRAINING_API_KEY environment variable (account key from POST /api/accounts).

export const BASE_URL = "https://api.battle.training";
const USER_AGENT = "battle-training-mcp/1.0.0 (https://github.com/imperialfast/battle-training-mcp)";

export class BattleTrainingError extends Error {
  constructor(status, payload, hint) {
    const code = payload && typeof payload === "object" && payload.error ? payload.error : null;
    const extra = [];
    if (payload && typeof payload === "object") {
      if (payload.see) extra.push("see " + payload.see);
      if (payload.hint) extra.push(payload.hint);
    }
    const detail = [code, ...extra].filter(Boolean).join(" / ");
    super(detail ? "HTTP " + status + ": " + detail : "HTTP " + status);
    this.name = "BattleTrainingError";
    this.status = status;
    this.payload = payload && typeof payload === "object" ? payload : null;
    this.hint = hint ?? null;
  }
}

export function apiKey() {
  const k = process.env.BATTLE_TRAINING_API_KEY;
  return k && k.trim() ? k.trim() : null;
}

export const KEY_REQUIRED_MESSAGE =
  "battle.training API key required: set the BATTLE_TRAINING_API_KEY environment variable " +
  "(create an account key at POST https://api.battle.training/api/accounts). " +
  "Read-only tools work without a key.";

/**
 * Perform a request against api.battle.training.
 * @param {string} path  e.g. "/api/ladder"
 * @param {object} [opts]
 * @param {string} [opts.method]   HTTP method, default GET
 * @param {object} [opts.query]    query-string params (undefined/null/"" skipped)
 * @param {object} [opts.body]     JSON body for POST/PUT/PATCH
 * @param {boolean} [opts.requireKey] when true, a missing BATTLE_TRAINING_API_KEY is an error before any request
 * @param {function} [opts.fetchFn] fetch implementation (tests inject a mock)
 * @returns {Promise<object|null>} parsed JSON body (null when the response is not JSON)
 */
export async function apiRequest(path, { method = "GET", query, body, requireKey = false, fetchFn } = {}) {
  if (requireKey && !apiKey()) {
    const err = new Error(KEY_REQUIRED_MESSAGE);
    err.code = "API_KEY_REQUIRED";
    throw err;
  }
  const url = new URL(BASE_URL + path);
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
    }
  }
  const headers = { "User-Agent": USER_AGENT, Accept: "application/json" };
  const key = apiKey();
  if (key) headers.Authorization = "Bearer " + key;
  if (body !== undefined) headers["Content-Type"] = "application/json";

  const doFetch = fetchFn ?? globalThis.fetch;
  let res;
  try {
    res = await doFetch(url, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  } catch (e) {
    throw new BattleTrainingError(0, null, "network error: " + e.message);
  }
  const text = await res.text();
  let payload = null;
  try {
    payload = JSON.parse(text);
  } catch {
    /* non-JSON body (or empty) */
  }
  if (!res.ok) {
    throw new BattleTrainingError(res.status, payload);
  }
  return payload;
}
