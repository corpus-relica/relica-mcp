# Contributing to Relica MCP

Thanks for your interest. Relica MCP is part of [Systema Relica](https://github.com/corpus-relica/systema-relica); the project is early and largely built by one person, so outside eyes are genuinely valuable, including "I don't get it."

## Issues and discussion

Open a [GitHub issue](https://github.com/corpus-relica/relica-mcp/issues) for bugs, questions, confusing docs, or ideas. For anything larger than a small fix, open an issue before writing code.

## Issue numbers in the history

Until its public release relica-mcp used other trackers. Issue numbers in commits, and in the CHANGELOG entries that describe work from before the release, refer to relica-mcp's private tracker, or, for work from December 2026 on (`#36`, `#61`, `#8` and the like), to Systema Relica's tracker, where references name `systema-relica-public#N`. `git blame` shows when a line was written.

## Pull requests and the CLA

Relica MCP is licensed under the [Apache License 2.0](LICENSE). To keep licensing consistent across the Systema Relica projects, **pull requests require a signed Contributor License Agreement** with Ad Specmentis Foundation. You keep the copyright to your work.

The CLA process is being set up. Until it is in place, pull requests can be opened and discussed but won't be merged. If you'd like to contribute, open an issue or email xtof@relica.io.

## Ground rules

- Read [docs/design-notes.md](docs/design-notes.md): the rules for changing the server, and what to update when systema-relica changes.
- Run the build and tests before opening a PR.
- Never commit secrets or tokens, including in docs and examples.
