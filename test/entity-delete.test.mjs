// Unit tests for src/entity-delete.ts (run against the build: npm test).
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { REPORT_FACTS, deleteReport, deleteUids, nothingToDelete } from "../dist/entity-delete.js";

const fact = (fact_uid, lh, rel, rh, extra = {}) => ({
  fact_uid,
  lh_object_uid: lh,
  rel_type_uid: rel,
  rh_object_uid: rh,
  ...extra,
});

describe("deleteUids", () => {
  it("takes a non-empty array of UIDs, each once", () => {
    assert.deepEqual(deleteUids(["5", "7", "5", "#34E-1"]), ["5", "7", "#34E-1"]);
  });

  it("refuses anything else", () => {
    for (const uids of [undefined, [], "5", [5], ["0"], ["1.5"], ["-3"]]) {
      assert.throws(() => deleteUids(uids), /uids/, JSON.stringify(uids));
    }
  });

  it("says to send a number UID in quotes", () => {
    assert.throws(() => deleteUids(["5", 7]), /uids\[1\] must be text, not a number: send "7" in quotes/);
  });
});

describe("deleteReport", () => {
  const gizmo = { lh_object_name: "gizmo", rel_type_name: "is a specialization of", rh_object_name: "physical object" };
  const own = fact("30", "100", "1146", "730044", { ...gizmo, collection_uid: "9" });
  const sub = fact("20", "101", "1146", "100", { lh_object_name: "mini gizmo", rh_object_name: "gizmo" });
  const mine = fact("100000", "102", "1225", "100", { lh_object_name: "my gizmo", rh_object_name: "gizmo" });

  it("splits its own facts from those pointing at it, once each, by fact UID", () => {
    const report = deleteReport("100", [[mine], [own], [sub, mine]]);
    assert.equal(report.uid, "100");
    assert.equal(report.name, "gizmo");
    assert.equal(report.factCount, 3);
    assert.deepEqual(report.own, {
      count: 1,
      facts: [{ fact_uid: "30", lh: "100 gizmo", rel: "1146 is a specialization of", rh: "730044 physical object", collection_uid: "9" }],
    });
    // In UID order, not as text ("100000" sorts before "20" as text).
    assert.deepEqual(report.pointing.facts.map((f) => f.fact_uid), ["20", "100000"]);
  });

  it("takes the name from a fact pointing at it when it has none of its own", () => {
    assert.equal(deleteReport("100", [[sub]]).name, "gizmo");
    assert.equal("name" in deleteReport("100", [[]]), false);
  });

  it("lists at most REPORT_FACTS facts per section but counts them all", () => {
    const many = Array.from({ length: REPORT_FACTS + 5 }, (_, i) => fact(String(i + 1), String(200 + i), "1225", "100"));
    const report = deleteReport("100", [many]);
    assert.equal(report.pointing.count, REPORT_FACTS + 5);
    assert.equal(report.pointing.facts.length, REPORT_FACTS);
  });
});

describe("nothingToDelete", () => {
  it("is null when every UID has visible facts", () => {
    assert.equal(nothingToDelete([{ uid: "1", factCount: 2 }]), null);
  });

  it("names the UIDs nothing visible mentions", () => {
    const message = nothingToDelete([{ uid: "1", factCount: 2 }, { uid: "999", factCount: 0 }]);
    assert.match(message, /^Nothing deleted: no fact you can see mentions 999, so it doesn't exist or isn't visible to you\./);
  });
});
