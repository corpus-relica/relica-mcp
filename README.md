# Relica MCP Server

Model Context Protocol (MCP) server for Systema Relica API, providing Claude with direct access to your semantic knowledge graphs.

## Features

This MCP exposes your Relica API as tools that Claude can use:

- **Search**: Ranked, typo-tolerant name search (one hit per thing) and UID lookup
- **Entity Operations**: Resolve, delete, get hierarchies and classifications
- **Fact Operations**: Create/delete relationships, query fact triples, manage classifications
- **Model Operations**: Pull/push semantic models, scaffold domain objects, persist facts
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

### Search
- `search_text`: Ranked, typo-tolerant search by any name (synonyms, codes, symbols included) and by meaning (a description or related word can find a thing; names come first), one hit per thing with its nature, category, definition and parents. Narrow with `kindUID` (kinds), `individualsOf` (individuals) or `collectionUID`; find values such as colours or units with `valuesOf` (e.g. `1733` for units). `limit` defaults to 10, max 100. `retrieval.vectors` says whether meaning search ran (`unavailable`: names only this time)
- `search_by_uid`: Look up specific entity by UID

### Entity Operations
- `resolve_entities`: Resolve multiple UIDs to entity information
- `get_specialization_hierarchy`: Get taxonomy hierarchy for an entity
- `get_entity_category`: Get entity category classification
- `get_entity_type`: Get entity type
- `get_entity_collections`: List all entity collections

### Fact Operations
- `get_classified_facts`: Get classification facts for an entity
- `relate_fact`: Create relationship between two entities (semantic triple)
- `unrelate_fact`: Delete relationship between entities
- `get_related_subtypes_cone`: Get facts within relation type's subtype cone
- `submit_fact_batch`: Persist batch of facts (temp UIDs 1-100 become new UIDs; also writes a `preview_model` preview)
- `get_subtypes`: Get direct subtype relationships
- `get_subtypes_cone`: Get complete subtype hierarchy

### Model Operations
- `get_model`: Get semantic model for any entity
- `get_individual_model`: Get model for individual entity
- `get_temporal_model`: Get temporal model for time-based entities
- `get_kind_model`: Get model for kind (type) entity
- `get_models_classified_as`: Get all models classified under a kind
- `pull_model`: Execute Pull spec to fetch entity with custom shape

### Modelling (typed form payloads)
- `describe_model_type`: List the 18 form payload types, or give one type's JSON Schema and field meanings
- `preview_model`: Preview the facts a form payload (`modelType` + `payload`) would write, with Clarity2's validation and Archivist's dry-run fact check; nothing is written
- To write a preview, pass its `facts` to `submit_fact_batch`

Every payload needs `meta.collection: {uid, name}`, the collection its facts go to.

### Raw drafts
- `scaffold_model`: Transform domain object to fact drafts
- `persist_model`: Persist fact drafts to database (upsert)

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
Claude: [uses search_text with "m", valuesOf: 1733]

User: "Show me the semantic model for entity 1000000022"
Claude: [uses get_model with uid: 1000000022]

User: "Create a relationship: entity 123 'is classified as' entity 456"
Claude: [uses relate_fact with lh_object_uid: 123, rel_type_uid: 1225, rh_object_uid: 456]
```

## Development

```bash
# Watch mode for development
npm run dev

# Build
npm run build

# Unit tests
npm test

# Live tests against a running Portal (read-only; each auth mode runs
# only if its credentials are set: RELICA_EMAIL + RELICA_PASSWORD,
# RELICA_API_TOKEN; RELICA_BASE_URL defaults to http://localhost:2204)
npm run test:live

# Regenerate src/modelling-schemas.ts (the payload shapes preview_model and
# describe_model_type use) from systema-relica's MODELLING_PAYLOAD_SCHEMAS.
# Build @relica/types there first; the checkout defaults to ../systema-relica
# (or pass a path, or set SYSTEMA_RELICA_DIR).
npm run gen:schemas

# Run directly
npm start
```

## Troubleshooting

**Authentication Issues**: Verify your email and password are correct in the config. The server authenticates on first API call.

**Connection Refused**: Ensure your Relica API is running on the configured base URL.

**Tool Not Found**: After config changes, restart Claude Desktop/Cline completely.

## Architecture

The MCP server:
1. Authenticates with Relica API using provided credentials
2. Stores access token for subsequent requests
3. Exposes API endpoints as MCP tools with proper schemas
4. Handles errors and returns formatted responses to Claude

All tools require authentication except `health_check`.
