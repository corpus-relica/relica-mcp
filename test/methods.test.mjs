// Unit tests for src/methods.ts (run against the build: npm test).
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildScriptBody, buildCommitBody, MAX_SCRIPT_STEPS } from "../dist/methods.js";

const step = { let: "a", target: 730044, method: "create", args: { name: "x" } };

describe("buildScriptBody", () => {
  it("passes the steps on as given", () => {
    const steps = [step, { target: "$a", method: "getName" }];
    assert.deepEqual(buildScriptBody(steps), { steps });
  });

  it("adds collectionUid when given", () => {
    assert.deepEqual(buildScriptBody([step], "1049"), { steps: [step], collectionUid: "1049" });
    assert.deepEqual(buildScriptBody([step], null), { steps: [step] });
  });

  it("refuses a missing, empty or non-array steps", () => {
    for (const steps of [undefined, null, [], {}, "create"]) {
      assert.throws(() => buildScriptBody(steps), /non-empty array/, JSON.stringify(steps));
    }
  });

  it(`refuses more than ${MAX_SCRIPT_STEPS} steps`, () => {
    assert.equal(MAX_SCRIPT_STEPS, 500);
    buildScriptBody(Array(MAX_SCRIPT_STEPS).fill(step));
    assert.throws(
      () => buildScriptBody(Array(MAX_SCRIPT_STEPS + 1).fill(step)),
      /at most 500 steps; this one has 501/
    );
  });

  it("refuses a collectionUid that isn't a UID, a number included", () => {
    for (const uid of [1049, "0", "-1", "1.5"]) {
      assert.throws(() => buildScriptBody([step], uid), /collectionUid/, JSON.stringify(uid));
    }
  });
});

describe("buildCommitBody", () => {
  it("adds the key", () => {
    assert.deepEqual(buildCommitBody([step], "1049", "k1"), {
      steps: [step],
      collectionUid: "1049",
      key: "k1",
    });
    assert.deepEqual(buildCommitBody([step], undefined, "k1"), { steps: [step], key: "k1" });
  });

  it("refuses a missing or empty key", () => {
    for (const key of [undefined, "", 42]) {
      assert.throws(() => buildCommitBody([step], undefined, key), /key is required/);
    }
  });

  it("checks the steps as the dry run does", () => {
    assert.throws(() => buildCommitBody([], undefined, "k1"), /non-empty array/);
  });
});
