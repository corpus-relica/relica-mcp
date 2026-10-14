// Unit tests for src/raw-writes.ts (run against the build: npm test).
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  RAW_WRITE_TOOLS,
  isRawWrite,
  rawWriteRefusal,
  rawWritesEnabled,
  visibleTools,
} from "../dist/raw-writes.js";

describe("raw writes", () => {
  it("are the seven tools that skip the checks", () => {
    assert.deepEqual(
      [...RAW_WRITE_TOOLS].sort(),
      ["delete_entity", "delete_fact", "persist_model", "relate_fact", "scaffold_model", "submit_fact_batch", "unrelate_fact"]
    );
    assert.equal(isRawWrite("submit_model"), false);
    assert.equal(isRawWrite("commit_script"), false);
    assert.equal(isRawWrite("toString"), false);
  });

  it("are on only with RELICA_MCP_RAW_WRITES=1 or true", () => {
    for (const value of ["1", "true", "TRUE", " 1 "]) {
      assert.equal(rawWritesEnabled({ RELICA_MCP_RAW_WRITES: value }), true, value);
    }
    for (const value of [undefined, "", "0", "false", "yes"]) {
      assert.equal(rawWritesEnabled({ RELICA_MCP_RAW_WRITES: value }), false, String(value));
    }
  });

  it("are left out of the tool list unless on", () => {
    const tools = ["search_text", "relate_fact", "submit_model", "persist_model"].map((name) => ({ name }));
    assert.deepEqual(visibleTools(tools, false).map((t) => t.name), ["search_text", "submit_model"]);
    assert.equal(visibleTools(tools, true), tools);
  });

  it("are refused naming the setting and the checked way", () => {
    for (const name of RAW_WRITE_TOOLS) {
      const message = rawWriteRefusal(name);
      assert.match(message, new RegExp(`^${name} is a raw write`));
      assert.match(message, /RELICA_MCP_RAW_WRITES=1/);
      assert.match(message, /submit_model|commit_script/);
    }
  });
});
