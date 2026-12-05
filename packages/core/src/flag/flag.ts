import { Config } from "effect"

export function truthy(key: string) {
  const value = process.env[key]?.toLowerCase()
  return value === "true" || value === "1"
}

const copy = process.env["GHOST_EXPERIMENTAL_DISABLE_COPY_ON_SELECT"]
const fff = process.env["GHOST_DISABLE_FFF"]

function enabledByExperimental(key: string) {
  return process.env[key] === undefined ? truthy("GHOST_EXPERIMENTAL") : truthy(key)
}

export const Flag = {
  OTEL_EXPORTER_OTLP_ENDPOINT: process.env["OTEL_EXPORTER_OTLP_ENDPOINT"],
  OTEL_EXPORTER_OTLP_HEADERS: process.env["OTEL_EXPORTER_OTLP_HEADERS"],

  GHOST_AUTO_HEAP_SNAPSHOT: truthy("GHOST_AUTO_HEAP_SNAPSHOT"),
  GHOST_GIT_BASH_PATH: process.env["GHOST_GIT_BASH_PATH"],
  GHOST_CONFIG: process.env["GHOST_CONFIG"],
  GHOST_CONFIG_CONTENT: process.env["GHOST_CONFIG_CONTENT"],
  GHOST_DISABLE_AUTOUPDATE: truthy("GHOST_DISABLE_AUTOUPDATE"),
  GHOST_ALWAYS_NOTIFY_UPDATE: truthy("GHOST_ALWAYS_NOTIFY_UPDATE"),
  GHOST_DISABLE_PRUNE: truthy("GHOST_DISABLE_PRUNE"),
  GHOST_DISABLE_TERMINAL_TITLE: truthy("GHOST_DISABLE_TERMINAL_TITLE"),
  GHOST_SHOW_TTFD: truthy("GHOST_SHOW_TTFD"),
  GHOST_DISABLE_AUTOCOMPACT: truthy("GHOST_DISABLE_AUTOCOMPACT"),
  GHOST_DISABLE_MODELS_FETCH: truthy("GHOST_DISABLE_MODELS_FETCH"),
  GHOST_DISABLE_MOUSE: truthy("GHOST_DISABLE_MOUSE"),
  GHOST_FAKE_VCS: process.env["GHOST_FAKE_VCS"],
  GHOST_SERVER_PASSWORD: process.env["GHOST_SERVER_PASSWORD"],
  GHOST_SERVER_USERNAME: process.env["GHOST_SERVER_USERNAME"],
  GHOST_DISABLE_FFF: fff === undefined ? process.platform === "win32" : truthy("GHOST_DISABLE_FFF"),

  // Experimental
  GHOST_EXPERIMENTAL_FILEWATCHER: Config.boolean("GHOST_EXPERIMENTAL_FILEWATCHER").pipe(
    Config.withDefault(false),
  ),
  GHOST_EXPERIMENTAL_DISABLE_FILEWATCHER: Config.boolean("GHOST_EXPERIMENTAL_DISABLE_FILEWATCHER").pipe(
    Config.withDefault(false),
  ),
  GHOST_EXPERIMENTAL_DISABLE_COPY_ON_SELECT:
    copy === undefined ? process.platform === "win32" : truthy("GHOST_EXPERIMENTAL_DISABLE_COPY_ON_SELECT"),
  GHOST_MODELS_URL: process.env["GHOST_MODELS_URL"],
  GHOST_MODELS_PATH: process.env["GHOST_MODELS_PATH"],
  GHOST_DB: process.env["GHOST_DB"],

  GHOST_WORKSPACE_ID: process.env["GHOST_WORKSPACE_ID"],
  GHOST_EXPERIMENTAL_WORKSPACES: enabledByExperimental("GHOST_EXPERIMENTAL_WORKSPACES"),

  // Evaluated at access time (not module load) because tests, the CLI, and
  // external tooling set these env vars at runtime.
  get GHOST_DISABLE_PROJECT_CONFIG() {
    return truthy("GHOST_DISABLE_PROJECT_CONFIG")
  },
  get GHOST_EXPERIMENTAL_REFERENCES() {
    return enabledByExperimental("GHOST_EXPERIMENTAL_REFERENCES")
  },
  get GHOST_TUI_CONFIG() {
    return process.env["GHOST_TUI_CONFIG"]
  },
  get GHOST_CONFIG_DIR() {
    return process.env["GHOST_CONFIG_DIR"]
  },
  get GHOST_PURE() {
    return truthy("GHOST_PURE")
  },
  get GHOST_PERMISSION() {
    return process.env["GHOST_PERMISSION"]
  },
  get GHOST_PLUGIN_META_FILE() {
    return process.env["GHOST_PLUGIN_META_FILE"]
  },
  get GHOST_CLIENT() {
    return process.env["GHOST_CLIENT"] ?? "cli"
  },
}
