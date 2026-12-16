// Every RelicaAPIClient method that calls Portal signs in first, so a call
// never goes out without a token for the refresh interceptor to renew.
// Reads src/index.ts; needs no Portal.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const SOURCE = readFileSync(new URL("../src/index.ts", import.meta.url), "utf8");

// The sign-in itself; the constructor's 401 interceptor, which replays a
// request with the refreshed token; and /health, which Portal answers
// without a token.
const EXEMPT = new Set(["constructor", "authenticate", "refreshAccessToken", "healthCheck"]);

function clientMethods(source) {
  const start = source.indexOf("\nclass RelicaAPIClient {");
  assert.ok(start >= 0, "class RelicaAPIClient not found in src/index.ts");
  const end = source.indexOf("\n}\n", start);
  const lines = source.slice(start, end).split("\n");
  const methods = [];
  let current = null;
  for (const line of lines) {
    const head = line.match(/^  (?:private |public )?(?:async )?([A-Za-z]\w*)\s*\(/);
    if (head && !line.startsWith("   ")) {
      current = { name: head[1], body: [] };
      methods.push(current);
      continue;
    }
    if (current) current.body.push(line);
    if (line === "  }") current = null;
  }
  return methods;
}

describe("client methods", () => {
  const methods = clientMethods(SOURCE);

  it("are found in src/index.ts", () => {
    assert.ok(methods.length > 20, `found only ${methods.length} methods`);
  });

  it("call ensureAuthenticated() before their first Portal request", () => {
    const missing = methods
      .filter(({ name }) => !EXEMPT.has(name))
      .filter(({ body }) => {
        const text = body.join("\n");
        const request = text.search(/this\.client[.(]/);
        if (request < 0) return false;
        const auth = text.indexOf("await this.ensureAuthenticated()");
        return auth < 0 || auth > request;
      })
      .map(({ name }) => name);
    assert.deepEqual(missing, []);
  });
});
