// Unit tests for src/modelling.ts (run against the build: npm test).
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildPreviewBody, buildSubmitBody, describeModelType, MODEL_TYPES } from "../dist/modelling.js";
import { MODELLING_SCHEMAS } from "../dist/modelling-schemas.js";

const meta = { collection: { uid: "1049", name: "demo" } };

describe("generated schemas", () => {
  it("cover the 18 form payloads", () => {
    assert.equal(MODEL_TYPES.length, 18);
    for (const type of ["binary-fact", "name", "kind-of-physical-object", "temporal-entity"]) {
      assert.ok(MODEL_TYPES.includes(type), type);
    }
  });

  it("tag each schema with its own modelType and require meta", () => {
    for (const type of MODEL_TYPES) {
      const { schema, description } = MODELLING_SCHEMAS[type];
      assert.equal(schema.properties.modelType.const, type);
      assert.ok(schema.required.includes("meta"), type);
      assert.ok(description.length > 0, `${type} has a description`);
    }
  });
});

describe("buildPreviewBody", () => {
  it("wraps the payload as model and tags it", () => {
    const payload = { thing: 1, relation: 1981, name: "R&D", language: 0, meta };
    assert.deepEqual(buildPreviewBody("name", payload), {
      model: { ...payload, modelType: "name" },
    });
  });

  it("accepts a payload already carrying the same tag", () => {
    const body = buildPreviewBody("date", { modelType: "date", date: "2026-10-05", meta });
    assert.equal(body.model.modelType, "date");
  });

  it("refuses a payload tagged with another modelType", () => {
    assert.throws(
      () => buildPreviewBody("name", { modelType: "date", meta }),
      /payload.modelType "date" doesn't match modelType "name"/
    );
  });

  it("refuses an unknown modelType, naming the known ones", () => {
    assert.throws(() => buildPreviewBody("kind", { meta }), /Unknown modelType "kind".*binary-fact/);
    assert.throws(() => buildPreviewBody(undefined, { meta }), /Unknown modelType/);
    assert.throws(() => buildPreviewBody("toString", { meta }), /Unknown modelType/);
  });

  it("refuses a payload that isn't an object", () => {
    for (const payload of [null, undefined, "x", [1]]) {
      assert.throws(() => buildPreviewBody("name", payload), /payload must be an object/);
    }
  });
});

describe("buildSubmitBody", () => {
  const payload = { thing: 1, relation: 1981, name: "R&D", language: 0, meta };

  it("is the preview body plus the preview's key", () => {
    assert.deepEqual(buildSubmitBody("name", payload, "k1"), {
      model: { ...payload, modelType: "name" },
      previewKey: "k1",
    });
  });

  it("refuses a missing or empty key", () => {
    for (const key of [undefined, null, "", 5]) {
      assert.throws(() => buildSubmitBody("name", payload, key), /previewKey is required/, JSON.stringify(key));
    }
  });

  it("checks the payload as the preview does", () => {
    assert.throws(() => buildSubmitBody("kind", payload, "k1"), /Unknown modelType/);
    assert.throws(() => buildSubmitBody("name", null, "k1"), /payload must be an object/);
  });
});

describe("describeModelType", () => {
  it("lists every type with a one-line summary when no type is given", () => {
    const { modelTypes } = describeModelType();
    assert.deepEqual(modelTypes.map((t) => t.modelType), MODEL_TYPES);
    for (const { summary } of modelTypes) {
      assert.ok(summary.length > 0);
      assert.ok(!summary.includes("\n"));
    }
  });

  it("gives one type's description and schema", () => {
    const answer = describeModelType("kind-of-aspect");
    assert.equal(answer.modelType, "kind-of-aspect");
    assert.equal(answer.schema, MODELLING_SCHEMAS["kind-of-aspect"].schema);
    assert.match(answer.description, /definitions\[i\]/);
  });

  it("refuses an unknown type", () => {
    assert.throws(() => describeModelType("nope"), /Unknown modelType "nope"/);
  });
});
