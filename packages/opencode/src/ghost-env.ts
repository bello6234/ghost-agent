// Ghost: accept legacy OPENCODE_* variables as GHOST_* when the new name is unset.
// Must be the first import of every entrypoint (flags read process.env at load).
const OLD = "OPENCODE_"
const NEW = "GHOST_"
for (const [key, value] of Object.entries(process.env)) {
  if (!key.startsWith(OLD) || value === undefined) continue
  const next = NEW + key.slice(OLD.length)
  if (process.env[next] === undefined) process.env[next] = value
}
export {}
