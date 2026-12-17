import type { Config } from "@/config/config"
import { ConfigV1 } from "@ghost-ai/core/v1/config/config"
import { SessionV1 } from "@ghost-ai/core/v1/session"
import type { Provider } from "@/provider/provider"
import { ProviderTransform } from "@/provider/transform"
import type { MessageV2 } from "./message-v2"

const COMPACTION_BUFFER = 20_000
export const DEFAULT_MAX_CONTEXT = 32_000
export const DEFAULT_COMPACT_AT = 24_000

function parsePositiveInt(raw: string | undefined, fallback: number) {
  if (!raw) return fallback
  const parsed = Number.parseInt(raw, 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

export function maxContext() {
  return parsePositiveInt(process.env.GHOST_MAX_CONTEXT, DEFAULT_MAX_CONTEXT)
}

export function compactAt() {
  return parsePositiveInt(process.env.GHOST_COMPACT_AT, DEFAULT_COMPACT_AT)
}

export function usable(input: { cfg: ConfigV1.Info; model: Provider.Model; outputTokenMax?: number }) {
  const modelContext = input.model.limit.context
  if (modelContext === 0) return 0

  const context = Math.min(modelContext, maxContext())
  const ceiling = Math.max(4_000, context - 1_024)
  return Math.min(Math.max(4_000, compactAt()), ceiling)
}

export function tokenCount(tokens: SessionV1.Assistant["tokens"]) {
  return tokens.total || tokens.input + tokens.output + tokens.cache.read + tokens.cache.write
}

export const MIN_TURNS_BETWEEN_COMPACTIONS = 2

export function canAutoCompact(input: {
  messages: SessionV1.WithParts[]
  tokens: SessionV1.Assistant["tokens"]
  threshold: number
}) {
  const lastSummaryIdx = input.messages.findLastIndex(
    (m) => m.info.role === "assistant" && m.info.summary === true,
  )
  if (lastSummaryIdx === -1) return true

  const summaryMsg = input.messages[lastSummaryIdx]!
  let normalTurns = 0
  let firstPostCompactionTokens: number | undefined
  for (let i = lastSummaryIdx + 1; i < input.messages.length; i++) {
    const msg = input.messages[i]
    // Skip pre-compaction tail messages reordered after the summary by MessageV2.filterCompacted
    if (msg.info.id <= summaryMsg.info.id) continue
    if (msg.info.role !== "assistant" || msg.info.summary === true || !msg.info.finish) continue
    normalTurns++
    if (firstPostCompactionTokens === undefined) {
      firstPostCompactionTokens = tokenCount(msg.info.tokens)
    }
  }

  if (normalTurns < MIN_TURNS_BETWEEN_COMPACTIONS) return false

  // If the baseline immediately after compaction already exceeded the threshold
  // (e.g. static system prompt + tool schemas alone >= GHOST_COMPACT_AT),
  // avoid re-triggering compaction until tokens have grown meaningfully beyond it.
  const current = tokenCount(input.tokens)
  if (firstPostCompactionTokens !== undefined && firstPostCompactionTokens >= input.threshold) {
    return current >= firstPostCompactionTokens + Math.max(2_000, Math.floor(input.threshold * 0.25))
  }

  return true
}

export function isOverflow(input: {
  cfg: ConfigV1.Info
  tokens: SessionV1.Assistant["tokens"]
  model: Provider.Model
  outputTokenMax?: number
}) {
  if (input.cfg.compaction?.auto === false) return false
  if (input.model.limit.context === 0) return false

  return tokenCount(input.tokens) >= usable(input)
}
