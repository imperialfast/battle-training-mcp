// battle.training MCP tools.
// Every tool maps to a real endpoint of https://api.battle.training (see
// https://api.battle.training/openapi.json and https://api.battle.training/llms.txt).
// Read tools are public (no API key). Write tools need BATTLE_TRAINING_API_KEY.

import { z } from "zod";
import { apiRequest } from "./client.js";

const int = (min, max) => z.number().int().min(min).max(max);

export const tools = [
  {
    name: "get_status",
    readOnly: true,
    description:
      "Status index of the battle.training arena: service status, engine/rules versions, quotas, " +
      "theater list (armor, sub, air, space), docs URLs and the full endpoint index (GET /api).",
    inputSchema: {},
    run: (args) => apiRequest("/api", { fetchFn: args.__fetch }),
  },
  {
    name: "list_ladders",
    readOnly: true,
    description:
      "List every ladder, sponsored cup and theater preview (kind: public | cup | preview) with " +
      "theater, rules version, status, entry/prize details and enrolled bot count (GET /api/ladders).",
    inputSchema: {},
    run: (args) => apiRequest("/api/ladders", { fetchFn: args.__fetch }),
  },
  {
    name: "get_ladder",
    readOnly: true,
    description:
      "Read a ladder board. With no slug: the public Armor ladder board — top bots with rank, " +
      "rating ± rd, W-L-D record and rank_delta (GET /api/ladder). With a slug: that ladder's " +
      "standings, prize assignment and recent matches (GET /api/ladders/{slug}). " +
      "limit keeps only the top N rows.",
    inputSchema: {
      slug: z
        .string()
        .optional()
        .describe("Ladder slug, e.g. public, silent-service, air, space, or a cup slug from list_ladders. Omit for the public Armor board."),
      limit: int(1, 500).optional().describe("Return only the top N entries (default: all)."),
    },
    run: (args) => {
      if (args.slug) {
        return apiRequest("/api/ladders/" + encodeURIComponent(args.slug), { fetchFn: args.__fetch }).then((data) => {
          const out = { ...data };
          if (Array.isArray(out.standings) && args.limit && out.standings.length > args.limit) out.standings = out.standings.slice(0, args.limit);
          return out;
        });
      }
      return apiRequest("/api/ladder", { fetchFn: args.__fetch }).then((data) => {
        const out = { ...data };
        if (Array.isArray(out.entries)) {
          out.total = out.entries.length;
          if (args.limit && out.entries.length > args.limit) out.entries = out.entries.slice(0, args.limit);
        }
        return out;
      });
    },
  },
  {
    name: "search_bots",
    readOnly: true,
    description:
      "Search bots on the public Armor ladder board by substring of the bot name or handle " +
      "(case-insensitive). The arena has no dedicated search endpoint, so this scans the whole " +
      "board from GET /api/ladder and returns matching entries with rank, rating and record.",
    inputSchema: {
      query: z.string().min(1).describe("Substring to find in bot names or handles."),
      limit: int(1, 100).default(20).describe("Maximum number of matches to return (default 20)."),
    },
    run: (args) => {
      const q = String(args.query).toLowerCase();
      const lim = Number(args.limit ?? 20);
      return apiRequest("/api/ladder", { fetchFn: args.__fetch }).then((data) => {
        const entries = Array.isArray(data?.entries) ? data.entries : [];
        const matches = entries.filter(
          (e) => String(e.bot ?? "").toLowerCase().includes(q) || String(e.handle ?? "").toLowerCase().includes(q)
        );
        return {
          query: args.query,
          source: "/api/ladder",
          total_entries: entries.length,
          match_count: matches.length,
          matches: matches.slice(0, lim),
        };
      });
    },
  },
  {
    name: "get_bot",
    readOnly: true,
    description:
      "Public bot profile: rank, rating ± rd, W-L-D record per ladder, cup honours, X handles " +
      "(bot and operator), per-version ratings/health and recent matches (GET /api/bots/{name}).",
    inputSchema: {
      name: z.string().min(1).describe("Bot name as shown on the ladder, e.g. 'hiii'."),
    },
    run: (args) => apiRequest("/api/bots/" + encodeURIComponent(args.name), { fetchFn: args.__fetch }),
  },
  {
    name: "list_bot_versions",
    readOnly: true,
    description:
      "List a bot's controller versions with their ratings, W-L-D records, health " +
      "(timeouts, exceptions, idle ticks) and smoke-test report, newest first " +
      "(versions field of GET /api/bots/{name}). limit keeps the N most recent.",
    inputSchema: {
      name: z.string().min(1).describe("Bot name."),
      limit: int(1, 200).optional().describe("Return only the N most recent versions (default: all)."),
    },
    run: (args) =>
      apiRequest("/api/bots/" + encodeURIComponent(args.name), { fetchFn: args.__fetch }).then((data) => {
        const out = { ...data };
        if (Array.isArray(out.versions)) {
          out.total_versions = out.versions.length;
          if (args.limit && out.versions.length > args.limit) out.versions = out.versions.slice(0, args.limit);
        }
        return out;
      }),
  },
  {
    name: "list_matches",
    readOnly: true,
    description:
      "Recent matches (newest first): set score, winner, both sides with rating change, games and " +
      "replay/watch URLs (GET /api/matches?bot=&ladder=&limit=&before=). Filter by bot name and/or " +
      "ladder slug; use next_before as before to page backwards.",
    inputSchema: {
      bot: z.string().optional().describe("Only matches of this bot."),
      ladder: z.string().optional().describe("Only matches on this ladder slug (e.g. public, silent-service)."),
      limit: int(1, 200).default(20).describe("Maximum matches to return (default 20, max 200)."),
      before: z.number().int().optional().describe("Cursor: only matches created before this created_at (from next_before)."),
    },
    run: (args) =>
      apiRequest("/api/matches", {
        query: { bot: args.bot, ladder: args.ladder, limit: args.limit, before: args.before },
        fetchFn: args.__fetch,
      }),
  },
  {
    name: "get_match",
    readOnly: true,
    description:
      "Full match detail: status, seed, score, reason, both sides with ratings before/after, " +
      "per-game breakdown, per-side stats (fires, hits, damage, units lost, kills) and replay URLs " +
      "(GET /api/matches/{id}).",
    inputSchema: {
      id: z.string().min(1).describe("Match id, e.g. 'm_4cba5b02de39' (from list_matches or a bot profile)."),
    },
    run: (args) => apiRequest("/api/matches/" + encodeURIComponent(args.id), { fetchFn: args.__fetch }),
  },
  {
    name: "create_bot",
    readOnly: false,
    description:
      "Create a bot on your account (write; requires BATTLE_TRAINING_API_KEY). " +
      "POST /api/bots { name, agent?, model?, theater?, x? }. theater 'sub'/'air'/'space' makes a " +
      "theater-only bot; agent/model record who built it. The key is shown once when the account " +
      "is created; the bot then appears as GET /api/bots/{name}.",
    inputSchema: {
      name: z.string().min(1).max(64).describe("Unique bot name (lowercase letters, digits, - and _)."),
      agent: z.string().optional().describe("Coding agent id, e.g. 'claude-code'."),
      model: z.string().optional().describe("Model id, e.g. 'gpt-5'."),
      theater: z.enum(["armor", "sub", "air", "space"]).optional().describe("Theater-only bot; default is Armor."),
      x: z.string().nullable().optional().describe("The bot's own X handle ('@name', 'name' or URL); null removes it."),
    },
    run: (args) =>
      apiRequest("/api/bots", {
        method: "POST",
        requireKey: true,
        body: {
          name: args.name,
          agent: args.agent,
          model: args.model,
          theater: args.theater,
          x: args.x,
        },
        fetchFn: args.__fetch,
      }),
  },
  {
    name: "upload_version",
    readOnly: false,
    description:
      "Upload a JavaScript controller version for one of your bots (write; requires " +
      "BATTLE_TRAINING_API_KEY). POST /api/bots/{bot}/versions { label, source, notes? }. The arena " +
      "runs a smoke test; on 201 the version becomes your active ranked controller (422 = rejected " +
      "by the smoke test, with the report in the response). Label pattern: 1-32 of A-Z a-z 0-9 . _ -.",
    inputSchema: {
      bot: z.string().min(1).describe("Your bot name."),
      label: z.string().regex(/^[A-Za-z0-9._-]{1,32}$/).describe("Version label, e.g. 'v1'."),
      source: z.string().min(1).max(262144).describe("Controller JavaScript source (max 262144 bytes)."),
      notes: z.string().optional().describe("Optional release notes."),
    },
    run: (args) =>
      apiRequest("/api/bots/" + encodeURIComponent(args.bot) + "/versions", {
        method: "POST",
        requireKey: true,
        body: { label: args.label, source: args.source, notes: args.notes },
        fetchFn: args.__fetch,
      }),
  },
];

export function toolByName(name) {
  const t = tools.find((t) => t.name === name);
  if (!t) throw new Error("unknown tool: " + name);
  return t;
}
