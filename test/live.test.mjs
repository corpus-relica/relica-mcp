// Live tests against a running Portal (npm run test:live). Each auth mode
// runs only when its credentials are in the environment:
//   sign-in:   RELICA_USERNAME (or RELICA_EMAIL, its older name) + RELICA_PASSWORD
//   API token: RELICA_API_TOKEN
// RELICA_BASE_URL defaults to http://localhost:2204. Nothing is written outside
// one owned collection that the "writing" block creates and drops.
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const SERVER = fileURLToPath(new URL("../dist/index.js", import.meta.url));
const BASE_URL = process.env.RELICA_BASE_URL || "http://localhost:2204";

const USERNAME = process.env.RELICA_USERNAME || process.env.RELICA_EMAIL;

const MODES = [
  {
    name: "sign-in",
    env: { RELICA_USERNAME: USERNAME, RELICA_PASSWORD: process.env.RELICA_PASSWORD },
    skip: !(USERNAME && process.env.RELICA_PASSWORD) &&
      "set RELICA_USERNAME and RELICA_PASSWORD",
  },
  {
    name: "API token",
    env: { RELICA_API_TOKEN: process.env.RELICA_API_TOKEN },
    skip: !process.env.RELICA_API_TOKEN && "set RELICA_API_TOKEN",
  },
];

/** The MCP server on stdio, with only one auth mode's credentials (and raw writes off unless given). */
function startServer(authEnv) {
  const env = { ...process.env, RELICA_BASE_URL: BASE_URL };
  for (const key of ["RELICA_USERNAME", "RELICA_EMAIL", "RELICA_PASSWORD", "RELICA_API_TOKEN", "RELICA_MCP_RAW_WRITES"]) {
    delete env[key];
  }
  Object.assign(env, authEnv);

  const child = spawn("node", [SERVER], { env, stdio: ["pipe", "pipe", "ignore"] });
  const waiting = new Map();
  let nextId = 0;
  let buffer = "";
  child.stdout.on("data", (chunk) => {
    buffer += chunk;
    let newline;
    while ((newline = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (!line) continue;
      const message = JSON.parse(line);
      waiting.get(message.id)?.(message);
      waiting.delete(message.id);
    }
  });

  const rpc = (method, params) =>
    new Promise((resolve) => {
      const id = ++nextId;
      waiting.set(id, resolve);
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });

  return {
    init: () =>
      rpc("initialize", {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: { name: "relica-mcp-live-test", version: "0" },
      }),
    /** The tools the server lists. */
    tools: async () => (await rpc("tools/list", {})).result.tools,
    /** A tool's answer: `{ isError, text, json }` (json when the text parses). */
    call: async (name, args) => {
      const { result } = await rpc("tools/call", { name, arguments: args });
      const text = result.content[0].text;
      let json;
      try {
        json = JSON.parse(text);
      } catch {}
      return { isError: !!result.isError, text, json };
    },
    stop: () => child.kill(),
  };
}

for (const mode of MODES) {
  describe(`live (${mode.name})`, { skip: mode.skip }, () => {
    let server;
    const search = async (args) => {
      const answer = await server.call("search_text", args);
      assert.equal(answer.isError, false, answer.text);
      return answer.json.hits;
    };

    before(async () => {
      server = startServer(mode.env);
      await server.init();
    });
    after(() => server?.stop());

    it("doesn't list or run raw writes unless RELICA_MCP_RAW_WRITES is set", async () => {
      const names = (await server.tools()).map((tool) => tool.name);
      assert.ok(names.includes("submit_model") && !names.includes("relate_fact"), JSON.stringify(names));
      assert.ok(!names.includes("delete_entity"), JSON.stringify(names));
      for (const [name, args] of [["submit_fact_batch", { facts: [] }], ["delete_entity", { uids: ["730044"], confirm: true }]]) {
        const refused = await server.call(name, args);
        assert.equal(refused.isError, true);
        assert.match(refused.text, /RELICA_MCP_RAW_WRITES=1/);
      }
    });

    it("takes query in place of searchTerm", async () => {
      const hits = await search({ query: "tempreature" });
      assert.ok(hits.some((h) => h.name === "temperature"), JSON.stringify(hits.map((h) => h.name)));
    });

    it("finds temperature despite a typo", async () => {
      const hits = await search({ searchTerm: "tempreature" });
      assert.ok(hits.some((h) => h.name === "temperature"), JSON.stringify(hits.map((h) => h.name)));
    });

    it("matches a synonym and says so", async () => {
      const hits = await search({ searchTerm: "physical thing" });
      const hit = hits.find((h) => h.uid === "730044");
      assert.ok(hit, "physical object (730044) found via its synonym");
      assert.equal(hit.matchedVia, "1981");
    });

    it("gives homonyms one hit each, told apart by parents", async () => {
      const tables = (await search({ searchTerm: "table" })).filter(
        (h) => h.name === "table" && h.nature === "kind"
      );
      assert.ok(tables.length >= 2, `expected several 'table' kinds, got ${tables.length}`);
      const parents = new Set(tables.map((h) => h.parents.map((p) => p.uid).join(",")));
      assert.equal(parents.size, tables.length);
    });

    it("hides values unless valuesOf names their kind", async () => {
      const hidden = await search({ searchTerm: "blue" });
      assert.ok(!hidden.some((h) => h.nature === "qualification"));
      const colours = await search({ searchTerm: "blue", valuesOf: "550003" });
      assert.ok(colours.some((h) => h.name === "blue" && h.nature === "qualification"));
    });

    it("finds units of measure through valuesOf 1733", async () => {
      const hits = await search({ searchTerm: "m", valuesOf: "1733" });
      const metre = hits.find((h) => h.name === "m");
      assert.ok(metre, JSON.stringify(hits.map((h) => h.name)));
      assert.ok(metre.parents.some((p) => p.via === "1726"));
    });

    // A number's UID is its written value (systema-relica-public#28): 3.4 is
    // "#34E-1", a value of 928233 "rational number with one decimal".
    it("finds the number 3.4 as #34E-1, by search, by UID and as a model", async () => {
      const hits = await search({ searchTerm: "3.4", valuesOf: "928233" });
      assert.ok(hits.some((h) => h.uid === "#34E-1"), JSON.stringify(hits.map((h) => [h.uid, h.name])));
      const lookup = await server.call("search_by_uid", { uid: "#34E-1" });
      assert.equal(lookup.isError, false, lookup.text);
      const model = await server.call("get_model", { uid: "#34E-1" });
      assert.equal(model.isError, false, model.text);
      assert.match(model.text, /#34E-1/);
    });

    it("kindUid gives kinds only, individualsOf individuals only", async () => {
      const kinds = await search({ searchTerm: "car", kindUid: "730044" });
      assert.ok(kinds.length > 0);
      assert.ok(kinds.every((h) => h.nature === "kind"));
      const individuals = await search({ searchTerm: "car", individualsOf: "730044" });
      assert.ok(individuals.length > 0);
      assert.ok(individuals.every((h) => h.nature === "individual"));
    });

    it("narrows to a collection the caller can see", async () => {
      const lookup = await server.call("search_by_uid", { uid: "730044" });
      assert.equal(lookup.isError, false, lookup.text);
      const collectionUid = lookup.json.entity.facts[0].collection_uid;
      const hits = await search({ searchTerm: "physical object", collectionUid });
      assert.ok(hits.some((h) => h.uid === "730044"));
    });

    it("reports a collection the caller can't see as an error", async () => {
      const answer = await server.call("search_text", {
        searchTerm: "car",
        collectionUid: "999999999",
      });
      assert.equal(answer.isError, true);
      assert.match(answer.text, /not one of your collections/);
    });

    it("reports bad params as errors", async () => {
      const both = await server.call("search_text", { searchTerm: "car", kindUid: "1", individualsOf: "2" });
      assert.equal(both.isError, true);
      const valuesOf = await server.call("search_text", { searchTerm: "car", valuesOf: "-1" });
      assert.equal(valuesOf.isError, true, valuesOf.text);
      const number = await server.call("search_text", { searchTerm: "car", kindUid: 730044 });
      assert.match(number.text, /kindUid must be text, not a number/);
    });

    it("drops sources and keeps the default limit small", async (t) => {
      const answer = await server.call("search_text", { searchTerm: "pump" });
      const hits = answer.json.hits;
      assert.ok(hits.length > 0 && hits.length <= 10);
      assert.ok(hits.every((h) => !("sources" in h) && typeof h.score === "number"));
      t.diagnostic(`${hits.length} hits, ${answer.text.length} chars, ~${Math.round(answer.text.length / hits.length)} chars per hit`);
    });

    it("lists a relation's facts with an open query, paged with totalCount", async () => {
      const query = async (q) => {
        const answer = await server.call("execute_query", { query: q, pageSize: 3 });
        assert.equal(answer.isError, false, answer.text);
        return answer.json.data;
      };
      const cone = await query("? > 1190 > ?");
      assert.ok(cone.facts.length > 0 && cone.facts.length <= 3, JSON.stringify(cone.facts.length));
      assert.ok(cone.totalCount >= cone.facts.length);
      const exact = await query("? > =1190 > ?");
      assert.ok(exact.facts.every((f) => f.rel_type_uid === "1190"), JSON.stringify(exact.facts.map((f) => f.rel_type_uid)));
      assert.ok(exact.totalCount <= cone.totalCount);
    });

    describe("pull_model", () => {
      const pull = async (rootUid, spec) => {
        const answer = await server.call("pull_model", { rootUid, spec });
        assert.equal(answer.isError, false, answer.text);
        return answer.json.result;
      };
      // role (160170) has a single line of supertypes up to anything (730000).
      const UP = { name: { _field: "lh_object_name" }, up: { _via: "1146", _recurse: true } };

      it("follows a chain with _recurse, reading each thing's top fields from its own defining fact", async () => {
        const root = await pull("160170", UP);
        assert.deepEqual(root._pull, { truncated: false, nodes: root._pull.nodes });
        assert.ok(Array.isArray(root._taxonomy), JSON.stringify(root._taxonomy));
        assert.equal(root.name.value, "role");
        assert.equal(root.name._factUid, root._factUid);
        const chain = [];
        for (let step = root.up; step; step = step.up) chain.push(step);
        assert.equal(chain.length, root._pull.nodes);
        assert.equal(chain.at(-1)._uid, "730000");
        for (const step of chain) {
          assert.ok(step._uid && step._factUid, JSON.stringify(step));
          // _factUid is the 1146 fact that reached the step; its name comes from its own.
          if (step.name) assert.notEqual(step.name._factUid, step._factUid, JSON.stringify(step));
        }
      });

      it("stops after n steps with _recurse: n, leaving the step's key out, unmarked", async () => {
        const root = await pull("160170", { ...UP, up: { _via: "1146", _recurse: 1 } });
        assert.ok(root.up?._uid, JSON.stringify(root));
        assert.equal("up" in root.up, false, JSON.stringify(root.up));
        assert.equal(root._pull.truncated, false);
      });

      it("leaves out a single node with no match and gives [] for an _array one", async () => {
        const root = await pull("730044", { none: { _via: "1388" }, many: { _via: "1388", _array: true } });
        assert.equal("none" in root, false, JSON.stringify(root));
        assert.deepEqual(root.many, []);
      });

      // The description says so; systema-relica#1347 asks for a 400 with the parser's message.
      it("answers a malformed spec with a bare 500", async () => {
        const answer = await server.call("pull_model", { rootUid: "730044", spec: { x: { _via: "a" } } });
        assert.equal(answer.isError, true);
        assert.match(answer.text, /status code 500/);
      });
    });

    describe("modelling preview", () => {
      // An extra synonym for physical object (730044): preview only, never submitted.
      let namePayload;
      before(async () => {
        const lookup = await server.call("search_by_uid", { uid: "730044" });
        assert.equal(lookup.isError, false, lookup.text);
        const { collection_uid: uid, collection_name: name } = lookup.json.entity.facts[0];
        namePayload = {
          thing: "730044",
          relation: "1981",
          name: "relica-mcp live test synonym",
          language: null,
          meta: { collection: { uid, name } },
        };
      });

      it("describes a payload type", async () => {
        const answer = await server.call("describe_model_type", { modelType: "name" });
        assert.equal(answer.isError, false, answer.text);
        assert.equal(answer.json.schema.properties.modelType.const, "name");
        assert.ok(answer.json.description.length > 0);
      });

      it("previews a name payload as facts, validation and a fact check", async () => {
        const answer = await server.call("preview_model", { modelType: "name", payload: namePayload });
        assert.equal(answer.isError, false, answer.text);
        const { facts, validation, factCheck } = answer.json;
        assert.ok(Array.isArray(facts) && facts.length > 0, answer.text);
        assert.ok(facts.some((f) => f.lh_object_uid === "730044" && f.rel_type_uid === "1981"), answer.text);
        assert.ok(validation, answer.text);
        assert.ok(factCheck?.status, answer.text);
      });

      it("answers validation errors, with no facts, for a payload with empty picks", async () => {
        const payload = { left: "730044", relation: null, expression: "", right: null, meta: namePayload.meta };
        const answer = await server.call("preview_model", { modelType: "binary-fact", payload });
        assert.equal(answer.isError, false, answer.text);
        assert.equal(answer.json.validation.valid, false);
        assert.ok(answer.json.validation.errors.length > 0, answer.text);
        assert.deepEqual(answer.json.facts, []);
      });

      it("reports a payload that doesn't match its schema as an error", async () => {
        const { thing: _thing, ...missingThing } = namePayload;
        const answer = await server.call("preview_model", { modelType: "name", payload: missingThing });
        assert.equal(answer.isError, true, answer.text);
        assert.match(answer.text, /name payload/);
        assert.match(answer.text, /thing/);
      });
    });

    describe("writing", () => {
      // Writes only into owned collections, dropped in after() even when a test fails.
      let collectionUid;
      let otherUid;
      let wheelUid;
      const run = Date.now();
      const create = (name) => ({ target: "730044", method: "create", args: { name, kindUid: "730044" } });
      const steps = [
        { let: "wheel", ...create(`relica-mcp live wheel ${run}`) },
        { let: "cart", ...create(`relica-mcp live cart ${run}`) },
        { target: "$wheel", method: "makePartOf", args: { wholeUid: "$cart" } },
      ];
      const ok = async (name, args) => {
        const answer = await server.call(name, args);
        assert.equal(answer.isError, false, answer.text);
        return answer.json.data ?? answer.json;
      };

      before(async () => {
        ({ uid: collectionUid } = await ok("create_collection", { name: `relica-mcp live test ${run}` }));
      });
      after(async () => {
        // The other collection first: it holds the facts that point into this one
        if (otherUid) await server.call("drop_collection", { uid: otherUid });
        if (collectionUid) await server.call("drop_collection", { uid: collectionUid });
      });

      it("marks a created collection owned, not default, not public", async () => {
        const collections = await ok("get_entity_collections", {});
        const made = collections.find((c) => c.uid === collectionUid);
        assert.ok(made, `collection ${collectionUid} listed`);
        assert.equal(made.isOwned, true);
        assert.equal(made.isDefault, false);
        assert.equal(made.isPublic, false);
      });

      it("lists a kind's own methods, and its individuals' with forIndividuals", async () => {
        const own = (await ok("list_methods", { uid: "730044" })).methods.map((m) => m.name);
        const forIndividuals = (await ok("list_methods", { uid: "730044", forIndividuals: true })).methods.map((m) => m.name);
        assert.ok(own.includes("create") && !own.includes("makePartOf"), JSON.stringify(own));
        assert.ok(forIndividuals.includes("makePartOf") && !forIndividuals.includes("create"), JSON.stringify(forIndividuals));
      });

      it("dry-runs one call, and reports a wrong-side call as an error", async () => {
        const dry = await ok("dry_run_method", {
          entityUid: "730044",
          methodName: "create",
          params: steps[0].args,
          collectionUid,
        });
        assert.equal(dry.wouldCreate.length, 1);
        assert.equal(dry.validation.valid, true);
        const wrongSide = await server.call("dry_run_method", { entityUid: "730044", methodName: "getParts" });
        assert.equal(wrongSide.isError, true);
        assert.match(wrongSide.text, /for a kind/);
      });

      it("answers a failing step as data, not an error", async () => {
        const dry = await ok("dry_run_script", {
          steps: [steps[0], { target: "730044", method: "getParts" }],
          collectionUid,
        });
        assert.equal(dry.ok, false);
        assert.equal(dry.failedStep.index, 1);
        assert.ok(!dry.key);
      });

      it("refuses a commit with another script's key, then commits with its own", async () => {
        const dry = await ok("dry_run_script", { steps, collectionUid });
        assert.equal(dry.ok, true);
        assert.equal(dry.validation.valid, true);
        assert.ok(dry.key);
        const other = await ok("dry_run_script", { steps: [create(`relica-mcp live other ${run}`)], collectionUid });

        const refused = await ok("commit_script", { steps, collectionUid, key: other.key });
        assert.equal(refused.outcome, "refused");
        assert.equal(refused.reason, "changed");

        const committed = await ok("commit_script", { steps, collectionUid, key: dry.key });
        assert.equal(committed.outcome, "committed", JSON.stringify(committed));
        assert.equal(committed.created.length, 3);
        // A dry run's UIDs are burned: the commit mints new ones
        assert.notEqual(committed.steps[0].values.newEntity, dry.steps[0].values.newEntity);
        wheelUid = committed.steps[0].values.newEntity;
      });

      it("leaves a thing's last classification to Archivist's refusal in raw mode", async () => {
        assert.ok(wheelUid, "the commit test made a wheel");
        const raw = startServer({ ...mode.env, RELICA_MCP_RAW_WRITES: "1" });
        try {
          await raw.init();
          const refused = await raw.call("unrelate_fact", {
            lh_object_uid: wheelUid,
            rel_type_uid: "1225",
            rh_object_uid: "730044",
          });
          assert.equal(refused.isError, true);
          assert.match(refused.text, /would be left without a supertype or classification/);
        } finally {
          raw.stop();
        }
      });

      it("answers a triple several facts share as matches, and deletes one by its fact UID in raw mode", async () => {
        const raw = startServer({ ...mode.env, RELICA_MCP_RAW_WRITES: "1" });
        try {
          await raw.init();
          const collection = { collection_uid: collectionUid, collection_name: `relica-mcp live test ${run}` };
          const name = (what) => `relica-mcp live ${what} ${run}`;
          // Two synonyms of one kind: name facts relate it to itself, so they share a triple.
          const batch = await raw.call("submit_fact_batch", {
            facts: [
              { lh_object_uid: "1", lh_object_name: name("gadget"), rel_type_uid: "1146", rh_object_uid: "730044", partial_definition: "a test kind", full_definition: "a test kind", ...collection },
              { lh_object_uid: "1", lh_object_name: name("gadget alias a"), rel_type_uid: "1981", rh_object_uid: "1", rh_object_name: name("gadget"), ...collection },
              { lh_object_uid: "1", lh_object_name: name("gadget alias b"), rel_type_uid: "1981", rh_object_uid: "1", rh_object_name: name("gadget"), ...collection },
              { lh_object_uid: "2", lh_object_name: name("my gadget"), rel_type_uid: "1225", rh_object_uid: "1", ...collection },
            ],
          });
          assert.equal(batch.isError, false, batch.text);
          const factOf = (what) => batch.json.facts.find((fact) => fact.lh_object_name === name(what));
          const kind = factOf("gadget").lh_object_uid;

          // The kind's only supertype, while its individual still mentions it.
          const refused = await raw.call("delete_fact", { fact_uid: factOf("gadget").fact_uid });
          assert.equal(refused.isError, true);
          assert.match(refused.text, new RegExp(`"${name("gadget")}" would be left without a supertype or classification`));

          const triple = { lh_object_uid: kind, rel_type_uid: "1981", rh_object_uid: kind };
          const ambiguous = await raw.call("unrelate_fact", triple);
          assert.equal(ambiguous.isError, false, ambiguous.text);
          assert.equal(ambiguous.json.success, false);
          const matches = ambiguous.json.matches;
          assert.deepEqual(
            matches.map((match) => match.lh_object_name).sort(),
            [name("gadget alias a"), name("gadget alias b")]
          );

          const deleted = await raw.call("delete_fact", { fact_uid: matches[0].fact_uid });
          assert.equal(deleted.isError, false, deleted.text);
          assert.equal(deleted.json.success, true);
          const missing = await raw.call("delete_fact", { fact_uid: matches[0].fact_uid });
          assert.equal(missing.isError, true);
          assert.match(missing.text, /not found/);

          // One left: the triple now names one fact, so unrelate_fact deletes it.
          const last = await raw.call("unrelate_fact", triple);
          assert.equal(last.isError, false, last.text);
          assert.equal(last.json.success, true);
          assert.equal(last.json.fact_uid, matches[1].fact_uid);
        } finally {
          raw.stop();
        }
      });

      it("deletes whole things in raw mode, reporting first and refusing to leave one undefined", async () => {
        const raw = startServer({ ...mode.env, RELICA_MCP_RAW_WRITES: "1" });
        try {
          await raw.init();
          const collection = { collection_uid: collectionUid, collection_name: `relica-mcp live test ${run}` };
          const name = (what) => `relica-mcp live ${what} ${run}`;
          const batch = await raw.call("submit_fact_batch", {
            facts: [
              { lh_object_uid: "1", lh_object_name: name("gizmo"), rel_type_uid: "1146", rh_object_uid: "730044", partial_definition: "a test kind", full_definition: "a test kind", ...collection },
              { lh_object_uid: "2", lh_object_name: name("mini gizmo"), rel_type_uid: "1146", rh_object_uid: "1", partial_definition: "a smaller test kind", full_definition: "a smaller test kind", ...collection },
              { lh_object_uid: "3", lh_object_name: name("my gizmo"), rel_type_uid: "1225", rh_object_uid: "2", ...collection },
            ],
          });
          assert.equal(batch.isError, false, batch.text);
          const uidOf = (what) => batch.json.facts.find((fact) => fact.lh_object_name === name(what)).lh_object_uid;
          const [kind, sub, mine] = ["gizmo", "mini gizmo", "my gizmo"].map(uidOf);

          const report = await raw.call("delete_entity", { uids: [kind] });
          assert.equal(report.isError, false, report.text);
          assert.equal(report.json.deleted, false);
          const [gizmo] = report.json.entities;
          assert.equal(gizmo.name, name("gizmo"));
          assert.deepEqual([gizmo.own.count, gizmo.pointing.count], [1, 1]);
          assert.match(gizmo.pointing.facts[0].lh, new RegExp(`^${sub} `));

          // The subtype would be left with no supertype while the individual still mentions it.
          const refused = await raw.call("delete_entity", { uids: [kind], confirm: true });
          assert.equal(refused.isError, true);
          assert.match(refused.text, new RegExp(`would leave "${name("mini gizmo")}" without a supertype or classification`));
          const still = await raw.call("delete_entity", { uids: [kind] });
          assert.equal(still.json.entities[0].factCount, 2);

          const deleted = await raw.call("delete_entity", { uids: [kind, sub], confirm: true });
          assert.equal(deleted.isError, false, deleted.text);
          assert.equal(deleted.json.deleted, true);
          // The individual's only fact was its classification as the subtype, so it went too.
          const gone = await raw.call("delete_entity", { uids: [mine] });
          assert.equal(gone.json.entities[0].factCount, 0);
          const nothing = await raw.call("delete_entity", { uids: [mine], confirm: true });
          assert.equal(nothing.isError, true);
          assert.match(nothing.text, /^Error: Nothing deleted/);
        } finally {
          raw.stop();
        }
      });

      describe("submit_model", () => {
        const payload = (modelType, fields) => ({
          modelType,
          payload: { ...fields, meta: { collection: { uid: collectionUid, name: "relica-mcp live test" } } },
        });
        // A synonym for physical object (730044), added in the owned collection
        const synonym = () => payload("name", { thing: "730044", relation: "1981", name: `relica-mcp live synonym ${run}`, language: null });
        const submitWithItsKey = async (model) => {
          const preview = await ok("preview_model", model);
          assert.ok(preview.key, JSON.stringify(preview));
          return ok("submit_model", { ...model, previewKey: preview.key });
        };

        it("refuses a key that isn't this preview's, then writes with it", async () => {
          const stale = await ok("submit_model", { ...synonym(), previewKey: "stale" });
          assert.equal(stale.outcome, "refused");
          assert.match(stale.reasons.join("\n"), /changed since you reviewed it/);

          const written = await submitWithItsKey(synonym());
          assert.equal(written.outcome, "written", JSON.stringify(written));
          assert.equal(written.factIds.length, 1);
          assert.equal(written.facts[0].collection_uid, collectionUid);
        });

        it("refuses an empty pick and a fact Archivist rejects, as data", async () => {
          const emptyPick = await submitWithItsKey(payload("binary-fact", { left: "40018", relation: null, expression: "", right: "730044" }));
          assert.equal(emptyPick.outcome, "refused");
          assert.ok(emptyPick.reasons.includes("Pick the relation."), JSON.stringify(emptyPick.reasons));

          // building (40018) is a presenter of (4996) physical object: role2 can't be played
          const rejected = await submitWithItsKey(payload("binary-fact", { left: "40018", relation: "4996", expression: "is a presenter of", right: "730044" }));
          assert.equal(rejected.outcome, "refused");
          assert.match(rejected.reasons.join("\n"), /can't play role2/);
        });

        it("requires the preview's key", async () => {
          const answer = await server.call("submit_model", synonym());
          assert.equal(answer.isError, true);
          assert.match(answer.text, /previewKey is required/);
        });
      });

      describe("method authoring", () => {
        // Methods are global: a collection drop doesn't remove them, so after()
        // removes this block's, caller first, before the collection is dropped.
        let admin;
        let kindUid;
        const made = new Map(); // name → methodEntityUid
        const name = `relicaMcpLive${run}`;
        const callerName = `${name}Caller`;
        const header = "let $self = $entityUid.$entityName";
        const method = (overrides = {}) => ({
          name,
          kindUid,
          params: [],
          dsl: `${header}\nreturn $self`,
          description: "relica-mcp live test",
          ...overrides,
        });
        const previewed = async (args) => {
          const preview = await ok("preview_method", args);
          assert.deepEqual(preview.reasons, [], JSON.stringify(preview));
          assert.ok(preview.key, JSON.stringify(preview));
          return preview.key;
        };
        const defineIt = async (args) => {
          const written = await ok("define_method", { ...args, key: await previewed({ action: "define", ...args }) });
          assert.equal(written.outcome, "written", JSON.stringify(written));
          made.set(written.name, written.methodEntityUid);
          return written;
        };
        const adminOnly = (t) => {
          if (admin) return false;
          t.skip("the account isn't an admin (an API token never is)");
          return true;
        };

        before(async () => {
          const probe = await server.call("preview_method", { ...method(), kindUid: "730044", action: "define" });
          admin = !probe.isError;
          if (!admin) return;
          const steps = [{ target: "730044", method: "createKind", args: { name: `relica-mcp live kind ${run}`, supertypeUid: "730044" } }];
          const dry = await ok("dry_run_script", { steps, collectionUid });
          const committed = await ok("commit_script", { steps, collectionUid, key: dry.key });
          assert.equal(committed.outcome, "committed", JSON.stringify(committed));
          kindUid = committed.steps[0].values.newKind;
        });
        after(async () => {
          for (const uid of [made.get(callerName), made.get(name)]) {
            if (!uid) continue;
            const preview = await server.call("preview_method", { action: "remove", methodUid: uid });
            const key = preview.json?.data?.key;
            if (key) await server.call("remove_method", { methodUid: uid, key });
          }
        });

        it("refuses a non-admin (403)", async (t) => {
          if (admin) return t.skip("the account is an admin");
          const denied = await server.call("preview_method", { ...method(), kindUid: "730044", action: "define" });
          assert.equal(denied.isError, true);
          assert.match(denied.text, /403[\s\S]*Admin access required/);
        });

        it("refuses a key that isn't this preview's, then defines the method with it", async (t) => {
          if (adminOnly(t)) return;
          assert.ok(kindUid, "before() made a kind");
          const stale = await ok("define_method", { ...method(), key: "stale" });
          assert.equal(stale.outcome, "refused");
          assert.equal(stale.reason, "changed");

          await defineIt(method());
          const offered = (await ok("list_methods", { uid: kindUid, forIndividuals: true })).methods.map((m) => m.name);
          assert.ok(offered.includes(name), JSON.stringify(offered));
        });

        it("refuses a duplicate, an invoke of no method and a mount on a non-kind, with no key", async (t) => {
          if (adminOnly(t)) return;
          assert.ok(wheelUid, "the commit test made a wheel");
          const cases = [
            [method(), /already mounted on .* update that one instead/],
            [method({ name: `${name}Lost`, dsl: `${header}\ninvoke: relicaMcpNowhere($self)` }), /'relicaMcpNowhere' isn't a mounted method/],
            [method({ name: `${name}Stray`, kindUid: wheelUid }), /isn't a kind/],
          ];
          for (const [args, reason] of cases) {
            const preview = await ok("preview_method", { action: "define", ...args });
            assert.match(preview.reasons.join("\n"), reason);
            assert.equal(preview.key, undefined);
          }
        });

        it("updates with its key, then refuses that key once the method changed", async (t) => {
          if (adminOnly(t)) return;
          const methodUid = made.get(name);
          assert.ok(methodUid, "the define test made the method");
          const change = { methodUid, description: "relica-mcp live test, updated" };
          const key = await previewed({ action: "update", ...change });
          const updated = await ok("update_method", { ...change, key });
          assert.equal(updated.outcome, "written", JSON.stringify(updated));
          const again = await ok("update_method", { ...change, key });
          assert.equal(again.outcome, "refused");
          assert.equal(again.reason, "changed");
        });

        it("refuses removing a method another still calls, then removes the caller and it", async (t) => {
          if (adminOnly(t)) return;
          const methodUid = made.get(name);
          assert.ok(methodUid, "the define test made the method");
          await defineIt(method({ name: callerName, dsl: `${header}\ninvoke: ${name}($self)` }));
          const blocked = await ok("preview_method", { action: "remove", methodUid });
          assert.match(blocked.reasons.join("\n"), new RegExp(`'${callerName}' .* still calls '${name}'`));
          assert.equal(blocked.key, undefined);

          for (const uid of [made.get(callerName), methodUid]) {
            const removed = await ok("remove_method", { methodUid: uid, key: await previewed({ action: "remove", methodUid: uid }) });
            assert.equal(removed.outcome, "written", JSON.stringify(removed));
          }
          made.clear();
          const offered = (await ok("list_methods", { uid: kindUid, forIndividuals: true })).methods.map((m) => m.name);
          assert.ok(!offered.includes(name), JSON.stringify(offered));
        });
      });

      it("refuses to empty or drop a referenced collection, with no way past, then drops it once nothing points in", async () => {
        assert.ok(wheelUid, "the commit test made a wheel");
        ({ uid: otherUid } = await ok("create_collection", { name: `relica-mcp live other ${run}` }));
        // A gadget in the other collection, part of the wheel defined only in this one
        const pointer = [
          { let: "gadget", ...create(`relica-mcp live gadget ${run}`) },
          { target: "$gadget", method: "makePartOf", args: { wholeUid: wheelUid } },
        ];
        const dry = await ok("dry_run_script", { steps: pointer, collectionUid: otherUid });
        const committed = await ok("commit_script", { steps: pointer, collectionUid: otherUid, key: dry.key });
        assert.equal(committed.outcome, "committed", JSON.stringify(committed));

        const references = await ok("collection_references", { uid: collectionUid });
        assert.ok(references.count >= 1, JSON.stringify(references));
        for (const name of ["empty_collection", "drop_collection"]) {
          const refused = await server.call(name, { uid: collectionUid });
          assert.equal(refused.isError, true, `${name}: ${refused.text}`);
          assert.match(refused.text, /409[\s\S]*Collection is still referenced/);
          // The old confirmReferences is gone (Portal stopped reading it in #1073): refused by name
          const old = await server.call(name, { uid: collectionUid, confirmReferences: true });
          assert.equal(old.isError, true, `${name}: ${old.text}`);
          assert.match(old.text, /unknown param confirmReferences/);
        }

        // Dropping the other collection takes the pointing fact with it
        const droppedOther = await ok("drop_collection", { uid: otherUid });
        assert.equal(droppedOther.deletedCollection.uid, otherUid);
        otherUid = undefined;
        const emptied = await ok("empty_collection", { uid: collectionUid });
        assert.ok(emptied.deletedFactCount >= 3, JSON.stringify(emptied));
        const dropped = await ok("drop_collection", { uid: collectionUid });
        assert.equal(dropped.deletedCollection.uid, collectionUid);
        collectionUid = undefined;
      });
    });
  });
}
