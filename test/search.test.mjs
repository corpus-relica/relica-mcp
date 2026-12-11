// Unit tests for src/search.ts (run against the build: npm test).
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildHybridSearchParams,
  SEARCH_DEFAULT_LIMIT,
  SEARCH_MAX_LIMIT,
  searchTermOf,
  toSearchResult,
  unwrapPortal,
} from "../dist/search.js";

describe("searchTermOf", () => {
  it("takes searchTerm, or query in its place", () => {
    assert.equal(searchTermOf({ searchTerm: "pump" }), "pump");
    assert.equal(searchTermOf({ query: "pump" }), "pump");
    assert.equal(searchTermOf({ searchTerm: "pump", query: "pump" }), "pump");
  });

  it("refuses neither, two different terms, or an empty one", () => {
    assert.throws(() => searchTermOf({}), /searchTerm is required \(query works too\)/);
    assert.throws(() => searchTermOf(undefined), /searchTerm is required/);
    assert.throws(() => searchTermOf({ searchTerm: "pump", query: "valve" }), /not two different terms/);
    assert.throws(() => searchTermOf({ query: " " }), /non-empty string/);
    assert.throws(() => searchTermOf({ searchTerm: 5 }), /non-empty string/);
  });
});

describe("buildHybridSearchParams", () => {
  it("sends searchTerm as query with the default limit", () => {
    assert.deepEqual(buildHybridSearchParams("pump"), {
      query: "pump",
      limit: SEARCH_DEFAULT_LIMIT,
    });
  });

  it("clamps limit to 1..max and truncates fractions", () => {
    assert.equal(buildHybridSearchParams("x", { limit: 0 }).limit, 1);
    assert.equal(buildHybridSearchParams("x", { limit: -5 }).limit, 1);
    assert.equal(buildHybridSearchParams("x", { limit: 500 }).limit, SEARCH_MAX_LIMIT);
    assert.equal(buildHybridSearchParams("x", { limit: 12.9 }).limit, 12);
    assert.equal(buildHybridSearchParams("x", { limit: "25" }).limit, 25);
  });

  it("rejects a limit that isn't a number", () => {
    assert.throws(() => buildHybridSearchParams("x", { limit: "abc" }), /limit must be a number/);
  });

  it("turns kindUid into a constraint filter", () => {
    const params = buildHybridSearchParams("car", { kindUid: "730044" });
    assert.deepEqual(JSON.parse(params.filter), { type: "constraint", uid: "730044" });
  });

  it("turns individualsOf into an individuals-of filter", () => {
    const params = buildHybridSearchParams("car", { individualsOf: "730044" });
    assert.deepEqual(JSON.parse(params.filter), { type: "individuals-of", uid: "730044" });
  });

  it("refuses kindUid and individualsOf together", () => {
    assert.throws(
      () => buildHybridSearchParams("car", { kindUid: "1", individualsOf: "2" }),
      /not both/
    );
  });

  it("passes valuesOf, and collectionUid as Portal's collectionUID, as text", () => {
    const params = buildHybridSearchParams("m", { valuesOf: "1733", collectionUid: "1049" });
    assert.equal(params.valuesOf, "1733");
    assert.equal(params.collectionUID, "1049");
  });

  it("refuses a UID sent as a number, saying to quote it", () => {
    assert.throws(
      () => buildHybridSearchParams("m", { valuesOf: 1733 }),
      /valuesOf must be text, not a number: send "1733" in quotes/
    );
    assert.throws(() => buildHybridSearchParams("car", { kindUid: 730044 }), /kindUid must be text/);
  });

  it("omits params left unset or null", () => {
    const params = buildHybridSearchParams("x", {
      kindUid: undefined,
      individualsOf: null,
      valuesOf: undefined,
      collectionUid: null,
    });
    assert.deepEqual(Object.keys(params).sort(), ["limit", "query"]);
  });
});

describe("unwrapPortal", () => {
  it("passes a hybrid answer (no success key) through", () => {
    const data = { hits: [] };
    assert.equal(unwrapPortal(data), data);
  });

  it("passes a uid answer (success: true) through", () => {
    const data = { success: true, entity: { facts: [] } };
    assert.equal(unwrapPortal(data), data);
  });

  it("throws Portal's error message on success: false", () => {
    assert.throws(
      () => unwrapPortal({ success: false, error: "collectionUID 1 is not one of your collections" }),
      { message: "collectionUID 1 is not one of your collections" }
    );
  });

  it("still throws when the error is missing or not a string", () => {
    assert.throws(() => unwrapPortal({ success: false }), /Portal request failed/);
    assert.throws(() => unwrapPortal({ success: false, error: { code: 1 } }), /"code":1/);
  });

  it("leaves non-objects alone", () => {
    assert.equal(unwrapPortal(null), null);
    assert.equal(unwrapPortal("ok"), "ok");
  });
});

describe("toSearchResult", () => {
  it("drops sources from each hit and keeps the rest", () => {
    const hit = { uid: 1, name: "a", score: 0.9, parents: [], sources: { trgm: 0.9 } };
    const { sources, ...kept } = hit;
    assert.deepEqual(toSearchResult({ hits: [hit] }), { hits: [kept] });
  });

  it("keeps whether meaning search ran (retrieval)", () => {
    const hit = { uid: 2, name: "car", score: 1, sources: { vector: 0.53 } };
    assert.deepEqual(
      toSearchResult({ hits: [hit], retrieval: { vectors: "used" } }),
      { hits: [{ uid: 2, name: "car", score: 1 }], retrieval: { vectors: "used" } },
    );
  });

  it("leaves an answer without hits alone", () => {
    const data = { other: true };
    assert.equal(toSearchResult(data), data);
  });
});
