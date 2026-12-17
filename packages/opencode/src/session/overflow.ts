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
  const maxOut = ProviderTransform.maxOutputTokens(input.model, input.outputTokenMax)
  const reserved = input.cfg.compaction?.reserved ?? Math.min(COMPACTION_BUFFER, maxOut)
  const baseUsable = input.model.limit.input
    ? Math.max(0, Math.min(input.model.limit.input, context) - reserved)
    : Math.max(0, context - (context <= 64_000 ? Math.max(maxOut + 4_096, Math.floor(context * 0.25)) : maxOut))
  return Math.min(baseUsable, compactAt())
}

export function isOverflow(input: {
  cfg: ConfigV1.Info
  tokens: SessionV1.Assistant["tokens"]
  model: Provider.Model
  outputTokenMax?: number
}) {
  if (input.cfg.compaction?.auto === false) return false
  if (input.model.limit.context === 0) return false

  const count =
    input.tokens.total || input.tokens.input + input.tokens.output + input.tokens.cache.read + input.tokens.cache.write
  return count >= usable(input)
}
