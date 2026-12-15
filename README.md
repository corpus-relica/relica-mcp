# Relica MCP Server

Model Context Protocol (MCP) server for Systema Relica API, providing Claude with direct access to your semantic knowledge graphs.

## Features

This MCP exposes your Relica API as tools that Claude can use:

- **Search**: Ranked, typo-tolerant name search (one hit per thing) and UID lookup
- **Entity Operations**: Resolve, delete, get hierarchies and classifications
- **Fact Operations**: Query fact triples and classifications
- **Model Operations**: Get semantic models, or pull several relations and whole chains in one call; preview a modelling form payload and submit it through the server's checks
- **Methods**: List an entity's methods, dry-run calls and scripts, commit a reviewed script; admins define, update and remove methods through the server's checks
- **Checked writes only**: tools that write raw facts are off unless `RELICA_MCP_RAW_WRITES=1`
- **Collections**: Create, empty and drop collections you own, a place for experiments
- **Kinds**: Query and filter entity kinds (types)
- **Environment**: Retrieve environment information

## Installation

```bash
cd relica-mcp
npm install
npm run build
```

## Configuration

The MCP server requires three environment variables:

- `RELICA_BASE_URL`: Your Relica API base URL (default: `http://localhost:3000`)
- `RELICA_EMAIL`: Your Relica account email
- `RELICA_PASSWORD`: Your Relica account password

Optional:

- `RELICA_API_TOKEN`: Sign in with an API token instead of email and password
- `RELICA_MCP_RAW_WRITES`: `1` (or `true`) lists and allows the raw write tools (see [Raw writes](#raw-writes)). Leave it unset for agents

### For Claude Desktop

Add to your Claude Desktop config file:

**MacOS**: `~/Library/Application Support/Claude/claude_desktop_config.json`
**Windows**: `%APPDATA%/Claude/claude_desktop_config.json`

```json
{
  "mcpServers": {
    "relica": {
      "command": "node",
      "args": ["/absolute/path/to/relica-mcp/dist/index.js"],
      "env": {
        "RELICA_BASE_URL": "http://localhost:3000",
        "RELICA_EMAIL": "your-email@example.com",
        "RELICA_PASSWORD": "your-password"
      }
    }
  }
}
```

### For Cline (VS Code)

Add to Cline MCP settings:

```json
{
  "mcpServers": {
    "relica": {
      "command": "node",
      "args": ["/absolute/path/to/relica-mcp/dist/index.js"],
      "env": {
        "RELICA_BASE_URL": "http://localhost:3000",
        "RELICA_EMAIL": "your-email@example.com",
        "RELICA_PASSWORD": "your-password"
      }
    }
  }
}
```

## Available Tools

Every tool refuses an argument it doesn't define, naming it and suggesting a param that differs only in case (`unknown param kindUID for search_text; did you mean kindUid?`), so a misspelt filter is an error rather than an unfiltered answer.

UIDs are text: digits (`"730044"`), or for a number value `#` and the number as written (`"#34E-1"` is 3.4, `"#340E-2"` is 3.40). A UID sent as a JSON number is refused with a message saying to send it in quotes (Portal refuses one too).

### Search
- `search_text`: Ranked, typo-tolerant search by any name (synonyms, codes, symbols included) and by meaning (a description or related word can find a thing; names come first), one hit per thing with its nature, category, definition and parents. Narrow with `kindUid` (kinds), `individualsOf` (individuals) or `collectionUid`; find values such as colours or units with `valuesOf` (e.g. `"1733"` for units). `limit` defaults to 10, max 100. `retrieval.vectors` says whether meaning search ran (`unavailable`: names only this time)
- `search_by_uid`: Look up specific entity by UID

### Entity Operations
- `resolve_entities`: Resolve multiple UIDs to entity information
- `get_specialization_hierarchy`: Get taxonomy hierarchy for an entity
- `get_entity_category`: Get entity category classification
- `get_entity_type`: Get entity type
- `get_entity_collections`: The collections you can see, each marked `isOwned`, `isDefault`, `isPublic` and `writable`

### Fact Operations
- `get_classified_facts`: Get classification facts for an entity
- `get_related_subtypes_cone`: Get facts within relation type's subtype cone
- `get_subtypes`: Get direct subtype relationships
- `get_subtypes_cone`: Get complete subtype hierarchy

### Model Operations
- `get_model`: Get semantic model for any entity
- `get_individual_model`: Get model for individual entity
- `get_temporal_model`: Get temporal model for time-based entities
- `get_kind_model`: Get model for kind (type) entity
- `get_models_classified_as`: Get all models classified under a kind
- `pull_model`: Follow several relations from one entity in one call, as a nested answer shaped by a spec. `_recurse` follows a chain or tree of any length (an `occurs before` sequence, a part tree), up to 500 steps and 2000 things; `_pull.truncated` on the root says whether a cap cut it

### Modelling (typed form payloads)
- `describe_model_type`: List the 18 form payload types, or give one type's JSON Schema and field meanings
- `preview_model`: Preview the facts a form payload (`modelType` + `payload`) would write, with Clarity2's validation, Archivist's dry-run fact check and a `key`; nothing is written
- `submit_model`: Write a previewed payload. Send the same `modelType` and `payload` with the preview's `key` (required). Clarity2 previews it again and writes nothing if validation fails, there are no facts, Archivist rejects a fact, or the facts changed since the preview. `outcome` is `written` (`factIds`), `refused` (`reasons`) or `uncertain` (look before submitting again)

Every payload needs `meta.collection: {uid, name}`, the collection its facts go to: your default or one you own. New things take temporary UIDs 1–99.

### Methods
Methods are defined in the graph. The checked way to write individuals is a script: list the methods, dry-run the script, review it, commit it.

- `list_methods`: The methods an entity offers. A kind is offered its own methods (`create`, `createKind`, `rename` …); `forIndividuals: true` on a kind lists what its individuals are offered (`makePartOf`, `addQualifiedAspect` …). A call on the wrong side is refused
- `list_all_methods`: Every method definition, with the kind it's mounted on and its side (`wiringType`: `static` for the kind, `instance` for its individuals)
- `dry_run_method`: What one call would write (`wouldCreate`, `wouldDelete`, `returnMap`, Submit's `validation`); nothing is written
- `dry_run_script`: Dry-run up to 500 steps `{let?, target, method, args?}` as one run; later steps refer to earlier ones as `$name` / `$name.key`. Answers `ok`, each step's results, the totals, `validation` and, when `ok`, a `key`. A failing step is part of the answer (`ok: false`, `failedStep`), not an error
- `commit_script`: Run the same steps again with the dry run's `key`, all or nothing. `outcome` is `committed`, `refused` (nothing written; `reason` `failed-step`, `changed` (dry-run again), `invalid`, `timeout` or `busy`) or `uncertain` (check the graph before committing again: a blind retry makes every new thing twice)
- `invoke_method`: Call one method and write what it does, all or nothing, checked like Submit (a one-step script without the review)

A dry run's new UIDs are burned: the commit mints different ones. `collectionUid` must be your default or a collection you own.

### Method authoring (admin only)
Method definitions are global: every caller is offered them, whatever the collection. Preview first, then send the same input with the preview's `key`. A non-admin gets 403.

- `preview_method`: Check a define, update or remove (`action`); nothing is written. Answers `mounts`, `reasons` (each one refuses: a DSL that doesn't parse, an unknown bracket key, an `invoke:` of no mounted method, a duplicate name on that kind and side, a mount the method's relations don't allow, a remove while another method calls it), `warnings` and, when nothing refuses, a `key`. Its description carries the DSL basics
- `define_method`: Define a method on a kind; `isStatic: true` for the kind itself (1727), otherwise for its individuals (2069)
- `update_method`: Change a method's `dsl`, `params`, `returns` or `description` (not its name, kind or side)
- `remove_method`: Remove a method

The writes answer `outcome` `written`, `refused` (nothing written; `reason` `invalid` with `reasons`, or `changed`: preview again) or `uncertain` (check `list_all_methods` before trying again).

### Raw writes
Off unless the server runs with `RELICA_MCP_RAW_WRITES=1`: these skip the checks the forms and methods make, so they are neither listed nor callable by default. Calling one while off is an error naming the checked way to do it.

- `relate_fact`: Create one fact (semantic triple)
- `unrelate_fact`: Delete a fact by its triple. When several facts you can see share it (a thing's synonyms do), it deletes nothing and answers `matches`, each with its fact UID
- `delete_fact`: Delete one fact by its fact UID, e.g. one of `unrelate_fact`'s `matches`
- `submit_fact_batch`: Persist a batch of facts (temp UIDs 1–99 become new UIDs)
- `scaffold_model`: Transform domain object to fact drafts
- `persist_model`: Persist fact drafts to database (upsert)
- `delete_entity`: Delete whole things and every fact they take part in. Without `confirm: true` it only reports the visible facts that would go

Archivist refuses any of these deletes that would leave a thing with no supertype or classification while other facts still mention it; give it its new one first (`reclassify` / `changeSupertype`). It refuses a duplicate fact too.

### Collections
- `create_collection`: A private collection you own
- `collection_references`: Facts in other collections that use things defined only in this one
- `empty_collection`: Delete a collection's facts, keep the collection; refused while facts elsewhere use what it defines
- `drop_collection`: Delete a collection and its facts; refused while facts elsewhere use what it defines

A non-admin may empty or drop only a collection that is owned, not public and not their default. Dropping undoes only what was added in the collection: a rename, a reclassification or a method's `deprecate:` of things outside it stays.

### Kinds
- `get_kinds`: Get paginated list of kinds with sorting/filtering

### Environment
- `get_environment`: Get environment information

### System
- `health_check`: Check API health status

## Usage Examples

Once configured, Claude can use these tools naturally:

```
User: "Search for all entities related to meetings"
Claude: [uses search_text with "meeting"]

User: "Which unit is 'm'?"
Claude: [uses search_text with "m", valuesOf: "1733"]

User: "Show me the semantic model for entity 1000000022"
Claude: [uses get_model with uid: "1000000022"]

User: "Is the number 3.4 in the graph?"
Claude: [uses search_text with "3.4", valuesOf: "928233", then get_model with uid: "#34E-1"]

User: "Add 'R&D' as a synonym of research and development"
Claude: [uses describe_model_type for "name", preview_model, then submit_model
         with the preview's key]

User: "Make a cart with a wheel as its part, in a scratch collection"
Claude: [uses create_collection, list_methods with forIndividuals, dry_run_script
         (create, create, makePartOf with $references), then commit_script with its key]
```

## Development

```bash
# Watch mode for development
npm run dev

# Build
npm run build

# Unit tests, including the 2KB byte budget for the instructions and every
# tool description (raw writes on and off)
npm test

# Live tests against a running Portal. They write only into an owned
# collection they create and drop, plus, with an admin account, test methods
# they remove. Each auth mode runs only if its
# credentials are set: RELICA_EMAIL + RELICA_PASSWORD, RELICA_API_TOKEN;
# RELICA_BASE_URL defaults to http://localhost:2204
npm run test:live

# Regenerate src/modelling-schemas.ts (the payload shapes preview_model and
# describe_model_type use) from systema-relica's MODELLING_PAYLOAD_SCHEMAS.
# Build @relica/types there first; the checkout defaults to ../systema-relica-public
# (or pass a path, or set SYSTEMA_RELICA_DIR).
npm run gen:schemas

# Run directly
npm start
```

## Troubleshooting

**Authentication Issues**: Verify your email and password are correct in the config. The server authenticates on first API call.

**Connection Refused**: Ensure your Relica API is running on the configured base URL.

**Tool Not Found**: After config changes, restart Claude Desktop/Cline completely.

**Long script commits**: `dry_run_script`, `commit_script` and `submit_model` can take up to 120 s on the server. The server sets no HTTP timeout of its own; if your MCP client cuts a tool call off sooner, raise its tool-call timeout. A `commit_script` or `submit_model` cut off this way may still have written: check the graph before trying again.

**A write tool is missing**: `relate_fact`, `unrelate_fact`, `submit_fact_batch`, `scaffold_model`, `persist_model`, `delete_entity` and `delete_fact` are off by default. Write through `submit_model` or the method scripts, or set `RELICA_MCP_RAW_WRITES=1` for admin work.

## Architecture

The MCP server:
1. Authenticates with Relica API using provided credentials
2. Stores access token for subsequent requests
3. Exposes API endpoints as MCP tools with proper schemas
4. Handles errors and returns formatted responses to Claude

All tools require authentication except `health_check`.

## Contributing

Issues and discussion are welcome. Pull requests require a CLA — see [CONTRIBUTING.md](CONTRIBUTING.md).

The rules for changing the server are in [docs/design-notes.md](docs/design-notes.md).

## License

[Apache License 2.0](LICENSE) © Ad Specmentis Foundation. See [NOTICE](NOTICE).

The Systema Relica platform itself is licensed under the [AGPL-3.0](https://github.com/corpus-relica/systema-relica). This client is permissively licensed so you can build applications on Relica under whatever terms you choose.
