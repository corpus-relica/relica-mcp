// The tracked files name nothing that exists only on the maintainer's
// machine: their private notes and the folder that holds them. Rules for
// contributors are in docs/design-notes.md. Needs no Portal; skipped
// outside a git checkout (a published package has no git index).
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

// Built from pieces so this file doesn't name what it looks for.
const NOTES_FILE = ["PROJECT_LO", "RE"].join("");
const PATTERNS = [
  ["the private notes file", new RegExp(NOTES_FILE, "i")],
  ["the private notes", new RegExp(`\\b${["lo", "re"].join("")}\\b`, "i")],
  ["the private context folder", new RegExp(["-", "ctx"].join(""), "i")],
];

function trackedFiles() {
  try {
    return execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8" })
      .split("\0")
      .filter(Boolean);
  } catch {
    return null;
  }
}

const files = trackedFiles();

describe("tracked files", { skip: files === null && "not a git checkout" }, () => {
  it(`don't include ${NOTES_FILE}.md`, () => {
    assert.deepEqual(
      files.filter((file) => file.toUpperCase().includes(NOTES_FILE)),
      []
    );
  });

  it("name neither the maintainer's private notes nor their folder", () => {
    const found = [];
    for (const file of files) {
      let text;
      try {
        text = readFileSync(new URL(file, `file://${ROOT}`), "utf8");
      } catch {
        continue;
      }
      text.split("\n").forEach((line, index) => {
        for (const [what, pattern] of PATTERNS) {
          if (pattern.test(line)) found.push(`${file}:${index + 1} names ${what}`);
        }
      });
    }
    assert.deepEqual(found, []);
  });
});
