# Ghost 👻

An open source AI coding agent for the terminal, built to run on Android (Termux, aarch64).

Ghost is a fork of [OpenCode](https://github.com/anomalyco/opencode) (originally sst/opencode), released under the MIT license.

## Status

Work in progress rebrand. Prebuilt Termux binaries and install instructions are not published yet.

## Links

- Issues: https://github.com/bello6234/ghost-agent/issues

## Configuration

Ghost reads `ghost.json` / `ghost.jsonc` and a `.ghost/` directory (agents, commands, skills, plugins, tools, themes).
Legacy `opencode.json` and `.opencode/` files are still read, and old OpenCode data and config directories are copied on first launch.
Environment variables use the `GHOST_` prefix (`OPENCODE_` variables are still accepted).

## Attribution and licensing

- Original work: Copyright (c) 2025 opencode, MIT license.
- Modifications: Copyright (c) 2026 GHOST 👻, MIT license.
- The full license text is in [LICENSE](LICENSE). The upstream notice is kept as required.
- Ghost is not affiliated with or endorsed by the OpenCode project or its authors.
- The OpenCode name, logo and domains are not used as Ghost branding.

## Hosted services

Ghost can still connect to OpenCode Zen and OpenCode Go (provider id `opencode`) and to the OpenCode models catalog.
Those are third-party services run by the OpenCode team; their terms apply and may restrict non-OpenCode clients.
Other providers and local models work independently of them.
