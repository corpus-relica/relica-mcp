# Project Lore

Non-obvious context for future sessions. Each entry: one-line rule, *why*.
Inclusion test: would a future session waste time, repeat a mistake, or
make a wrong choice without this?

## Invariants
- All MCP client methods must call `ensureAuthenticated()` before API calls — *why: auth token may be expired; the interceptor handles refresh but only if the initial request includes a valid token*
- Server `instructions` and each tool `description` must stay under 2KB — *why: Claude Code client truncates at 2KB; critical content must be front-loaded*
- New client methods for Portal REST handlers that answer `{success:false, error}` should pass `response.data` through `unwrapPortal` (`src/search.ts`); only `searchText`, `searchByUID`, `previewModel` and `submitFactBatch` do so far — *why: Portal answers failures as HTTP 200, so axios doesn't throw and a failure otherwise reaches the LLM as a normal-looking result; check `success === false`, since hybrid search answers `{hits}` with no `success` key*
- Optional tool params that map to Portal `additionalFields` must use flat keys matching Archivist's `finalFact` interface — *why: nested objects won't spread correctly; Portal destructures the three UIDs and spreads the rest as `additionalFields`, which Archivist merges over defaults with `...additionalFields`*
- Model pipeline tools must wrap bodies to match Portal's destructuring: scaffold sends `{ spec, payload, options? }`, preview sends `{ model: { ...payload, modelType } }` (`buildPreviewBody`, `src/modelling.ts`), persist sends `{ drafts }` — *why: Portal controllers destructure these exact keys; unwrapped payloads cause silent failures or 400s*
- Always verify facts don't exist before creating them in e2e tests — *why: duplicate triples cause ungrounding on delete; `unrelate_fact` matches by triple not fact_uid, so deleting a duplicate removes the original bootstrapping fact, leaving the entity unrecoverable via API*

## Gotchas
- The server `instructions` field is near capacity (2003/2048 bytes, measured in UTF-8 bytes — `—`/`→` are 3 each) — adding new tool references typically requires trimming other sections — *why: each new tool added to the TRAVERSAL PATTERN section pushes the total up; it had silently drifted to 2183 before #20; measure the rendered string, not characters*
- `scaffold_model` routes to Archivist (via `PushActions.SCAFFOLD`), not Clarity — *why: unlike preview/persist which route through Clarity, scaffold bypasses it entirely; debugging model pipeline issues requires checking the right service*
- `preview_model` and `scaffold_model` are different pipelines: preview takes a typed form payload, scaffold a PullSpec, and their outputs aren't interchangeable — *why: Clarity2 refuses an untagged model since systema-relica#1106; a preview's facts are written with `submit_fact_batch`, scaffold's drafts with `persist_model`*
- Portal's `modelling/persist-facts` is WebSocket-only; `submit_fact_batch` (`POST /fact/submit-batch`) is its REST equivalent — *why: both reach Archivist's `submitBinaryFacts`, which resolves temp UIDs 1–100 across the batch; only the `facts:persisted` broadcast differs, so don't look for (or add) a REST persist-facts route*
- A preview whose validation fails is a normal answer (`validation.valid: false`, `facts: []`, no `factCheck`); only a payload that doesn't match its schema is `{success:false}` — *why: tests and descriptions that expect every bad payload to be a tool error are wrong for missing picks ("Pick the relation.")*
- Every modelling payload requires `meta.collection: {uid, name}`; nothing fills it in — *why: the zod schemas require it and Clarity2 writes the facts there; the caller picks it (e.g. via `get_entity_collections`)*
- `unrelate_fact` matches by triple (lh_object_uid, rel_type_uid, rh_object_uid), not by fact_uid — deletes an arbitrary visible match (Archivist `unrelateByTriple`: `LIMIT 1`, no `ORDER BY`) — *why: if duplicates exist, cleanup can remove the original fact instead of the duplicate; in #12 this ungrounded an entity, with no API recovery path*
- Claude Code's `relica` MCP server runs this repo's `dist/index.js` — *why: `npm run build` changes the live tool for the next session, while the current session keeps the old code until restart; test new tool behaviour by driving `dist/index.js` over stdio (as `test/live.test.mjs` does), not through the session's `mcp__relica__*` tools*
- Neither the server nor `npm run test:live` reads `.env` — *why: credentials must be exported (`RELICA_BASE_URL`, `RELICA_EMAIL`/`RELICA_PASSWORD` or `RELICA_API_TOKEN`) or passed with `node --env-file`; otherwise every live test mode is skipped and the run still passes*
- Generated data imported by `src/` must be a `.ts` module, not `.json` (as `src/modelling-schemas.ts` is) — *why: with `module: ES2022`, tsc refuses the `with { type: "json" }` import attributes Node's ESM needs, so a `.json` import breaks either the build or the runtime*

## Glossary
- GEL (Gellish Expression Language) — *why: the query language for the knowledge graph, uses `LH > REL > RH` (subject > predicate > object) syntax; the execute_query tool embeds a syntax guide inline*

## Coupling
- Portal endpoint signature changes require matching MCP tool input schema updates — *why: MCP tool schemas mirror Portal DTOs directly; a mismatch causes silent failures or 400s*
- GEL spec changes require updating the execute_query tool description — *why: the inline GEL syntax guide is a snapshot of the grammar, not dynamically loaded; stale description = LLM constructs invalid queries*
- Bootstrapping UID changes in Archivist (`bootstrapping.ts`, `resolution.types.ts`) require updating the `instructions` field and tool descriptions — *why: UIDs (1146, 1225, 1727, 730044, etc.) are hardcoded snapshots; stale UIDs mislead LLM agents*
- PullSpec/PushSpec Zod schema changes (`websocket-contracts/pull.ts`) require updating raw-draft tool schemas — *why: MCP tool input schemas for scaffold/persist are snapshots of the Zod-defined shapes; stale schemas = broken authoring pipeline*
- Portal `parseHybridSearchParams` (`portal/src/search/search-filter.ts`) and the hybrid hit schema (`websocket-contracts/.../archivist/search.ts`) changes require updating `buildHybridSearchParams` and the `search_text` description — *why: the tool's params and its description of a hit (nature, category, parents, matchedVia) are snapshots of that contract*
- systema-relica `MODELLING_PAYLOAD_SCHEMAS` changes (`packages/types/src/modelling/`) require `npm run gen:schemas` and committing `src/modelling-schemas.ts` — *why: preview_model's `modelType` enum and describe_model_type's schemas and field docs are a generated snapshot (its systema-relica commit is in `MODELLING_SCHEMAS_SOURCE`); the generator reads the built `dist/cjs`, so build `@relica/types` first*
- Portal batch endpoint body shape changes (e.g. `{ facts }` key) require matching `submitFactBatch` client wrapper — *why: client wraps raw array as `{ facts }`; if Portal renames the key, client sends undefined payload silently*

## Do-not-touch
