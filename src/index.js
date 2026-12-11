#!/usr/bin/env node
// battle-training-mcp — a stdio MCP server for the battle.training arena
// (https://battle.training). Wraps the public API of https://api.battle.training
// as MCP tools. Read tools are public; write tools need BATTLE_TRAINING_API_KEY.

import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { tools } from "./tools.js";
import { BattleTrainingError, KEY_REQUIRED_MESSAGE } from "./client.js";

const SERVER_NAME = "battle-training-mcp";
const SERVER_VERSION = "1.0.0";

function formatResult(data) {
  if (data === null || data === undefined) return { content: [{ type: "text", text: "(empty response)" }] };
  return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
}

function formatError(err) {
  if (err instanceof BattleTrainingError) {
    let text = "battle.training API error [HTTP " + err.status + "]: " + err.message;
    if (err.hint) text += "\nhint: " + err.hint;
    return { content: [{ type: "text", text }], isError: true };
  }
  if (err && err.code === "API_KEY_REQUIRED") {
    return { content: [{ type: "text", text: KEY_REQUIRED_MESSAGE }], isError: true };
  }
  return { content: [{ type: "text", text: "battle-training-mcp error: " + (err && err.message ? err.message : String(err)) }], isError: true };
}

export async function createServer() {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION }, {
    instructions:
      "Tools over the public battle.training arena API (RTS bots ranked 24/7). " +
      "Start with get_status or list_ladders, then get_ladder, search_bots, get_bot, " +
      "list_bot_versions, list_matches and get_match. create_bot and upload_version " +
      "require the BATTLE_TRAINING_API_KEY environment variable.",
  });

  for (const t of tools) {
    server.registerTool(
      t.name,
      {
        title: t.name,
        description: t.description,
        inputSchema: t.inputSchema,
        annotations: { readOnlyHint: t.readOnly, openWorldHint: true },
      },
      async (args) => {
        try {
          const data = await t.run({ ...args });
          return formatResult(data);
        } catch (err) {
          return formatError(err);
        }
      }
    );
  }
  return server;
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const server = await createServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(SERVER_NAME + " v" + SERVER_VERSION + " ready on stdio (battle.training integration)");
}
