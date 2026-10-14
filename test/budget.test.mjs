// Byte budget (npm test): Claude Code truncates the server instructions and
// each tool description at 2KB, measured in UTF-8 bytes. Needs no Portal.
import { before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const SERVER = fileURLToPath(new URL("../dist/index.js", import.meta.url));
const LIMIT = 2048;

// tools/list as the server answers it, with raw writes off or on.
async function listTools(rawWrites) {
  const child = spawn("node", [SERVER], {
    env: { ...process.env, RELICA_API_TOKEN: "unused", RELICA_MCP_RAW_WRITES: rawWrites ? "1" : "" },
    stdio: ["pipe", "pipe", "ignore"],
  });
  const answers = new Map();
  let buffer = "";
  const done = new Promise((resolve) => {
    child.stdout.on("data", (chunk) => {
      buffer += chunk;
      let newline;
      while ((newline = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (!line) continue;
        const message = JSON.parse(line);
        answers.set(message.id, message.result);
        if (answers.size === 2) resolve();
      }
    });
  });
  const send = (id, method, params) =>
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  send(1, "initialize", {
    protocolVersion: "2024-11-05",
    capabilities: {},
    clientInfo: { name: "relica-mcp-budget-test", version: "0" },
  });
  send(2, "tools/list", {});
  try {
    await done;
  } finally {
    child.kill();
  }
  return { init: answers.get(1), tools: answers.get(2).tools };
}

const RAW = ["relate_fact", "unrelate_fact", "submit_fact_batch", "scaffold_model", "persist_model", "delete_entity", "delete_fact"];

describe("byte budget", () => {
  let off;
  let on;

  before(async () => {
    off = await listTools(false);
    on = await listTools(true);
  });

  it("keeps the instructions under 2KB", () => {
    const bytes = Buffer.byteLength(off.init.instructions, "utf8");
    assert.ok(bytes < LIMIT, `instructions are ${bytes} bytes`);
  });

  it("keeps every tool description under 2KB, raw writes included", () => {
    const over = on.tools
      .map((tool) => [tool.name, Buffer.byteLength(tool.description, "utf8")])
      .filter(([, bytes]) => bytes >= LIMIT);
    assert.deepEqual(over, []);
  });
});

describe("raw writes", () => {
  let off;
  let on;

  before(async () => {
    off = await listTools(false);
    on = await listTools(true);
  });

  it("are listed only with RELICA_MCP_RAW_WRITES=1", () => {
    const names = (list) => list.tools.map((tool) => tool.name);
    for (const name of RAW) {
      assert.ok(!names(off).includes(name), `${name} is hidden`);
      assert.ok(names(on).includes(name), `${name} is listed`);
    }
    assert.equal(on.tools.length - off.tools.length, RAW.length);
  });

  it("leave the method-authoring tools listed: they go through Archivist's checks", () => {
    const names = off.tools.map((tool) => tool.name);
    for (const name of ["preview_method", "define_method", "update_method", "remove_method"]) {
      assert.ok(names.includes(name), `${name} is listed`);
    }
  });

  it("aren't named by any tool listed without them", () => {
    const mentions = off.tools
      .filter((tool) => RAW.some((name) => tool.description.includes(name)))
      .map((tool) => tool.name);
    assert.deepEqual(mentions, []);
  });
});
