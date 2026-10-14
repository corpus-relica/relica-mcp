// Unit tests for src/method-authoring.ts (run against the build: npm test).
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildDefineBody,
  buildUpdateBody,
  methodUid,
  previewRequest,
  requireKey,
} from "../dist/method-authoring.js";

const define = {
  name: "describeIt",
  kindUid: 730044,
  params: [{ name: "note", type: "string", required: false }],
  dsl: "let $self = $entityUid.$entityName\nreturn $self",
};

describe("buildDefineBody", () => {
  it("passes the method on, with the optional fields only when given", () => {
    assert.deepEqual(buildDefineBody(define), define);
    const full = { ...define, returns: [{ key: "self" }], description: "d", isStatic: true };
    assert.deepEqual(buildDefineBody(full), full);
  });

  it("accepts no params as []", () => {
    assert.deepEqual(buildDefineBody({ ...define, params: [] }).params, []);
  });

  it("refuses a missing or empty name, dsl or kindUid", () => {
    assert.throws(() => buildDefineBody({ ...define, name: "" }), /name must be a non-empty string/);
    assert.throws(() => buildDefineBody({ ...define, dsl: " " }), /dsl must be a non-empty string/);
    for (const kindUid of [undefined, "730044", 0, 1.5]) {
      assert.throws(() => buildDefineBody({ ...define, kindUid }), /kindUid must be a positive integer/);
    }
  });

  it("refuses missing or malformed params", () => {
    assert.throws(() => buildDefineBody({ ...define, params: undefined }), /params must be an array/);
    assert.throws(
      () => buildDefineBody({ ...define, params: [{ name: "x", type: "uid" }] }),
      /params\[0\] must be \{name, type, required: boolean/
    );
  });

  it("refuses malformed returns, description or isStatic", () => {
    assert.throws(() => buildDefineBody({ ...define, returns: [{}] }), /returns must be an array/);
    assert.throws(() => buildDefineBody({ ...define, description: 5 }), /description must be a string/);
    assert.throws(() => buildDefineBody({ ...define, isStatic: "yes" }), /isStatic must be a boolean/);
  });

  it("refuses a methodUid", () => {
    assert.throws(() => buildDefineBody({ ...define, methodUid: 9 }), /methodUid is for update and remove/);
  });
});

describe("buildUpdateBody", () => {
  it("passes on only what changes", () => {
    assert.deepEqual(buildUpdateBody({ description: "new", methodUid: 9, action: "update" }), {
      description: "new",
    });
    assert.deepEqual(buildUpdateBody({ dsl: define.dsl, params: [] }), { dsl: define.dsl, params: [] });
  });

  it("refuses an update that changes nothing", () => {
    assert.throws(() => buildUpdateBody({ methodUid: 9 }), /at least one of dsl, params, returns, description/);
  });

  it("refuses changing the name, kind or side", () => {
    assert.throws(
      () => buildUpdateBody({ dsl: define.dsl, name: "x", isStatic: false }),
      /can't change name, isStatic: remove the method and define it again/
    );
  });
});

describe("methodUid and requireKey", () => {
  it("takes a positive integer method UID", () => {
    assert.equal(methodUid(42), 42);
    for (const uid of [undefined, "42", 0, -1]) {
      assert.throws(() => methodUid(uid), /methodUid must be a positive integer/);
    }
  });

  it("needs a non-empty key and names the preview tool", () => {
    assert.equal(requireKey("k"), "k");
    for (const key of [undefined, "", 5]) {
      assert.throws(() => requireKey(key), /key is required: the `key` from preview_method's answer/);
    }
  });
});

describe("previewRequest", () => {
  it("routes each action", () => {
    assert.deepEqual(previewRequest("define", define), { path: "/method/preview-define", body: define });
    assert.deepEqual(previewRequest("update", { methodUid: 9, description: "d" }), {
      path: "/method/9/preview-update",
      body: { description: "d" },
    });
    assert.deepEqual(previewRequest("remove", { methodUid: 9 }), { path: "/method/9/preview-remove" });
  });

  it("refuses an unknown action, or an update or remove without methodUid", () => {
    assert.throws(() => previewRequest("rename", define), /action must be define, update or remove/);
    assert.throws(() => previewRequest("remove", {}), /methodUid must be a positive integer/);
  });
});
