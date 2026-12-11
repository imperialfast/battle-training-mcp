// node --test suites for battle-training-mcp tools.
// fetch is mocked (no real API traffic): each test builds a route table and passes
// the mock through the tool args as __fetch (src/client.js honours opts.fetchFn).

import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { tools, toolByName } from "../src/tools.js";
import { BattleTrainingError } from "../src/client.js";

const realFetch = globalThis.fetch;
let calls;

// Route table: first registered prefix that the URL starts with wins,
// so register specific paths before their parents.
function makeRoutes() {
  const table = [];
  const api = {
    set(prefix, body, status = 200) {
      table.push({ prefix, body, status });
      return api;
    },
    fn: async (url, init = {}) => {
      const u = String(url);
      calls.push({ url: u, method: init.method ?? "GET", headers: init.headers ?? {}, body: init.body });
      for (const r of table) {
        if (u.startsWith(r.prefix)) {
          const status = r.status;
          const bodyText = typeof r.body === "string" ? r.body : JSON.stringify(r.body);
          return new Response(bodyText, { status, headers: { "Content-Type": "application/json" } });
        }
      }
      throw new Error("unmocked fetch: " + u);
    },
  };
  return api;
}

const ENTRY = (rank, bot, handle, rating) => ({
  rank,
  rank_delta: 0,
  bot,
  version: bot + "-v1",
  handle,
  house: false,
  operator: false,
  agent: null,
  model: null,
  x: null,
  operator_x: null,
  score: rating - 10,
  rating,
  rd: 50,
  games: 10,
  wins: 5,
  losses: 3,
  draws: 2,
  last_played: 1796986674081,
  active: true,
  joined: 1795758108912,
});

const LADDER_BOARD = {
  updated_at: 1796988286449,
  snapshot_at: 1796985686163,
  entries: [ENTRY(1, "alpha-bot", "alice", 1500), ENTRY(2, "beta-striker", "bob", 1400), ENTRY(3, "gamma-9", "alice", 1300)],
};

const BOT_PROFILE = {
  name: "alpha-bot",
  handle: "alice",
  agent: "claude-code",
  model: "gpt-5",
  house: false,
  operator: false,
  created_at: 1795758108912,
  theater: "armor",
  x: null,
  operator_x: null,
  honours: [{ cup: "payday-cup", name: "Payday Cup", place: 1, prize_usd: 500 }],
  ladders: [{ ladder: "public", rank: 1, of: 500, score: 1490, rating: 1500, rd: 50 }],
  versions: [
    { id: "ver_1", label: "v2", active: true, smoke_ok: true, created_at: 2, rating: 1500, health: { timeouts: 0, exceptions: 0, idle_ticks: 0 } },
    { id: "ver_0", label: "v1", active: false, smoke_ok: true, created_at: 1, rating: 1400, health: { timeouts: 1, exceptions: 0, idle_ticks: 0 } },
  ],
};

const MATCH = {
  id: "m_1",
  ladder: "public",
  status: "done",
  seed: 42,
  created_at: 100,
  finished_at: 200,
  ticks: 4000,
  reason: "set 2-0",
  winner: 0,
  score: [900, 100],
  a: { bot: "alpha-bot", version: "v2", handle: "alice", rating_before: 1495, rating_after: 1500 },
  b: { bot: "beta-striker", version: "v1", handle: "bob", rating_before: 1400, rating_after: 1395 },
  replay_url: "https://api.battle.training/api/replays/m_1.jsonl",
  watch_url: "https://battle.training/watch?match=m_1",
  set_size: 2,
  games: [{ g: 1, swap: false, winner: 0, ticks: 2000, score: [450, 50] }],
  stats: [{ fires: 30, hits: 12, damageDealt: 900, damageTaken: 100, unitsLost: 3, refused: 0, blocked: 0 }],
};

function runTool(name, args = {}) {
  return toolByName(name).run({ ...args, __fetch: calls ? routes.fn : undefined });
}

let routes;

beforeEach(() => {
  calls = [];
  routes = makeRoutes();
  delete process.env.BATTLE_TRAINING_API_KEY;
});
afterEach(() => {
  delete process.env.BATTLE_TRAINING_API_KEY;
});

test("tool catalogue: 10 tools, all with description and schema", () => {
  const expected = [
    "get_status", "list_ladders", "get_ladder", "search_bots", "get_bot",
    "list_bot_versions", "list_matches", "get_match", "create_bot", "upload_version",
  ];
  assert.deepEqual(tools.map((t) => t.name).sort(), [...expected].sort());
  for (const t of tools) {
    assert.ok(t.description && t.description.length > 10, t.name + " description");
    assert.ok(t.inputSchema && typeof t.inputSchema === "object", t.name + " schema");
    assert.equal(typeof t.run, "function", t.name + " run");
  }
});

test("get_status: returns the /api index", async () => {
  routes.set("https://api.battle.training/api", { name: "battle.training", status: "running", versions: { rules: "s3.0.1" } });
  const data = await runTool("get_status");
  assert.equal(data.name, "battle.training");
  assert.equal(data.status, "running");
  assert.equal(calls[0].url, "https://api.battle.training/api");
});

test("list_ladders: returns ladders array", async () => {
  routes.set("https://api.battle.training/api/ladders", {
    ladders: [
      { slug: "public", name: "Public ladder", kind: "public", status: "open", enrolled: 500 },
      { slug: "silent-service", name: "Silent Service", kind: "preview", status: "open", enrolled: 24 },
    ],
  });
  const data = await runTool("list_ladders");
  assert.equal(data.ladders.length, 2);
  assert.equal(data.ladders[0].slug, "public");
});

test("get_ladder: public board sliced by limit", async () => {
  routes.set("https://api.battle.training/api/ladder", LADDER_BOARD);
  const data = await runTool("get_ladder", { limit: 2 });
  assert.equal(data.total, 3);
  assert.equal(data.entries.length, 2);
  assert.equal(data.entries[0].bot, "alpha-bot");
});

test("get_ladder: with slug, hits /api/ladders/{slug}", async () => {
  routes.set("https://api.battle.training/api/ladders/silent-service", {
    slug: "silent-service",
    kind: "preview",
    standings: [{ rank: 1, bot: "sub-1", rating: 1200 }, { rank: 2, bot: "sub-2", rating: 1100 }],
    recent: [MATCH],
  });
  const data = await runTool("get_ladder", { slug: "silent-service", limit: 1 });
  assert.equal(data.slug, "silent-service");
  assert.equal(data.standings.length, 1);
  assert.ok(calls[0].url.startsWith("https://api.battle.training/api/ladders/silent-service"));
});

test("search_bots: substring match on name and handle", async () => {
  routes.set("https://api.battle.training/api/ladder", LADDER_BOARD);
  const byName = await runTool("search_bots", { query: "ALPHA" });
  assert.equal(byName.match_count, 1);
  assert.equal(byName.matches[0].bot, "alpha-bot");
  const byHandle = await runTool("search_bots", { query: "alice", limit: 10 });
  assert.equal(byHandle.match_count, 2); // alpha-bot (alice) and gamma-9 (alice)
  const none = await runTool("search_bots", { query: "zzz-no-such-bot" });
  assert.equal(none.match_count, 0);
  assert.deepEqual(none.matches, []);
});

test("get_bot: returns profile from /api/bots/{name}", async () => {
  routes.set("https://api.battle.training/api/bots/alpha-bot", BOT_PROFILE);
  const data = await runTool("get_bot", { name: "alpha-bot" });
  assert.equal(data.name, "alpha-bot");
  assert.equal(data.honours[0].place, 1);
});

test("list_bot_versions: versions with health, sliced by limit", async () => {
  routes.set("https://api.battle.training/api/bots/alpha-bot", BOT_PROFILE);
  const all = await runTool("list_bot_versions", { name: "alpha-bot" });
  assert.equal(all.total_versions, 2);
  assert.equal(all.versions[0].label, "v2");
  assert.equal(all.versions[0].active, true);
  const top = await runTool("list_bot_versions", { name: "alpha-bot", limit: 1 });
  assert.equal(top.versions.length, 1);
});

test("list_matches: filters forwarded as query params", async () => {
  routes.set("https://api.battle.training/api/matches", { matches: [MATCH], next_before: 100 });
  const data = await runTool("list_matches", { bot: "alpha-bot", ladder: "public", limit: 5, before: 100 });
  assert.equal(data.matches[0].id, "m_1");
  assert.equal(data.next_before, 100);
  const u = new URL(calls[0].url);
  assert.equal(u.pathname, "/api/matches");
  assert.equal(u.searchParams.get("bot"), "alpha-bot");
  assert.equal(u.searchParams.get("ladder"), "public");
  assert.equal(u.searchParams.get("limit"), "5");
  assert.equal(u.searchParams.get("before"), "100");
});

test("get_match: returns detail with per-side stats", async () => {
  routes.set("https://api.battle.training/api/matches/m_1", MATCH);
  const data = await runTool("get_match", { id: "m_1" });
  assert.equal(data.id, "m_1");
  assert.equal(data.stats[0].damageDealt, 900);
  assert.equal(data.winner, 0);
});

test("create_bot: without key, clear error and no request", async () => {
  routes.set("https://api.battle.training/api/bots", { bot_id: "b1", name: "mybot" }, 201);
  await assert.rejects(runTool("create_bot", { name: "mybot" }), /BATTLE_TRAINING_API_KEY/);
  assert.equal(calls.length, 0);
});

test("create_bot: with key, POSTs to /api/bots with Bearer auth", async () => {
  process.env.BATTLE_TRAINING_API_KEY = "test-key-123";
  routes.set("https://api.battle.training/api/bots", { bot_id: "b1", name: "mybot", agent: "claude-code" }, 201);
  const data = await runTool("create_bot", { name: "mybot", agent: "claude-code" });
  assert.equal(data.bot_id, "b1");
  assert.equal(calls[0].method, "POST");
  assert.equal(calls[0].headers.Authorization, "Bearer test-key-123");
  assert.equal(JSON.parse(calls[0].body).agent, "claude-code");
});

test("upload_version: with key, posts label/source to /api/bots/{bot}/versions", async () => {
  process.env.BATTLE_TRAINING_API_KEY = "test-key-123";
  routes.set("https://api.battle.training/api/bots/alpha-bot/versions", {
    version_id: "ver_9",
    label: "v3",
    active: true,
    smoke: { stage: "match", failures: 0 },
  }, 201);
  const data = await runTool("upload_version", { bot: "alpha-bot", label: "v3", source: "globalThis.controller = {};" });
  assert.equal(data.version_id, "ver_9");
  assert.equal(calls[0].method, "POST");
  assert.equal(calls[0].url, "https://api.battle.training/api/bots/alpha-bot/versions");
  const sent = JSON.parse(calls[0].body);
  assert.equal(sent.label, "v3");
  assert.ok(sent.source.includes("globalThis.controller"));
});

// ---- error paths ----

test("get_bot: 404 from the API surfaces as BattleTrainingError with status", async () => {
  routes.set("https://api.battle.training/api/bots/ghost", { error: "not_found", see: "/api" }, 404);
  await assert.rejects(runTool("get_bot", { name: "ghost" }), (e) => {
    assert.ok(e instanceof BattleTrainingError);
    assert.equal(e.status, 404);
    assert.match(e.message, /not_found/);
    return true;
  });
});

test("list_ladders: 500 from the API carries the status through", async () => {
  routes.set("https://api.battle.training/api/ladders", { error: "internal" }, 500);
  await assert.rejects(runTool("list_ladders"), (e) => {
    assert.ok(e instanceof BattleTrainingError);
    assert.equal(e.status, 500);
    assert.match(e.message, /internal/);
    return true;
  });
});

test("network failure becomes a BattleTrainingError with status 0", async () => {
  const broken = async () => {
    throw new TypeError("fetch failed: ECONNREFUSED");
  };
  await assert.rejects(toolByName("get_status").run({ __fetch: broken }), (e) => {
    assert.ok(e instanceof BattleTrainingError);
    assert.equal(e.status, 0);
    assert.match(e.hint, /fetch failed/);
    return true;
  });
});
