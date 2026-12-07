import { InvalidInputError, type ParsedSwarmArgs, type ParsedTeamworkArgs, type TeamworkMode } from "./types"

type Token = {
  value: string
  raw: string
  quoted: boolean
}

function tokenize(input: string, command: string): Token[] {
  const tokens: Token[] = []
  let i = 0
  while (i < input.length) {
    while (i < input.length && /\s/.test(input[i]!)) i++
    if (i >= input.length) break

    let value = ""
    let raw = ""
    let hasQuotes = false
    let quote: "'" | '"' | undefined

    while (i < input.length) {
      const ch = input[i]!
      if (quote) {
        if (ch === "\\" && quote === '"' && i + 1 < input.length) {
          raw += ch + input[i + 1]!
          value += input[i + 1]!
          i += 2
          continue
        }
        if (ch === quote) {
          raw += ch
          quote = undefined
          i++
          continue
        }
        raw += ch
        value += ch
        i++
        continue
      }

      if (/\s/.test(ch)) break
      if (ch === "'" || ch === '"') {
        hasQuotes = true
        quote = ch
        raw += ch
        i++
        continue
      }
      if (ch === "\\" && i + 1 < input.length) {
        raw += ch + input[i + 1]!
        value += input[i + 1]!
        i += 2
        continue
      }
      raw += ch
      value += ch
      i++
    }

    if (quote) {
      throw new InvalidInputError({ command, message: `Unterminated ${quote} quote in arguments` })
    }

    tokens.push({
      value,
      raw,
      quoted: hasQuotes && (raw.startsWith('"') || raw.startsWith("'")) && raw.endsWith(raw[0]!),
    })
  }
  return tokens
}

function fail(command: string, message: string): never {
  throw new InvalidInputError({ command, message })
}

function parseIntInRange(raw: string, flag: string, min: number, max: number, command: string): number {
  if (!/^-?\d+$/.test(raw)) {
    fail(command, `${flag} must be an integer between ${min} and ${max}, got "${raw}"`)
  }
  const num = Number(raw)
  if (!Number.isSafeInteger(num) || num < min || num > max) {
    fail(command, `${flag} must be between ${min} and ${max}, got ${raw}`)
  }
  return num
}

function parsePositiveInt(raw: string, flag: string, command: string): number {
  if (!/^-?\d+$/.test(raw)) {
    fail(command, `${flag} must be a positive integer, got "${raw}"`)
  }
  const num = Number(raw)
  if (!Number.isSafeInteger(num) || num <= 0) {
    fail(command, `${flag} must be greater than 0, got ${raw}`)
  }
  return num
}

function readFlagValue(
  token: Token,
  tokens: Token[],
  index: number,
  command: string,
): { value: string; nextIndex: number } {
  const eq = token.value.indexOf("=")
  if (eq !== -1) {
    const val = token.value.slice(eq + 1)
    if (!val) fail(command, `Missing value for ${token.value.slice(0, eq)}`)
    return { value: val, nextIndex: index }
  }
  const next = tokens[index + 1]
  if (!next) fail(command, `Missing value for ${token.value}`)
  return { value: next.value, nextIndex: index + 1 }
}

function splitTasks(positional: Token[], command: string): { objective: string; tasks: string[] } {
  if (positional.length === 0) {
    fail(command, `${command === "swarm" ? "Swarm" : "Teamwork"} objective is required`)
  }

  const groups: Token[][] = [[]]
  for (const token of positional) {
    if (token.quoted || !token.raw.includes("||")) {
      groups[groups.length - 1]!.push(token)
      continue
    }
    const parts = token.raw.split("||")
    for (let i = 0; i < parts.length; i++) {
      const piece = parts[i]!
      if (piece) {
        groups[groups.length - 1]!.push({ value: piece, raw: piece, quoted: false })
      }
      if (i < parts.length - 1) groups.push([])
    }
  }

  const formatGroup = (group: Token[]) => {
    if (group.length === 1 && group[0]!.quoted) return group[0]!.value.trim()
    return group
      .map((t) => t.raw)
      .join(" ")
      .trim()
  }

  if (groups.length === 1) {
    const objective = formatGroup(groups[0]!)
    if (!objective) fail(command, "Swarm objective is required")
    return { objective, tasks: [] }
  }

  const tasks = groups.map(formatGroup)
  if (tasks.some((t) => t.length === 0)) {
    fail(command, "Empty task segment around '||'")
  }
  return {
    objective: tasks.join(" || "),
    tasks,
  }
}

function joinObjective(positional: Token[], command: string): string {
  const objective = positional
    .map((t) => (positional.length === 1 && t.quoted ? t.value : t.raw))
    .join(" ")
    .trim()
  if (!objective) fail(command, "Teamwork objective is required")
  return objective
}

export function parseSwarmArgs(raw: string): ParsedSwarmArgs {
  const command = "swarm"
  const tokens = tokenize(raw, command)
  const positional: Token[] = []
  let workers = 4
  let agent = "general"
  let timeoutMs: number | undefined
  let model: string | undefined
  let failFast = false
  let stopFlags = false

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!
    if (stopFlags || token.quoted || !token.value.startsWith("-") || token.value === "-") {
      positional.push(token)
      continue
    }
    if (token.value === "--") {
      stopFlags = true
      continue
    }
    if (token.value === "--help" || token.value === "-h") {
      return { kind: "help" }
    }

    const name = token.value.includes("=") ? token.value.slice(0, token.value.indexOf("=")) : token.value
    if (name === "--workers") {
      const read = readFlagValue(token, tokens, i, command)
      workers = parseIntInRange(read.value, "--workers", 1, 8, command)
      i = read.nextIndex
      continue
    }
    if (name === "--agent") {
      const read = readFlagValue(token, tokens, i, command)
      if (!read.value.trim()) fail(command, "--agent cannot be empty")
      agent = read.value.trim()
      i = read.nextIndex
      continue
    }
    if (name === "--timeout") {
      const read = readFlagValue(token, tokens, i, command)
      timeoutMs = parsePositiveInt(read.value, "--timeout", command)
      i = read.nextIndex
      continue
    }
    if (name === "--model") {
      const read = readFlagValue(token, tokens, i, command)
      if (!read.value.trim()) fail(command, "--model cannot be empty")
      model = read.value.trim()
      i = read.nextIndex
      continue
    }
    if (name === "--fail-fast") {
      if (token.value.includes("=")) {
        const val = token.value.slice(token.value.indexOf("=") + 1)
        if (val !== "true" && val !== "false") {
          fail(command, `--fail-fast must be true or false, got "${val}"`)
        }
        failFast = val === "true"
        continue
      }
      failFast = true
      continue
    }

    fail(command, `Unknown flag: ${name}`)
  }

  const split = splitTasks(positional, command)
  return {
    kind: "run",
    objective: split.objective,
    tasks: split.tasks,
    workers,
    agent,
    ...(timeoutMs !== undefined ? { timeoutMs } : {}),
    ...(model !== undefined ? { model } : {}),
    failFast,
  }
}

const VALID_MODES = new Set<string>(["auto", "plan-only", "implement"])

export function parseTeamworkArgs(raw: string): ParsedTeamworkArgs {
  const command = "teamwork"
  const tokens = tokenize(raw, command)
  const positional: Token[] = []
  let mode: TeamworkMode = "auto"
  let maxRounds = 2
  let workers = 3
  let timeoutMs: number | undefined
  let model: string | undefined
  let stopFlags = false

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!
    if (stopFlags || token.quoted || !token.value.startsWith("-") || token.value === "-") {
      positional.push(token)
      continue
    }
    if (token.value === "--") {
      stopFlags = true
      continue
    }
    if (token.value === "--help" || token.value === "-h") {
      return { kind: "help" }
    }

    const name = token.value.includes("=") ? token.value.slice(0, token.value.indexOf("=")) : token.value
    if (name === "--mode") {
      const read = readFlagValue(token, tokens, i, command)
      if (!VALID_MODES.has(read.value)) {
        fail(command, `--mode must be one of auto, plan-only, implement, got "${read.value}"`)
      }
      mode = read.value as TeamworkMode
      i = read.nextIndex
      continue
    }
    if (name === "--max-rounds") {
      const read = readFlagValue(token, tokens, i, command)
      maxRounds = parseIntInRange(read.value, "--max-rounds", 1, 3, command)
      i = read.nextIndex
      continue
    }
    if (name === "--workers") {
      const read = readFlagValue(token, tokens, i, command)
      workers = parseIntInRange(read.value, "--workers", 1, 6, command)
      i = read.nextIndex
      continue
    }
    if (name === "--timeout") {
      const read = readFlagValue(token, tokens, i, command)
      timeoutMs = parsePositiveInt(read.value, "--timeout", command)
      i = read.nextIndex
      continue
    }
    if (name === "--model") {
      const read = readFlagValue(token, tokens, i, command)
      if (!read.value.trim()) fail(command, "--model cannot be empty")
      model = read.value.trim()
      i = read.nextIndex
      continue
    }

    fail(command, `Unknown flag: ${name}`)
  }

  return {
    kind: "run",
    objective: joinObjective(positional, command),
    mode,
    maxRounds,
    workers,
    ...(timeoutMs !== undefined ? { timeoutMs } : {}),
    ...(model !== undefined ? { model } : {}),
  }
}

export function parseTeamworkVerdict(output: string): "approved" | "changes_requested" {
  if (!output.trim()) return "changes_requested"
  if (/\bCHANGES[_ ]REQUESTED\b/i.test(output)) return "changes_requested"
  if (/\b(?:NOT|UN)\s*APPROVED\b/i.test(output)) return "changes_requested"
  if (/\bVERDICT\s*:\s*APPROVED\b/i.test(output)) return "approved"
  if (/\bAPPROVED\b/.test(output)) return "approved"
  return "changes_requested"
}
