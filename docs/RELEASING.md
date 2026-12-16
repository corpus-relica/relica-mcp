# Releasing relica-mcp

For maintainers. relica-mcp is published to npmjs as the unscoped, public
package `relica-mcp`; users run it with `npx -y relica-mcp`. Nothing on this
page is needed to use the server.

## Before you start

- An npmjs account that may publish `relica-mcp`, logged in: `npm login`.
  `npm whoami --registry https://registry.npmjs.org/` answers your name.
- `npm install` in the checkout (the build needs the dev dependencies).

## A release

1. **Version.** `npm version X.Y.Z --no-git-tag-version` sets it in
   `package.json` and `package-lock.json`. The server reports this version
   to MCP clients. Follow semver: a tool, parameter or answer that changes
   or goes away is a major version.
2. **CHANGELOG.md.** Add `## X.Y.Z` at the top, with what changed for users.
3. **Tests.** `npm test`, then `npm run test:live` against a running Relica,
   once with `RELICA_API_TOKEN` and once with `RELICA_USERNAME` and
   `RELICA_PASSWORD` (each mode is skipped when its settings are missing).
4. **What would be published.** `npm pack --dry-run`: `dist/`, `LICENSE`,
   `NOTICE`, `README.md`, `CHANGELOG.md` and `package.json`, nothing else.
   `test/publish-config.test.mjs` checks the list.
5. **Run it as a user would.** `npm pack` writes `relica-mcp-X.Y.Z.tgz`. In
   an empty folder outside the checkout, add it to Claude Code the way the
   README does, with the tarball in place of the package:
   `claude mcp add relica-check -e RELICA_BASE_URL=… -e RELICA_API_TOKEN=… -- npx -y --package=/path/to/relica-mcp-X.Y.Z.tgz relica-mcp`.
   `claude mcp get relica-check` should say Connected; ask a session to
   search for something, then `claude mcp remove relica-check`. (`npx`
   takes a tarball only with `--package`: given as the command, the path
   is run as a program and fails.)
6. **Commit** the version, the lockfile and the CHANGELOG.
7. **Publish.** `npm publish` from the checkout. `prepack` builds first, so
   the package always holds a fresh `dist`. npm may ask you to sign in
   through the browser. A first version can take a few minutes to show on
   npmjs. Then, in an empty folder, `npx -y relica-mcp@X.Y.Z` against a
   running Relica, as in step 5.
8. **Tag** the commit `vX.Y.Z` and push the branch and the tag.

A version can't be published twice, and npmjs allows an unpublish only
within 72 hours; a broken release is fixed with the next version (and
`npm deprecate relica-mcp@X.Y.Z "<why>"` on the broken one).
