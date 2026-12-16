// What `npm publish` would put on npmjs, and the settings behind it
// (run against the build: npm test).
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

function packedFiles() {
  const out = execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], {
    cwd: ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  return JSON.parse(out)[0].files.map((file) => file.path);
}

describe("the published package", () => {
  it("is the unscoped relica-mcp, public on npmjs", () => {
    assert.equal(pkg.name, "relica-mcp");
    assert.equal(pkg.publishConfig?.access, "public");
    assert.equal(pkg.publishConfig?.registry, "https://registry.npmjs.org/");
    assert.equal(pkg.license, "Apache-2.0");
  });

  it("runs as `npx relica-mcp`: one bin, the built server, with a node shebang", () => {
    assert.deepEqual(pkg.bin, { "relica-mcp": "./dist/index.js" });
    const first = readFileSync(new URL("../dist/index.js", import.meta.url), "utf8").split("\n")[0];
    assert.equal(first, "#!/usr/bin/env node");
  });

  it("builds before it is packed", () => {
    assert.equal(pkg.scripts.prepack, "npm run build");
  });

  it("links to its repository and issues", () => {
    assert.match(pkg.repository?.url ?? "", /github\.com\/corpus-relica\/relica-mcp\.git$/);
    assert.match(pkg.bugs?.url ?? "", /github\.com\/corpus-relica\/relica-mcp\/issues$/);
    assert.ok(pkg.homepage);
  });

  it("holds the built server and its notices, and nothing else", () => {
    const files = packedFiles();
    for (const needed of ["dist/index.js", "dist/config.js", "LICENSE", "NOTICE", "README.md", "package.json"]) {
      assert.ok(files.includes(needed), `${needed} is missing`);
    }
    const stray = files.filter(
      (file) => !/^(dist\/[^/]+\.(js|d\.ts)|LICENSE|NOTICE|README\.md|CHANGELOG\.md|package\.json)$/.test(file)
    );
    assert.deepEqual(stray, []);
  });
});
