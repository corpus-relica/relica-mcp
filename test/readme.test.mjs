// The README matches the code it describes (npm test). It drifted once:
// it named an email where the server sends a username, and Archivist's
// port where the server talks to Portal.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const read = (path) => readFileSync(new URL(path, `file://${ROOT}`), "utf8");

const README = read("README.md");
const ENV_EXAMPLE = read(".env.example");
const SRC = readdirSync(new URL("src/", `file://${ROOT}`))
  .filter((file) => file.endsWith(".ts"))
  .map((file) => read(`src/${file}`))
  .join("\n");
const pkg = JSON.parse(read("package.json"));

const settingsIn = (text) => new Set(text.match(/\bRELICA_[A-Z_]+\b/g) ?? []);
const slug = (heading) =>
  heading.trim().toLowerCase().replace(/[^\w\s-]/g, "").replace(/\s+/g, "-");

describe("README", () => {
  it("points at the gateway, never at Archivist's port 3000", () => {
    assert.doesNotMatch(README, /localhost:3000/);
    assert.doesNotMatch(ENV_EXAMPLE, /localhost:3000/);
    assert.match(README, /localhost:2204/);
    assert.match(README, /localhost:8204/);
  });

  it("names only settings the server reads, and every one it reads", () => {
    const read = settingsIn(SRC);
    for (const [doc, text] of [["README.md", README], [".env.example", ENV_EXAMPLE]]) {
      const unknown = [...settingsIn(text)].filter((name) => !read.has(name));
      assert.deepEqual(unknown, [], `${doc} names settings the server doesn't read`);
    }
    const missing = [...read].filter((name) => !settingsIn(README).has(name));
    assert.deepEqual(missing, [], "README.md doesn't document these settings");
  });

  it("starts the published package in its Claude Code and Claude Desktop examples", () => {
    assert.match(README, new RegExp(`claude mcp add relica[^\\n]*\\n(?:[^\\n]*\\\\\\n)*\\s*-- npx -y ${pkg.name}\\n`));
    const desktop = README.match(/```json\n(\{\n\s+"mcpServers"[\s\S]*?)```/);
    assert.ok(desktop, "no Claude Desktop config block");
    const server = JSON.parse(desktop[1]).mcpServers.relica;
    assert.equal(server.command, "npx");
    assert.deepEqual(server.args, ["-y", pkg.name]);
    assert.match(server.env.RELICA_API_TOKEN, /^srt_/);
  });

  it("has no link to a missing file or heading", () => {
    const headings = new Set(
      [...README.matchAll(/^#{1,6} (.+)$/gm)].map((match) => slug(match[1]))
    );
    const broken = [];
    for (const [, target] of README.matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^[a-z]+:/i.test(target)) continue;
      if (target.startsWith("#")) {
        if (!headings.has(target.slice(1))) broken.push(target);
      } else if (!existsSync(new URL(target.split("#")[0], `file://${ROOT}`))) {
        broken.push(target);
      }
    }
    assert.deepEqual(broken, []);
  });
});
