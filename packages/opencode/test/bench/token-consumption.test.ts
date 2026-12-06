import { describe, expect, test } from "bun:test"
import { BASELINE, collectTokenBenchmarks } from "../../script/bench-tokens"

describe("bench.token-consumption", () => {
  test("achieves measurable token reductions across system, tools, subagents, and live A/B workloads", async () => {
    const report = await collectTokenBenchmarks()

    // 1. Representative provider system prompts + normalized environment are well below baseline
    for (const key of ["anthropic", "gemini", "gpt", "default", "meta", "kimi"] as const) {
      expect(report.system.updated[key]).toBeLessThan(BASELINE.providerSystemTokens[key])
    }

    // 2. ToolRegistry exposes swarm & teamwork to build (primary) and hides them from general (subagent)
    expect(report.tools.buildToolIds).toContain("swarm")
    expect(report.tools.buildToolIds).toContain("teamwork")
    expect(report.tools.generalToolIds).not.toContain("swarm")
    expect(report.tools.generalToolIds).not.toContain("teamwork")
    expect(report.tools.updatedBuildTokens).toBeLessThan(BASELINE.toolDescriptionsTokens)

    // >= 40% reduction on system + tool prompt combined baseline
    expect(report.summary.systemPlusToolReductionPct).toBeGreaterThanOrEqual(40)

    // 3. Dedicated subagent prompt for general & compact title prompt (>= 50% subagent reduction)
    expect(report.agents.generalUpdatedTokens).toBeLessThanOrEqual(150)
    expect(report.agents.titleUpdatedTokens).toBeLessThanOrEqual(150)
    expect(report.summary.subagentReductionPct).toBeGreaterThanOrEqual(50)

    // 4. Live A/B synthetic fixtures
    // (a) GrepTool 500-char cap truncates long minified line
    expect(report.liveAB.grep.output).toContain("... [truncated]")
    expect(report.liveAB.grep.updatedTokens).toBeLessThan(report.liveAB.grep.baselineTokens * 0.25)

    // (b) MessageV2.toModelMessagesEffect deduplicates identical uncompacted read outputs
    expect(report.liveAB.duplicateRead.updatedTokens).toBeLessThan(report.liveAB.duplicateRead.baselineTokens * 0.6)

    // (c) Default-on SessionCompaction.prune trims old multi-turn tool outputs vs prune: false
    expect(report.liveAB.compactionPrune.updatedTokens).toBeLessThan(
      report.liveAB.compactionPrune.baselineTokens * 0.6,
    )

    // >= 40% overall reduction on live A/B workload
    expect(report.summary.liveAbReductionPct).toBeGreaterThanOrEqual(40)
  }, 30000)
})
