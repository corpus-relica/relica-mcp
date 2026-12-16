// UIDs are text (systema-relica-public#36). Needs no Portal.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  compareUids,
  isUid,
  pathUid,
  requireUid,
  uidArgError,
  uidListSchema,
  uidSchema,
  UID_PATTERN,
} from "../dist/uid.js";

const { cases } = JSON.parse(
  readFileSync(new URL("./fixtures/uid-edge-cases.json", import.meta.url), "utf8")
);

describe("isUid", () => {
  it("answers as @relica/types does on every edge case", () => {
    const wrong = cases.filter((c) => isUid(c.uid) !== c.isUid).map((c) => c.uid);
    assert.deepEqual(wrong, []);
  });

  it("refuses numbers, whatever they hold", () => {
    for (const value of [730044, 0, 3.4, null, undefined, ["730044"]]) {
      assert.equal(isUid(value), false, JSON.stringify(value));
    }
  });

  it("UID_PATTERN agrees with isUid, except the digit UIDs' size limit", () => {
    const pattern = new RegExp(UID_PATTERN);
    const wrong = cases
      .filter((c) => c.uid !== "9007199254740992")
      .filter((c) => pattern.test(c.uid) !== c.isUid)
      .map((c) => c.uid);
    assert.deepEqual(wrong, []);
  });
});

describe("pathUid", () => {
  it("encodes a # number, so it isn't read as a fragment", () => {
    assert.equal(pathUid("#34E-1"), "%2334E-1");
    assert.equal(pathUid("#-5E-1"), "%23-5E-1");
    assert.equal(pathUid("730044"), "730044");
  });
});

describe("compareUids", () => {
  it("puts digit UIDs first, by size, then # numbers", () => {
    const sorted = ["#5", "1000000000", "730000", "#34E-1", "99"].sort(compareUids);
    assert.deepEqual(sorted, ["99", "730000", "1000000000", "#5", "#34E-1"]);
  });
});

describe("requireUid", () => {
  it("passes a UID through as written", () => {
    assert.equal(requireUid("#340E-2", "uid"), "#340E-2");
  });

  it("refuses a number, saying to send it in quotes", () => {
    assert.throws(() => requireUid(730044, "uid"), /uid must be text, not a number: send "730044" in quotes/);
  });

  it("refuses text that isn't a UID", () => {
    assert.throws(() => requireUid("#3.4", "uid"), /uid must be a UID; got "#3\.4"/);
  });
});

describe("uidArgError", () => {
  const schema = {
    type: "object",
    properties: {
      uid: uidSchema("Entity UID"),
      uids: uidListSchema("Entities"),
      limit: { type: "integer" },
      facts: {
        type: "array",
        items: { type: "object", properties: { lh_object_uid: uidSchema("Left") } },
      },
    },
  };

  it("accepts UIDs and leaves other arguments alone", () => {
    const args = { uid: "#34E-1", uids: ["730044"], limit: 5, facts: [{ lh_object_uid: "1" }] };
    assert.equal(uidArgError(schema, args), undefined);
  });

  it("accepts a missing optional UID", () => {
    assert.equal(uidArgError(schema, { limit: 5 }), undefined);
  });

  it("names the argument that holds a number", () => {
    assert.match(uidArgError(schema, { uid: 730044 }), /^uid must be text, not a number/);
    assert.match(uidArgError(schema, { uids: ["1", 2] }), /^uids\[1\] must be text/);
    assert.match(uidArgError(schema, { facts: [{ lh_object_uid: 5 }] }), /^facts\[0\]\.lh_object_uid must be text/);
  });
});
