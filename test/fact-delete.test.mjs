// Unit tests for src/fact-delete.ts (run against the build: npm test).
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { factUid, unrelateAnswer } from "../dist/fact-delete.js";

describe("delete_fact", () => {
  it("takes one positive integer fact UID", () => {
    assert.equal(factUid(42), 42);
    for (const bad of [undefined, null, 0, -1, 1.5, "42", [42]]) {
      assert.throws(() => factUid(bad), /fact_uid must be a positive integer/, JSON.stringify(bad));
    }
  });
});

describe("unrelate_fact's answer", () => {
  it("passes a deleted fact through", () => {
    const body = { success: true, fact_uid: 7, message: "Successfully deleted fact 7" };
    assert.equal(unrelateAnswer(body), body);
  });

  it("answers several matches as data, so the agent can pick one", () => {
    const body = {
      success: false,
      message: "2 facts match (5, 1981, 5); delete the one you mean by its fact UID: 11 (a), 12 (b)",
      matches: [
        { fact_uid: 11, lh_object_name: "a", rel_type_name: "is a synonym of", rh_object_name: "thing" },
        { fact_uid: 12, lh_object_name: "b", rel_type_name: "is a synonym of", rh_object_name: "thing" },
      ],
    };
    assert.equal(unrelateAnswer(body), body);
  });

  it("throws Archivist's refusal", () => {
    const error = '"wheel" would be left without a supertype or classification. Add its new one first, or delete the whole thing.';
    assert.throws(() => unrelateAnswer({ success: false, error }), { message: error });
  });

  it("throws the message when no fact has the triple", () => {
    const message = "No fact found with triple (1, 1225, 2)";
    assert.throws(() => unrelateAnswer({ success: false, message }), { message });
  });
});
