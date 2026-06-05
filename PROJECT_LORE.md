# Project Lore

Non-obvious context for future sessions. Each entry: one-line rule, *why*.
Inclusion test: would a future session waste time, repeat a mistake, or
make a wrong choice without this?

## Invariants
- All MCP client methods must call `ensureAuthenticated()` before API calls — *why: auth token may be expired; the interceptor handles refresh but only if the initial request includes a valid token*
- Server `instructions` and each tool `description` must stay under 2KB — *why: Claude Code client truncates at 2KB; critical content must be front-loaded*
- Optional tool params that map to Portal `additionalFields` must use flat keys matching Archivist's `finalFact` interface — *why: nested objects won't spread correctly; Portal destructures the three UIDs and spreads the rest as `additionalFields`, which Archivist merges over defaults with `...additionalFields`*
- Model pipeline tools must wrap bodies to match Portal's destructuring: scaffold sends `{ spec, payload, options? }`, preview sends `{ model }`, persist sends `{ drafts }` — *why: Portal controllers destructure these exact keys; unwrapped payloads cause silent failures or 400s*

## Gotchas
- The server `instructions` field is near capacity (~1900/2048 bytes) — adding new tool references typically requires trimming other sections — *why: each new tool added to the TRAVERSAL PATTERN section pushes the total up; budget ~50-80 bytes per tool mention and plan to cut elsewhere*
- `scaffold_model` routes to Archivist (via `PushActions.SCAFFOLD`), not Clarity — *why: unlike preview/persist which route through Clarity, scaffold bypasses it entirely; debugging model pipeline issues requires checking the right service*

## Glossary
- GEL (Gellish Expression Language) — *why: the query language for the knowledge graph, uses `LH > REL > RH` (subject > predicate > object) syntax; the execute_query tool embeds a syntax guide inline*

## Coupling
- Portal endpoint signature changes require matching MCP tool input schema updates — *why: MCP tool schemas mirror Portal DTOs directly; a mismatch causes silent failures or 400s*
- GEL spec changes require updating the execute_query tool description — *why: the inline GEL syntax guide is a snapshot of the grammar, not dynamically loaded; stale description = LLM constructs invalid queries*
- Bootstrapping UID changes in Archivist (`bootstrapping.ts`, `resolution.types.ts`) require updating the `instructions` field and tool descriptions — *why: UIDs (1146, 1225, 1727, 730044, etc.) are hardcoded snapshots; stale UIDs mislead LLM agents*
- PullSpec/PushSpec Zod schema changes (`websocket-contracts/pull.ts`) require updating model pipeline tool schemas — *why: MCP tool input schemas for scaffold/preview/persist are snapshots of the Zod-defined shapes; stale schemas = broken authoring pipeline*

## Do-not-touch
