# Design notes

Rules for changing relica-mcp, and the facts about Portal behind them. Where a test checks a rule, its name follows the rule: `npm test` fails when that rule is broken. The rest you follow by hand.

Paths in [systema-relica](https://github.com/corpus-relica/systema-relica) are from the repository root, for example `packages/portal/src/...`.

## Client methods

- **Every `RelicaAPIClient` method that calls Portal awaits `ensureAuthenticated()` before its first request.** The 401 interceptor renews an expired token, but only for a request that carried one. Exempt: the sign-in itself, the interceptor in the constructor and `healthCheck` (Portal answers `/health` without a token). Test: `test/client-auth.test.mjs`.
- **A client method for a Portal REST route passes `response.data` through `unwrapPortal` (`src/search.ts`).** Portal answers a failure as HTTP 200 with `{success: false, error}`, so axios doesn't throw, and without the unwrap the failure reaches the agent as a normal-looking result. `unwrapPortal` throws only on `success === false`, because some answers, such as hybrid search's `{hits}`, have no `success` key. Two exceptions:
  - `submitModel` does not unwrap: `/model/submit` answers `refused` and `uncertain` as HTTP 201 with `success: false`, and the agent needs them as data.
  - `unrelateFact` goes through `unrelateAnswer` (`src/fact-delete.ts`): when several visible facts match the triple, `/fact/unrelate` deletes nothing and answers `success: false` with `matches`, which the agent needs as data to pick one for `delete_fact`.
- **Optional tool params that become Portal's `additionalFields` are flat keys** named as in Archivist's `finalFact`. Portal takes the three UIDs out of the body and passes the rest on as `additionalFields`, which Archivist spreads over its defaults, so a nested object doesn't land where it should.
- **`submitFactBatch` sends `{facts: [...]}`,** the body `POST /fact/submit-batch` reads. If Portal renames the key, the client sends nothing usable and nothing fails loudly.

## How Portal answers

- **`dry_run_script`, `commit_script` and `submit_model` answer HTTP 201 for a failing step (`ok: false`, `failedStep`) and for a `refused` or `uncertain` commit or submit.** These reach the agent as normal results, so tests and descriptions check `ok` and `outcome`, never the status. An `uncertain` commit or submit may have written: the agent must look at the graph before trying again, or every new thing is made twice.
- **`dry_run_method` and `invoke_method` answer 422 when the method fails,** which axios throws.
- **A preview whose validation fails is a normal answer** (`validation.valid: false`, `facts: []`, no `factCheck`). Only a payload that doesn't match its schema is `{success: false}`. A missing pick ("Pick the relation.") is the first kind, not a tool error.
- **`unrelate_fact` matches by triple, not by fact UID.** When several visible facts share the triple, nothing is deleted and the answer lists them as `matches`; `delete_fact` then deletes one by its fact UID. Archivist refuses duplicate facts at create, so a shared triple is a thing's name facts (each relates the thing to itself, and two different synonyms are allowed). The live test reaches `matches` that way.

## The model pipelines

- **`preview_model` and `scaffold_model` are different pipelines, and their outputs don't mix.** `preview_model` takes a typed form payload and goes through Clarity2; what it previews is written with `submit_model` (the same payload plus the preview's `key`). `scaffold_model` takes a PullSpec and goes to Archivist directly (`PushActions.SCAFFOLD`), not through Clarity2; its drafts are written raw with `persist_model`. When debugging, look in the service the pipeline actually uses.
- **Request bodies match what Portal's controllers take apart:** scaffold sends `{spec, payload, options?}`, preview sends `{model: {...payload, modelType}}` (`buildPreviewBody`, `src/modelling.ts`), submit sends `{model: {...payload, modelType}, previewKey}` (`buildSubmitBody`), persist sends `{drafts}`. A body in another shape fails with a 400 or silently does nothing.
- **Every modelling payload needs `meta.collection: {uid, name}`, and nothing fills it in.** The schemas require it and Clarity2 writes the facts into that collection. The caller picks it, for example with `get_entity_collections`.
- **There is no REST route for Portal's `modelling/persist-facts`; `submit_fact_batch` (`POST /fact/submit-batch`) does the same over REST.** Both reach Archivist's `submitBinaryFacts`, which resolves temporary UIDs 1–99 across the batch. Don't add a REST persist-facts route.

## Tools and their texts

- **The server `instructions` and every tool `description` stay under 2 KB (2048 bytes, UTF-8).** Claude Code cuts them off at 2 KB, so put what matters first. Measure the rendered string in bytes, not characters: `—` and `→` are 3 bytes each. The instructions sit just under the limit, so naming one more tool in them usually means trimming something else. Test: `test/budget.test.mjs`.
- **The raw write tools (`relate_fact`, `unrelate_fact`, `submit_fact_batch`, `scaffold_model`, `persist_model`, `delete_entity`, `delete_fact`; `src/raw-writes.ts`) are neither listed nor callable unless the server runs with `RELICA_MCP_RAW_WRITES=1`,** because they skip the checks the forms and methods make. No tool listed without them may name one: the agent would be sent to a tool it can't call. Test: `test/budget.test.mjs` ("raw writes").
- **A tool refuses any argument its `inputSchema` doesn't define,** before the handler runs (`unknownArgError`, `src/tool-args.ts`). A handler that refuses an undeclared argument with its own, more useful message needs that key in `TOOL_REFUSES`, as `define_method`'s `methodUid` and `update_method`'s `FIXED_FIELDS` are; otherwise its message never shows. Test: `test/tool-args.test.mjs`.

## UIDs

- **A UID is text everywhere.** A new UID parameter is declared with `uidSchema(...)` or `uidListSchema(...)` (`src/uid.ts`), a client method types it `Uid`, and a request path puts it in only through `pathUid`. Portal refuses a UID sent as a JSON number; a number value's UID (`"#34E-1"` is 3.4) has no number form; and a bare `#` in a path starts the URL fragment and cuts the UID off. The CallTool handler finds UID params by their `UID_PATTERN` (`uidArgError`), so a UID param declared any other way is never checked. Test: `test/uid-args.test.mjs` (a UID-named param without the pattern, or a path value without `pathUid`, fails it).

## Live tests

`npm run test:live` runs against a real Portal.

- **A live test that writes writes only into an owned collection it creates, and drops it in `after`,** as the "writing" block does. A drop removes only what was added in that collection, so a write anywhere else stays behind; `after` runs even when a test fails.
- **A live test that defines methods removes them in `after`, callers first, before the collection is dropped,** as the "method authoring" block does. Method definitions are global, not in any collection, so a drop leaves them offered to every caller, and a method another method still calls can't be removed.
- **Neither the server nor `npm run test:live` reads `.env`.** Export the credentials (`RELICA_BASE_URL`, `RELICA_USERNAME` and `RELICA_PASSWORD`, or `RELICA_API_TOKEN`) or pass them with `node --env-file`. Without them every live auth mode is skipped and the run still passes.

## Build

- **Generated data that `src/` imports is a `.ts` module, not `.json`** (as `src/modelling-schemas.ts` is). With `module: ES2022`, tsc refuses the `with { type: "json" }` import attribute Node's ESM needs, so a `.json` import breaks either the build or the run.

## Packaging and the README

- **The npm package holds the built server and its notices only** (`files` in `package.json`; `prepack` builds first). Anything else in the checkout, local settings included, stays out. Test: `test/publish-config.test.mjs`.
- **Where Relica is and how to sign in are read in `src/config.ts`** (`RELICA_MCP_RAW_WRITES` in `src/raw-writes.ts`). Every `RELICA_*` setting the server reads is documented in the README; the README and `.env.example` name no setting the server doesn't read. Test: `test/readme.test.mjs`, which also checks the README's ports (2204 and 8204, never Archivist's 3000), its `npx -y relica-mcp` examples and its links.
- Releasing: [RELEASING.md](RELEASING.md).

## Snapshots of systema-relica

Much of this server restates what systema-relica decides: tool schemas mirror Portal's request shapes, and descriptions state Archivist's rules. Nothing updates them for you. When one of these changes in systema-relica, update the matching part here, or the agent gets wrong instructions, silent failures or 400s.

| When this changes in systema-relica | Update here |
|---|---|
| A Portal endpoint's request shape | The tool's `inputSchema` and its client method |
| The GEL grammar | `execute_query`'s description, which carries a syntax guide |
| The bootstrapping UIDs (`packages/archivist/src/bootstrapping.ts`, `packages/archivist/src/method-runtime/resolution/resolution.types.ts`) | The `instructions` and the tool descriptions that name UIDs (1146, 1225, 1727, 730044 …) |
| PullSpec / PushSpec (`packages/websocket-contracts/src/services/archivist/pull.ts`) | The `scaffold_model` and `persist_model` schemas |
| Hybrid search params and hits (`parseHybridSearchParams` in `packages/portal/src/search/search-filter.ts`; `packages/websocket-contracts/src/services/archivist/search.ts`) | `buildHybridSearchParams` and `search_text`'s description (nature, category, parents, matchedVia) |
| `MODELLING_PAYLOAD_SCHEMAS` (`packages/types/src/modelling/`) | Build `@relica/types` there, run `npm run gen:schemas`, commit `src/modelling-schemas.ts` (its source commit is in `MODELLING_SCHEMAS_SOURCE`); this drives `preview_model`'s `modelType` list and `describe_model_type` |
| Method scripts (`MethodScriptStepSchema`, `MAX_SCRIPT_STEPS`, the dry-run and commit result schemas in `packages/websocket-contracts/src/services/archivist/method.ts`) | `src/methods.ts`, `SCRIPT_STEPS_SCHEMA` and the script tools' descriptions (the step shape, the 500-step limit, the outcomes and reasons) |
| `SubmitModelResult` / `SubmitModelRequest` (`packages/websocket-contracts/src/services/clarity.ts`) and the submit gate (`packages/clarity2/src/orchestration/submit-gate.ts`) | `buildSubmitBody` and `submit_model`'s description (outcomes, refusal reasons, the `previewKey` rule) |
| Who may drop or empty a collection (`mayDropOrEmpty`, `packages/archivist/src/entity-retrieval/entity-retrieval.service.ts`) and Portal's collection marks (`markCollections`) | The descriptions of `get_entity_collections` and the collection tools (`isOwned`, not `isPublic`, not `isDefault`; admins; where methods may write) |
| Entity delete (`deleteEntity` and `assertLeavesOthersDefined`, `packages/archivist/src/entity/entity.service.ts`) | `delete_entity`'s description (what goes, the all-or-nothing 403, the last-definition refusal) |
| Fact delete (`packages/archivist/src/fact/grounding.ts`, `unrelateByTriple`'s `matches` in `packages/archivist/src/fact/fact.service.ts`, `POST /fact/unrelate` and `DELETE /fact/:uid` in `packages/portal/src/facts/facts.controller.ts`) | `unrelateAnswer` (`src/fact-delete.ts`) and the `unrelate_fact` / `delete_fact` descriptions |
| Method authoring (`packages/archivist/src/method-runtime/authoring/method-authoring-gate.ts`, `mount-check.ts`, `packages/archivist/src/method-runtime/dsl/bracket-metadata.ts`, the syntax in `method-dsl-parser.ts`; `MethodDefineInput`, `MethodUpdateInput`, `MethodAuthorPreview`, `MethodAuthorResult` in `packages/websocket-contracts/src/services/archivist/method.ts`) | `src/method-authoring.ts` and the `*_method` authoring tools' descriptions (body fields, refusals, outcomes, bracket keys, the DSL example in `preview_method`) |
| The pull grammar (`packages/archivist/src/pull/pull.types.ts`, `pull.parse.ts` `ALLOWED_FIELD_COLUMNS` / `RECURSE_STEP_KEYS`, `pull.recursion.ts` `MAX_RECURSE_NODES` / `MAX_RECURSE_DEPTH`) | `pull_model`'s description (directives, `_field` columns, the root-field rule, `_recurse` caps, the answer marks `_truncated`, `_pull`, `_loop`); the read-only `pull_model` live tests check the answer's shape |
| `POST /fact/submit-batch`'s body key | `submitFactBatch` |

## Glossary

- **GEL** (Gellish Expression Language): the graph's query language, written `LH > REL > RH` (subject > relation > object). `execute_query`'s description carries a short syntax guide.
