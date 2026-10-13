// Byte budget (npm test): Claude Code truncates the server instructions and
// each tool description at 2KB, measured in UTF-8 bytes. Needs no Portal.
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const SERVER = fileURLToPath(new URL("../dist/index.js", import.meta.url));
const LIMIT = 2048;

describe("byte budget", () => {
  let child;
  let init;
  let list;

  before(async () => {
    child = spawn("node", [SERVER], {
      env: { ...process.env, RELICA_API_TOKEN: "unused" },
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
    await done;
    init = answers.get(1);
    list = answers.get(2);
  });
  after(() => child?.kill());

  it("keeps the instructions under 2KB", () => {
    const bytes = Buffer.byteLength(init.instructions, "utf8");
    assert.ok(bytes < LIMIT, `instructions are ${bytes} bytes`);
  });

  it("keeps every tool description under 2KB", () => {
    const over = list.tools
      .map((tool) => [tool.name, Buffer.byteLength(tool.description, "utf8")])
      .filter(([, bytes]) => bytes >= LIMIT);
    assert.deepEqual(over, []);
  });
});
