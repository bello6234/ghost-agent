import { Schema } from "effect"
import type { ModelV2 } from "@ghost-ai/core/model"
import type { ProviderV2 } from "@ghost-ai/core/provider"
import type { SessionID, MessageID } from "@/session/schema"
import type { TaskPromptOps } from "@/tool/task"
import type * as Tool from "@/tool/tool"

export const SwarmFlagOptions = {
  workers: "1..8 (default: 4, clamped to configured/safe max)",
  agent: "subagent type name (default: 'general', validated against Agent.Service; must not be hidden)",
  timeoutMs: "positive integer ms per worker (optional)",
  failFast: "boolean (default: false)",
  help: "boolean (default: false)",
} as const

export const TeamworkFlagOptions = {
  mode: "'auto' | 'plan-only' | 'implement' (default: 'auto')",
  maxRounds: "1..3 (default: 2) — max implement->review remediation cycles",
  workers: "1..6 (default: 3) — max parallel workers during implement stage",
  timeoutMs: "positive integer ms per stage/worker (optional)",
  help: "boolean (default: false)",
} as const

export const SWARM_USAGE = [
  "Usage: /swarm [options] <objective | task1 || task2 ...>",
  "",
  "Options:",
  "  --workers=<1..8>   Max parallel workers (default: 4)",
  "  --agent=<type>     Subagent type (default: general)",
  "  --timeout=<ms>     Per-worker timeout in milliseconds",
  "  --fail-fast        Cancel remaining workers on first failure",
  "  -h, --help         Show this usage guide",
].join("\n")

export const TEAMWORK_USAGE = [
  "Usage: /teamwork [options] <objective>",
  "",
  "Options:",
  "  --mode=<mode>          auto | plan-only | implement (default: auto)",
  "  --max-rounds=<1..3>    Max implement->verify remediation rounds (default: 2)",
  "  --workers=<1..6>       Max parallel workers in implement stage (default: 3)",
  "  --timeout=<ms>         Per-stage/worker timeout in milliseconds",
  "  -h, --help             Show this usage guide",
].join("\n")

export class InvalidInputError extends Schema.TaggedErrorClass<InvalidInputError>()(
  "OrchestrationInvalidInputError",
  {
    command: Schema.String,
    message: Schema.String,
  },
) {}

export const TeamworkMode = Schema.Literals(["auto", "plan-only", "implement"])
export type TeamworkMode = Schema.Schema.Type<typeof TeamworkMode>

export const ParsedSwarmArgs = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("help"),
  }),
  Schema.Struct({
    kind: Schema.Literal("run"),
    objective: Schema.String,
    tasks: Schema.Array(Schema.String),
    workers: Schema.Int,
    agent: Schema.String,
    timeoutMs: Schema.optional(Schema.Int),
    model: Schema.optional(Schema.String),
    failFast: Schema.Boolean,
  }),
])
export type ParsedSwarmArgs = Schema.Schema.Type<typeof ParsedSwarmArgs>

export const ParsedTeamworkArgs = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("help"),
  }),
  Schema.Struct({
    kind: Schema.Literal("run"),
    objective: Schema.String,
    mode: TeamworkMode,
    maxRounds: Schema.Int,
    workers: Schema.Int,
    timeoutMs: Schema.optional(Schema.Int),
    model: Schema.optional(Schema.String),
  }),
])
export type ParsedTeamworkArgs = Schema.Schema.Type<typeof ParsedTeamworkArgs>

export type TokenUsage = {
  input: number
  output: number
  reasoning: number
  cacheRead: number
  cacheWrite: number
  cost: number
}

export type SwarmWorkerResult = {
  id: string
  title: string
  agent: string
  sessionID?: SessionID
  status: "completed" | "error" | "cancelled"
  output?: string
  error?: string
  durationMs: number
  tokens: TokenUsage
}

export type SwarmResult = {
  status: "completed" | "partial" | "failed" | "cancelled"
  objective: string
  planSource: "explicit" | "decomposed"
  workers: SwarmWorkerResult[]
  synthesis: string
  totalTokens: TokenUsage
  durationMs: number
}

export type TeamworkStageStatus = "completed" | "skipped" | "failed" | "cancelled"

export type TeamworkStageResult = {
  stage: "spec" | "implement" | "verify" | "synthesize"
  round: number
  status: TeamworkStageStatus
  sessionID?: SessionID
  summary: string
  error?: string
  durationMs: number
  tokens: TokenUsage
}

export type TeamworkResult = {
  status: "completed" | "needs_attention" | "failed" | "cancelled"
  mode: TeamworkMode
  objective: string
  rounds: number
  verdict: "approved" | "changes_requested" | "plan_only" | "failed"
  stages: TeamworkStageResult[]
  synthesis: string
  totalTokens: TokenUsage
  durationMs: number
}

export type OrchestrationProgress = {
  title: string
  metadata: Record<string, unknown>
}

export type SwarmInput = {
  sessionID: SessionID
  messageID: MessageID
  agent: string
  model?: {
    providerID: ProviderV2.ID
    modelID: ModelV2.ID
    variant?: string
  }
  objective: string
  tasks?: readonly string[]
  workers?: number
  targetAgent?: string
  timeoutMs?: number
  failFast?: boolean
  bypassAgentCheck?: boolean
  abort?: AbortSignal
  ops: TaskPromptOps
  ask?: Tool.Context["ask"]
  onProgress?: (progress: OrchestrationProgress) => import("effect").Effect.Effect<void>
}

export type TeamworkInput = {
  sessionID: SessionID
  messageID: MessageID
  agent: string
  model?: {
    providerID: ProviderV2.ID
    modelID: ModelV2.ID
    variant?: string
  }
  objective: string
  mode?: TeamworkMode
  maxRounds?: number
  workers?: number
  timeoutMs?: number
  bypassAgentCheck?: boolean
  abort?: AbortSignal
  ops: TaskPromptOps
  ask?: Tool.Context["ask"]
  onProgress?: (progress: OrchestrationProgress) => import("effect").Effect.Effect<void>
}

export type Directive =
  | {
      kind: "swarm"
      args: Extract<ParsedSwarmArgs, { kind: "run" }>
    }
  | {
      kind: "teamwork"
      args: Extract<ParsedTeamworkArgs, { kind: "run" }>
    }
