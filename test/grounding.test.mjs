// Unit tests for src/grounding.ts (run against the build: npm test).
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { definingRelations, ungroundingRefusal } from "../dist/grounding.js";

const fact = (fact_uid, lh, rel, rh, extra = {}) => ({
  fact_uid,
  lh_object_uid: lh,
  rel_type_uid: rel,
  rh_object_uid: rh,
  ...extra,
});

describe("definingRelations", () => {
  it("is the roots plus each cone fact's LH", () => {
    const relations = definingRelations([
      [fact(1, 1726, 1146, 1146)],
      [fact(2, 5020, 1146, 1225), fact(3, 1284, 1146, 1225)],
    ]);
    assert.deepEqual([...relations].sort((a, b) => a - b), [1146, 1225, 1284, 1726, 5020]);
  });
});

describe("ungroundingRefusal", () => {
  const relations = new Set([1146, 1225, 1726]);
  const car = fact(10, 500, 1225, 40, { lh_object_name: "Bianca", rel_type_name: "is classified as a", rh_object_name: "car" });

  it("refuses the last defining fact, naming it and the way out", () => {
    const message = ungroundingRefusal({ lh_object_uid: 500, rel_type_uid: 1225, rh_object_uid: 40 }, relations, [car]);
    assert.match(message, /"Bianca is classified as a car" \(500 1225 40\) is the last fact you can see that defines Bianca/);
    assert.match(message, /reclassify/);
    assert.match(message, /confirmUngrounding: true/);
  });

  it("allows it when another defining fact remains, of any defining relation", () => {
    const other = fact(11, 500, 1726, 41);
    assert.equal(ungroundingRefusal({ lh_object_uid: 500, rel_type_uid: 1225, rh_object_uid: 40 }, relations, [car, other]), null);
  });

  it("ignores relations that don't define", () => {
    assert.equal(ungroundingRefusal({ lh_object_uid: 500, rel_type_uid: 1727, rh_object_uid: 40 }, relations, [car]), null);
  });

  it("leaves a triple that matches nothing to Portal", () => {
    assert.equal(ungroundingRefusal({ lh_object_uid: 500, rel_type_uid: 1225, rh_object_uid: 99 }, relations, [car]), null);
  });

  it("counts only the LH's own facts, and compares UIDs given as strings", () => {
    const elsewhere = fact(12, 600, 1225, 40);
    const asStrings = { ...car, lh_object_uid: "500", rel_type_uid: "1225", rh_object_uid: "40" };
    assert.notEqual(ungroundingRefusal({ lh_object_uid: 500, rel_type_uid: 1225, rh_object_uid: 40 }, relations, [asStrings, elsewhere]), null);
  });
});
