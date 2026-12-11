// UIDs are text in every tool and every path (systema-relica-public#36).
// Needs no Portal: the checks run before any HTTP call.
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { UID_PATTERN } from "../dist/uid.js";

const SRC = new URL("../src/", import.meta.url);

describe("paths", () => {
  it("encode every value they interpolate with pathUid", () => {
    // A template literal for a request path: `/...${x}...`. A bare # in x
    // would start the URL's fragment and cut the UID off.
    const bad = [];
    for (const file of readdirSync(SRC).filter((f) => f.endsWith(".ts"))) {
      const text = readFileSync(new URL(file, SRC), "utf8");
      for (const [template] of text.matchAll(/`\/[^`]*`/g)) {
        for (const [, expr] of template.matchAll(/\$\{([^}]*)\}/g)) {
          if (!/^pathUid\(.*\)$/.test(expr.trim())) bad.push(`${file}: ${template}`);
        }
      }
    }
    assert.deepEqual(bad, []);
  });
});

// A param that holds a UID by its name. get_environment's uid is an
// environment id (a UUID); userId is a user, not a graph UID.
const UID_NAME = /(^uids?$|Uid$|_uid$|^uid[12]$|^individualsOf$|^valuesOf$)/;
const NOT_A_GRAPH_UID = new Set(["get_environment.uid"]);

function uidProps(schema, path, into) {
  for (const [key, sub] of Object.entries(schema.properties ?? {})) {
    const at = `${path}.${key}`;
    if (UID_NAME.test(key)) into.push([at, sub]);
    uidProps(sub, at, into);
    if (sub.items) uidProps(sub.items, `${at}[]`, into);
  }
  return into;
}

describe("tools", () => {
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
  let tools;

  before(async () => {
    child = spawn("node", [SERVER], {
      env: { ...process.env, RELICA_API_TOKEN: "unused", RELICA_BASE_URL: "http://127.0.0.1:9", RELICA_MCP_RAW_WRITES: "1" },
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
      clientInfo: { name: "relica-mcp-uid-args-test", version: "0" },
    });
    tools = (await send("tools/list", {})).result.tools;
  });

  after(() => child.kill());

  it("declare every UID param as text with the UID pattern", () => {
    const wrong = [];
    for (const tool of tools) {
      for (const [at, sub] of uidProps(tool.inputSchema, tool.name, [])) {
        if (NOT_A_GRAPH_UID.has(at)) continue;
        const schema = sub.type === "array" ? sub.items : sub;
        if (schema?.type !== "string" || schema.pattern !== UID_PATTERN) wrong.push(at);
      }
    }
    assert.deepEqual(wrong, []);
  });

  it("take a script step's target as text", () => {
    const steps = tools.find((t) => t.name === "dry_run_script").inputSchema.properties.steps;
    assert.equal(steps.items.properties.target.type, "string");
  });

  it("refuse a UID sent as a number, saying to send it in quotes", async () => {
    const answer = await call("get_model", { uid: 730044 });
    assert.equal(answer.isError, true);
    assert.match(answer.text, /uid must be text, not a number: send "730044" in quotes/);
  });

  it("refuse a number inside a list or a nested fact", async () => {
    const list = await call("resolve_entities", { uids: ["730044", 193671] });
    assert.match(list.text, /uids\[1\] must be text, not a number/);
    const nested = await call("submit_fact_batch", {
      facts: [{ lh_object_uid: "1", rel_type_uid: 1146, rh_object_uid: "730044" }],
    });
    assert.match(nested.text, /facts\[0\]\.rel_type_uid must be text, not a number/);
  });

  it("refuse text that isn't a UID", async () => {
    const answer = await call("search_by_uid", { uid: "#3.4" });
    assert.match(answer.text, /uid must be a UID; got "#3\.4"/);
  });
});
