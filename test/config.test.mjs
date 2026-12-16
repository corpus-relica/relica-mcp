// Unit tests for src/config.ts (run against the build: npm test).
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_BASE_URL, NO_CREDENTIALS_MESSAGE, readConfig } from "../dist/config.js";

describe("readConfig", () => {
  it("defaults to Portal on 2204", () => {
    assert.equal(DEFAULT_BASE_URL, "http://localhost:2204");
    assert.equal(readConfig({}).baseUrl, DEFAULT_BASE_URL);
    assert.equal(readConfig({ RELICA_BASE_URL: "" }).baseUrl, DEFAULT_BASE_URL);
    assert.equal(readConfig({ RELICA_BASE_URL: "http://localhost:8204" }).baseUrl, "http://localhost:8204");
  });

  it("signs in with RELICA_USERNAME", () => {
    const config = readConfig({ RELICA_USERNAME: "ada", RELICA_PASSWORD: "pw" });
    assert.equal(config.username, "ada");
    assert.equal(config.password, "pw");
  });

  it("takes RELICA_EMAIL as the username when RELICA_USERNAME isn't set", () => {
    assert.equal(readConfig({ RELICA_EMAIL: "ada" }).username, "ada");
    assert.equal(readConfig({ RELICA_USERNAME: "", RELICA_EMAIL: "ada" }).username, "ada");
  });

  it("prefers RELICA_USERNAME over RELICA_EMAIL", () => {
    assert.equal(readConfig({ RELICA_USERNAME: "ada", RELICA_EMAIL: "other" }).username, "ada");
  });

  it("reads the API token", () => {
    assert.equal(readConfig({ RELICA_API_TOKEN: " srt_abc " }).apiToken, "srt_abc");
    assert.equal(readConfig({}).apiToken, undefined);
  });

  it("names both ways to sign in when credentials are missing", () => {
    assert.match(NO_CREDENTIALS_MESSAGE, /RELICA_API_TOKEN/);
    assert.match(NO_CREDENTIALS_MESSAGE, /RELICA_USERNAME and RELICA_PASSWORD/);
  });
});
