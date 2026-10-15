// Tests for src/tool-args.ts, and the check over stdio (run against the build: npm test; no Portal).
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { TOOL_REFUSES, unknownArgError } from "../dist/tool-args.js";

const tool = (name, ...props) => ({
  name,
  inputSchema: { type: "object", properties: Object.fromEntries(props.map((p) => [p, { type: "string" }])) },
});
const search = tool("search_text", "searchTerm", "limit", "kindUID");

describe("unknownArgError", () => {
  it("names an unknown arg and suggests the one differing only in case", () => {
    assert.equal(
      unknownArgError(search, { searchTerm: "executive", kindUid: 160170 }),
      "unknown param kindUid for search_text; did you mean kindUID?"
    );
  });

  it("lists the params when nothing matches, whatever the value", () => {
    for (const value of [1, null, "x"]) {
      assert.equal(
        unknownArgError(search, { searchTerm: "car", kind: value }),
        "unknown param kind for search_text; it takes searchTerm, limit, kindUID"
      );
    }
  });

  it("names every unknown arg", () => {
    assert.equal(
      unknownArgError(search, { kinduid: 1, colour: "blue" }),
      "unknown params kinduid (did you mean kindUID?), colour for search_text; it takes searchTerm, limit, kindUID"
    );
  });

  it("refuses any arg to a tool that takes none", () => {
    assert.equal(
      unknownArgError(tool("health_check"), { verbose: true }),
      "unknown param verbose for health_check; it takes no params"
    );
    assert.equal(unknownArgError({ name: "health_check", inputSchema: { type: "object" } }, {}), undefined);
  });

  it("passes known args and no args", () => {
    assert.equal(unknownArgError(search, { searchTerm: "car", kindUID: 730044 }), undefined);
    for (const args of [undefined, null, {}]) {
      assert.equal(unknownArgError(search, args), undefined, String(args));
    }
  });

  it("lets through the keys a method tool refuses with its own message", () => {
    assert.deepEqual([...TOOL_REFUSES.update_method], ["name", "kindUid", "isStatic"]);
    const update = tool("update_method", "methodUid", "dsl", "key");
    assert.equal(unknownArgError(update, { methodUid: 1, name: "x", kindUid: 2, isStatic: true }), undefined);
    assert.match(unknownArgError(update, { methodUid: 1, nmae: "x" }), /^unknown param nmae for update_method/);
    assert.equal(unknownArgError(tool("define_method", "name", "kindUid"), { methodUid: 1 }), undefined);
    assert.match(unknownArgError(tool("preview_method", "action"), { methodUId: 1 }), /^unknown param methodUId/);
  });
});

// The check runs before any HTTP call, so the server needs no Portal here.
describe("tools/call with an unknown arg", () => {
  const SERVER = fileURLToPath(new URL("../dist/index.js", import.meta.url));
  let child;
  const pending = new Map();
  let nextId = 1;
  const send = (method, params) =>
    new Promise((resolve) => {
      const id = nextId++;
      pending.set(id, resolve);
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });
  const call = async (name, args) => {
    const { result } = await send("tools/call", { name, arguments: args });
    return { isError: result.isError === true, text: result.content[0].text };
  };

  before(async () => {
    child = spawn("node", [SERVER], {
      env: { ...process.env, RELICA_API_TOKEN: "unused", RELICA_BASE_URL: "http://127.0.0.1:9", RELICA_MCP_RAW_WRITES: "" },
      stdio: ["pipe", "pipe", "ignore"],
    });
    let buffer = "";
    child.stdout.on("data", (chunk) => {
      buffer += chunk;
      let newline;
      while ((newline = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (!line) continue;
        const message = JSON.parse(line);
        pending.get(message.id)?.(message);
        pending.delete(message.id);
      }
    });
    await send("initialize", {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "relica-mcp-tool-args-test", version: "0" },
    });
  });

  after(() => child.kill());

  it("refuses search_text's old kindUID, suggesting kindUid", async () => {
    const answer = await call("search_text", { searchTerm: "executive", kindUID: 160170 });
    assert.equal(answer.isError, true);
    assert.match(answer.text, /unknown param kindUID for search_text; did you mean kindUid\?/);
  });

  it("refuses an arg to a tool that takes none", async () => {
    const answer = await call("health_check", { verbose: true });
    assert.equal(answer.isError, true);
    assert.match(answer.text, /unknown param verbose for health_check; it takes no params/);
  });

  it("refuses a raw write as off before looking at its args", async () => {
    const answer = await call("delete_fact", { factUID: 1 });
    assert.equal(answer.isError, true);
    assert.match(answer.text, /RELICA_MCP_RAW_WRITES/);
  });
});
