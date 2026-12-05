import path from "path"

process.env.GHOST_DB = ":memory:"
process.env.NPM_CONFIG_AUDIT = "false"
process.env.GHOST_MODELS_PATH = path.join(import.meta.dir, "plugin", "fixtures", "models-dev.json")
process.env.GHOST_DISABLE_MODELS_FETCH = "true"
