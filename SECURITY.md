# Security Policy

## Threat Model & Scope

Ghost is an AI coding agent that runs locally on your device (primarily Android/Termux ARM64). It gives configured language models access to powerful tools including shell execution, filesystem read/write operations, web requests, and optional MCP servers.

### No Sandbox Isolation

Ghost does **not** sandbox tool execution.

The built-in permission system is a **UX safeguard** that helps you stay aware of and approve actions (such as running commands or editing files). It is **not** a security boundary and cannot stop a malicious or prompted command from accessing anything your Termux/OS user account can access.

If you need strong isolation, run Ghost inside a container, VM, or dedicated restricted user environment.

### Local Filesystem & Shell Execution

- Ghost runs with the privileges of your current user account (on Termux, your Termux app UID).
- Approved shell commands and file operations execute directly on the host filesystem.
- Review tool permission rules in your config (`ghost.json` / `.ghost/`) carefully before running autonomous workflows such as `/goal`.

### Server Mode & Authentication

- Server mode (`ghost serve` / `ghost web`) is **opt-in** only.
- If `GHOST_SERVER_PASSWORD` is **not** set, the server starts **unauthenticated** and prints a warning (`Warning: GHOST_SERVER_PASSWORD is not set; server is unsecured.`).
- When `GHOST_SERVER_PASSWORD` is set, HTTP Basic Auth is required (username defaults to `GHOST_SERVER_USERNAME` or `opencode`). Note that `packages/opencode/src/server/routes/instance/httpapi/middleware/authorization.ts` also accepts `?auth_token=<base64>` in query strings (avoid putting credentials in URLs that may be logged), and `packages/opencode/src/server/auth.ts` uses direct string equality (`===`) rather than constant-time comparison.
- Do **not** expose an unauthenticated Ghost server to untrusted networks or the public internet. Put a TLS-terminating reverse proxy in front of remote access; securing server deployments is the operator's responsibility.

### API Keys, Secrets & Shell RC Lookup

- Provider API keys are read from environment variables, auth storage, or config files.
- **Note on NVIDIA auto-detection:** In `packages/opencode/src/provider/provider.ts`, if `NVIDIA_API_KEY` is not already configured or exported, Ghost performs a **read-only** scan of `~/.zshrc` and `~/.bashrc` solely to look up `NVIDIA_API_KEY` for optional compaction offloading. It does not execute shell scripts or modify those files.
- Never commit `ghost.json`, auth files, `.env` files, or API keys to Git. If a key is leaked, rotate it immediately with the provider.

### External Model Providers

- Prompts, repository snippets, tool outputs, and conversation history (including auto-compaction transcripts) are sent to your configured LLM provider(s).
- If NVIDIA compaction offloading is active, conversation history sent for summarization is transmitted to NVIDIA's API (`nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b` by default). Set `GHOST_COMPACT_MODEL=main` if you do not want compaction traffic sent to a secondary provider.
- Data retention and privacy for transmitted content are governed by each provider's terms and policies.

### MCP Servers & Config Files

- External MCP servers configured by the user run outside Ghost's trust boundary and may execute arbitrary code or transmit data.
- Config files (`ghost.json`, `opencode.json`, `.ghost/`, `.opencode/`), custom plugins, and tools are user-controlled. Only load project configs and plugins from repositories you trust.

### Out of Scope

| Category | Rationale |
| :--- | :--- |
| **Unsecured opt-in server mode** | Server mode is opt-in and warns when `GHOST_SERVER_PASSWORD` is unset |
| **Permission-prompt bypass / sandbox escapes** | The permission system is a UX feature, not a sandbox |
| **External LLM provider data handling** | Governed by the provider you choose and configure |
| **Third-party MCP servers or plugins** | External integrations run outside Ghost's trust boundary |
| **Malicious user-trusted config/plugins** | Only run Ghost in repositories and with configs you trust |

---

## Reporting a Vulnerability

We appreciate responsible disclosure of genuine security vulnerabilities affecting Ghost.

### Preferred Channel (Private)

1. Use GitHub's **Security Advisories** tab on this repository:
   `https://github.com/bello6234/ghost-agent/security/advisories/new`
   *(Note: If private vulnerability reporting is not yet enabled in repository Settings → Security, open a minimal issue on [GitHub Issues](https://github.com/bello6234/ghost-agent/issues) asking the maintainer for a private contact path—do **not** post exploit details, secrets, or PoCs publicly.)*
2. Include in your report:
   - Affected Ghost version/release tag or commit SHA
   - Affected file/component
   - Impact summary and minimal reproduction steps
   - Whether a workaround or patch is known

Please do **not** send Ghost vulnerability reports to upstream OpenCode (`security@anoma.ly`) unless the vulnerability is strictly in unmodified upstream OpenCode code and you intend to report it upstream.

### Response Expectations

Ghost is maintained independently as an open-source project without a dedicated 24/7 security team. We aim to acknowledge reports on a best-effort basis and coordinate fixes before public disclosure.

Please submit concise, manually verified reports. Unverified automated scanner dumps or fabricated reports may be closed without action.

---

## Upstream Security

For vulnerabilities inherited directly from upstream OpenCode, check [anomalyco/opencode](https://github.com/anomalyco/opencode) releases and advisories alongside Ghost updates.
