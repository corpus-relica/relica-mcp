# Project Lore

Non-obvious context for future sessions. Each entry: one-line rule, *why*.
Inclusion test: would a future session waste time, repeat a mistake, or
make a wrong choice without this?

## Invariants
- All MCP client methods must call `ensureAuthenticated()` before API calls — *why: auth token may be expired; the interceptor handles refresh but only if the initial request includes a valid token*

## Gotchas

## Glossary
- GEL (Gellish Expression Language) — *why: the query language for the knowledge graph, uses `LH > REL > RH` (subject > predicate > object) syntax; the execute_query tool embeds a syntax guide inline*

## Coupling
- Portal endpoint signature changes require matching MCP tool input schema updates — *why: MCP tool schemas mirror Portal DTOs directly; a mismatch causes silent failures or 400s*
- GEL spec changes require updating the execute_query tool description — *why: the inline GEL syntax guide is a snapshot of the grammar, not dynamically loaded; stale description = LLM constructs invalid queries*

## Do-not-touch
