# Changelog

## 2.1.0

Published to npmjs: `npx -y relica-mcp` runs the server with no checkout.

- `RELICA_USERNAME` signs in with your username. `RELICA_EMAIL` still
  works, as an older name for it: Portal has always taken that value as the
  username, never as an email address.
- Missing credentials are reported with both ways to sign in:
  `RELICA_API_TOKEN`, or `RELICA_USERNAME` and `RELICA_PASSWORD`.
- The README leads with an API token and gives Claude Code
  (`claude mcp add`) and Claude Desktop setups; it documents Portal on 2204
  (Relica run from source) and 8204 (the appliance), not Archivist's 3000.

## 2.0.0

Breaking: UIDs are text, to match Systema Relica's move to text UIDs and the
Gellish 2020 library (systema-relica-public#26–#36).

- Every UID parameter is a string with a pattern: digits (`"730044"`), or for
  a number value `#` and the number as written (`"#34E-1"` is 3.4,
  `"#340E-2"` is 3.40, a different number). A UID sent as a JSON number is
  refused before any request, with a message saying to send it in quotes;
  Portal refuses one too. This covers nested UIDs (a fact batch's
  `lh_object_uid`, a script step's `target`) and the method script's
  `args`, which take UIDs as text.
- UIDs in request paths are encoded (`/model/%2334E-1`), so a `#` number
  isn't cut off at the `#`.
- Answers carry UIDs as Portal sends them, as text; `delete_entity`'s
  report no longer turns fact UIDs into numbers, and orders them as UIDs.
- Pull specs (`_via`, `_type`) and scaffold payloads (`_uid`) are shown with
  text UIDs; an empty pick in a form payload is `null`, never `0`
  (regenerated from systema-relica-public's payload schemas).
- The instructions name Gellish 2020's relations: a relation's required
  roles are 5944 and 5945 (4731 and 4733 on the 2012 library), its forward
  phrases 6066 base phrases, its inverse phrases 1986.
- `gen:schemas` reads `../systema-relica-public` by default.

Fixed: `delete_entities` (raw writes) posts to Portal's `/entities/delete`;
it posted to `/concept/entities/delete`, which doesn't exist, so it always
answered 404.

Removed: `confirmReferences` on `empty_collection` and `drop_collection`.
Systema Relica stopped reading it in #1073, so it never pushed a refused
empty or drop through; the tools now say what does: move or delete the facts
`collection_references` lists, then try again.

Migrating a client: send every UID in quotes, compare UIDs as text, never
with `Number()`, and keep `#` numbers as they are.
