import fs from "fs/promises"
import path from "path"
import { CrossSpawnSpawner } from "@ghost-ai/core/cross-spawn-spawner"
import { Database } from "@ghost-ai/core/database/database"
import { LayerNode } from "@ghost-ai/core/effect/layer-node"
import { FSUtil } from "@ghost-ai/core/fs-util"
import { ModelV2 } from "@ghost-ai/core/model"
import { ProviderV2 } from "@ghost-ai/core/provider"
import { Ripgrep } from "@ghost-ai/core/ripgrep"
import { SessionProjector } from "@ghost-ai/core/session/projector"
import { SessionV1 } from "@ghost-ai/core/v1/session"
import { AppNodeBuilder } from "@ghost-ai/core/effect/app-node-builder"
import { Effect, Layer } from "effect"
import { Agent } from "@/agent/agent"
import { Config } from "@/config/config"
import { EventV2Bridge } from "@/event-v2-bridge"
import { RuntimeFlags } from "@/effect/runtime-flags"
import { Git } from "@/git"
import { MCP } from "@/mcp"
import { Plugin } from "@/plugin"
import type { Provider } from "@/provider/provider"
import { Session } from "@/session/session"
import { SessionCompaction } from "@/session/compaction"
import { MessageV2 } from "@/session/message-v2"
import { MessageID, PartID, SessionID } from "@/session/schema"
import { SessionProcessor } from "@/session/processor"
import { SessionSummary } from "@/session/summary"
import { SystemPrompt } from "@/session/system"
import { Skill } from "@/skill"
import { GrepTool } from "@/tool/grep"
import { ToolRegistry } from "@/tool/registry"
import { ShellPrompt } from "@/tool/shell/prompt"
import { Truncate } from "@/tool/truncate"
import { Token } from "@/util/token"
import { disposeAllInstances, provideTmpdirInstance } from "../test/fixture/fixture"

export const BASELINE = {
  providerSystemTokens: {
    anthropic: 2046,
    gemini: 3842,
    gpt: 2320,
    default: 2137,
    meta: 2293,
    kimi: 2173,
    all15Total: 28521,
  },
  toolDescriptionsTokens: 4875,
  titleAgentTokens: 530,
  generalSubagentInheritedPromptTokens: 2046,
} as const

function makeModel(providerID: string, modelID: string): Provider.Model {
  return {
    id: ModelV2.ID.make(modelID),
    providerID: ProviderV2.ID.make(providerID),
    api: {
      id: modelID,
      url: "https://example.invalid/v1",
      npm: "@ai-sdk/openai-compatible",
    },
    name: modelID,
    capabilities: {
      temperature: true,
      reasoning: false,
      attachment: false,
      toolcall: true,
      input: { text: true, audio: false, image: false, video: false, pdf: false },
      output: { text: true, audio: false, image: false, video: false, pdf: false },
      interleaved: false,
    },
    cost: { input: 0, output: 0, cache: { read: 0, write: 0 } },
    limit: { context: 128000, output: 8192 },
    status: "active",
    options: {},
    headers: {},
    release_date: "2025-01-01",
  }
}

function normalizeEnv(text: string): string {
  return text
    .replace(/^Working directory: .*$/m, "Working directory: /workspace")
    .replace(/^Workspace root folder: .*$/m, "Workspace root folder: /workspace")
    .replace(/^Today's date: .*$/m, "Today's date: Thu Jan 01 2026")
}

function reductionPct(baseline: number, updated: number): number {
  if (baseline <= 0) return 0
  return ((baseline - updated) / baseline) * 100
}

const noopMcp = Layer.succeed(
  MCP.Service,
  MCP.Service.of({
    status: () => Effect.succeed({}),
    clients: () => Effect.succeed({}),
    instructions: () => Effect.succeed([]),
    tools: () => Effect.succeed({}),
    prompts: () => Effect.succeed({}),
    resources: () => Effect.succeed({}),
    resourceTemplates: () => Effect.succeed({}),
    add: () => Effect.succeed({ status: { status: "disabled" as const } }),
    connect: () => Effect.void,
    disconnect: () => Effect.void,
    getPrompt: () => Effect.succeed(undefined),
    readResource: () => Effect.succeed(undefined),
    startAuth: () => Effect.die("unexpected"),
    authenticate: () => Effect.die("unexpected"),
    finishAuth: () => Effect.die("unexpected"),
    removeAuth: () => Effect.void,
    supportsOAuth: () => Effect.succeed(false),
    hasStoredTokens: () => Effect.succeed(false),
    getAuthStatus: () => Effect.succeed("not_authenticated" as const),
  }),
)

const noopSummary = Layer.succeed(
  SessionSummary.Service,
  SessionSummary.Service.of({
    summarize: () => Effect.void,
    diff: () => Effect.succeed([]),
    computeDiff: () => Effect.succeed([]),
  }),
)

const benchRoot = LayerNode.group([
  Agent.node,
  Config.node,
  CrossSpawnSpawner.node,
  Database.node,
  EventV2Bridge.node,
  FSUtil.node,
  Git.node,
  MCP.node,
  Plugin.node,
  Ripgrep.node,
  RuntimeFlags.node,
  Session.node,
  SessionCompaction.node,
  SessionProcessor.node,
  SessionProjector.node,
  SessionSummary.node,
  Skill.node,
  SystemPrompt.node,
  ToolRegistry.node,
  Truncate.node,
])

const benchLayer = AppNodeBuilder.build(benchRoot, [
  [MCP.node, noopMcp],
  [SessionSummary.node, noopSummary],
  [RuntimeFlags.node, RuntimeFlags.layer()],
])

function buildDuplicateReadMessages(filePath: string, content: string, repeats: number): SessionV1.WithParts[] {
  const sid = SessionID.make("ses_bench_reads")
  const ref = { providerID: ProviderV2.ID.make("test"), modelID: ModelV2.ID.make("test-model") }
  const out: SessionV1.WithParts[] = []
  for (let i = 0; i < repeats; i++) {
    const userID = MessageID.ascending()
    out.push({
      info: {
        id: userID,
        sessionID: sid,
        role: "user",
        time: { created: i * 10 },
        agent: "build",
        model: ref,
      },
      parts: [
        {
          id: PartID.ascending(),
          sessionID: sid,
          messageID: userID,
          type: "text",
          text: `Read step ${i + 1}`,
        },
      ],
    })
    const asstID = MessageID.ascending()
    out.push({
      info: {
        id: asstID,
        sessionID: sid,
        role: "assistant",
        parentID: userID,
        sessionID2: undefined,
        mode: "build",
        agent: "build",
        cost: 0,
        path: { cwd: "/workspace", root: "/workspace" },
        tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
        modelID: ref.modelID,
        providerID: ref.providerID,
        time: { created: i * 10 + 1, completed: i * 10 + 2 },
        finish: "tool-calls",
      } as SessionV1.Assistant,
      parts: [
        {
          id: PartID.ascending(),
          sessionID: sid,
          messageID: asstID,
          type: "tool",
          callID: `call_read_${i}`,
          tool: "read",
          state: {
            status: "completed",
            input: { filePath, offset: 1, limit: 200 },
            output: content,
            title: filePath,
            metadata: {},
            time: { start: i * 10 + 1, end: i * 10 + 2 },
          },
        },
      ],
    })
  }
  return out
}

const seedPruneSession = Effect.fn("bench.seedPruneSession")(function* (turns: number, chunkSize: number) {
  const sessions = yield* Session.Service
  const session = yield* sessions.create({ title: "prune benchmark" })
  const ref = { providerID: ProviderV2.ID.make("test"), modelID: ModelV2.ID.make("test-model") }
  for (let i = 0; i < turns; i++) {
    const userMsg = yield* sessions.updateMessage({
      id: MessageID.ascending(),
      sessionID: session.id,
      role: "user",
      agent: "build",
      model: ref,
      time: { created: i * 100 },
    })
    yield* sessions.updatePart({
      id: PartID.ascending(),
      sessionID: session.id,
      messageID: userMsg.id,
      type: "text",
      text: `Turn ${i + 1}`,
    })
    const asstMsg = yield* sessions.updateMessage({
      id: MessageID.ascending(),
      sessionID: session.id,
      role: "assistant",
      parentID: userMsg.id,
      mode: "build",
      agent: "build",
      cost: 0,
      path: { cwd: "/workspace", root: "/workspace" },
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      modelID: ref.modelID,
      providerID: ref.providerID,
      time: { created: i * 100 + 10, completed: i * 100 + 20 },
      finish: "stop",
    })
    yield* sessions.updatePart({
      id: PartID.ascending(),
      sessionID: session.id,
      messageID: asstMsg.id,
      type: "tool",
      callID: `call_bash_${i}`,
      tool: "bash",
      state: {
        status: "completed",
        input: { command: `echo turn-${i}` },
        output: `turn-${i}: ` + "x".repeat(chunkSize),
        title: `bash-${i}`,
        metadata: {},
        time: { start: i * 100 + 11, end: i * 100 + 15 },
      },
    })
  }
  return session.id
})

export async function collectTokenBenchmarks() {
  const result = await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const modelDefs = {
          anthropic: makeModel("anthropic", "claude-sonnet-4-5"),
          gemini: makeModel("google", "gemini-2.5-pro"),
          gpt: makeModel("openai", "gpt-5"),
          default: makeModel("custom", "custom-model"),
          meta: makeModel("meta", "meta/muse-spark-preview"),
          kimi: makeModel("moonshotai", "kimi-k2"),
        }

        const providerMeasure = yield* provideTmpdirInstance(
          () =>
            Effect.gen(function* () {
              const sys = yield* SystemPrompt.Service
              const agents = yield* Agent.Service
              const registry = yield* ToolRegistry.Service

              const providerTokens: Record<string, number> = {}
              for (const [key, m] of Object.entries(modelDefs)) {
                const base = SystemPrompt.provider(m).join("\n")
                const env = (yield* sys.environment(m)).map(normalizeEnv).join("\n")
                providerTokens[key] = Token.estimate(base + "\n" + env)
              }

              const buildAgent = yield* agents.get("build")
              const generalAgent = yield* agents.get("general")
              const titleAgent = yield* agents.get("title")
              if (!buildAgent || !generalAgent || !titleAgent) {
                return yield* Effect.die(new Error("Missing core agents for benchmark"))
              }

              const buildTools = yield* registry.tools({
                providerID: modelDefs.anthropic.providerID,
                modelID: modelDefs.anthropic.id,
                agent: buildAgent,
              })
              const generalTools = yield* registry.tools({
                providerID: modelDefs.anthropic.providerID,
                modelID: modelDefs.anthropic.id,
                agent: generalAgent,
              })

              const buildToolsTokens = Token.estimate(
                buildTools.map((t) => `${t.id}:${t.description}`).join("\n"),
              )
              const generalToolsTokens = Token.estimate(
                generalTools.map((t) => `${t.id}:${t.description}`).join("\n"),
              )
              const shellPromptTokens = Token.estimate(
                ShellPrompt.render(
                  "bash",
                  process.platform,
                  { maxLines: Truncate.MAX_LINES, maxBytes: Truncate.MAX_BYTES },
                  120_000,
                ).description,
              )

              const generalPromptTokens = Token.estimate(generalAgent.prompt ?? "")
              const titlePromptTokens = Token.estimate(titleAgent.prompt ?? "")

              return {
                providerTokens,
                buildToolIds: buildTools.map((t) => t.id),
                generalToolIds: generalTools.map((t) => t.id),
                buildToolsTokens,
                generalToolsTokens,
                shellPromptTokens,
                generalPromptTokens,
                titlePromptTokens,
              }
            }),
          { git: false },
        )

        // Live A/B 1: GrepTool 500-char line cap vs raw minified bundle line
        const grepAB = yield* provideTmpdirInstance((dir) =>
          Effect.gen(function* () {
            const minifiedLine = `const NEEDLE_TOKEN = "abc";` + "a=b+c;".repeat(2600)
            yield* Effect.promise(() => fs.writeFile(path.join(dir, "bundle.min.js"), minifiedLine))
            const grepInfo = yield* GrepTool
            const grepTool = yield* grepInfo.init()
            const res = yield* grepTool.execute(
              { pattern: "NEEDLE_TOKEN", path: dir },
              {
                sessionID: SessionID.make("ses_bench_grep"),
                messageID: MessageID.make("msg_bench_grep"),
                callID: "call_bench_grep",
                agent: "build",
                abort: AbortSignal.any([]),
                messages: [],
                metadata: () => Effect.void,
                ask: () => Effect.void,
              },
            )
            return {
              baselineTokens: Token.estimate(minifiedLine),
              updatedTokens: Token.estimate(res.output),
              output: res.output,
            }
          }),
        )

        // Live A/B 2: Duplicate identical `read` vs MessageV2.toModelMessagesEffect deduplication
        const fileBody = Array.from({ length: 120 }, (_, i) => `line ${i + 1}: export const v${i} = ${i};`).join("\n")
        const dupMessages = buildDuplicateReadMessages("/workspace/large.ts", fileBody, 4)
        const unDedupedBaselineTokens = dupMessages.reduce((acc, m) => {
          const toolPart = m.parts.find((p): p is SessionV1.ToolPart => p.type === "tool")
          if (!toolPart || toolPart.state.status !== "completed") return acc
          return acc + Token.estimate(toolPart.state.output)
        }, 0)
        const modelMsgs = yield* MessageV2.toModelMessagesEffect(dupMessages, modelDefs.anthropic)
        const dedupedUpdatedTokens = Token.estimate(JSON.stringify(modelMsgs))

        // Live A/B 3: compaction.prune({ prune: false }) vs default prune on multi-turn tool-heavy session
        const pruneOffTokens = yield* provideTmpdirInstance(
          () =>
            Effect.gen(function* () {
              const compaction = yield* SessionCompaction.Service
              const sessions = yield* Session.Service
              const sid = yield* seedPruneSession(9, 36_000)
              yield* compaction.prune({ sessionID: sid })
              const msgs = yield* sessions.messages({ sessionID: sid })
              const ui = yield* MessageV2.toModelMessagesEffect(msgs, modelDefs.anthropic)
              return Token.estimate(JSON.stringify(ui))
            }),
          { config: { compaction: { prune: false } } },
        )

        const pruneOnTokens = yield* provideTmpdirInstance(() =>
          Effect.gen(function* () {
            const compaction = yield* SessionCompaction.Service
            const sessions = yield* Session.Service
            const sid = yield* seedPruneSession(9, 36_000)
            yield* compaction.prune({ sessionID: sid })
            const msgs = yield* sessions.messages({ sessionID: sid })
            const ui = yield* MessageV2.toModelMessagesEffect(msgs, modelDefs.anthropic)
            return Token.estimate(JSON.stringify(ui))
          }),
        )

        const systemPlusToolBaseline = BASELINE.providerSystemTokens.anthropic + BASELINE.toolDescriptionsTokens
        const systemPlusToolUpdated =
          (providerMeasure.providerTokens.anthropic ?? 0) + providerMeasure.buildToolsTokens
        const liveAbBaseline = grepAB.baselineTokens + unDedupedBaselineTokens + pruneOffTokens
        const liveAbUpdated = grepAB.updatedTokens + dedupedUpdatedTokens + pruneOnTokens

        return {
          system: {
            baseline: BASELINE.providerSystemTokens,
            updated: providerMeasure.providerTokens,
          },
          tools: {
            baselineBuildTokens: BASELINE.toolDescriptionsTokens,
            updatedBuildTokens: providerMeasure.buildToolsTokens,
            updatedGeneralTokens: providerMeasure.generalToolsTokens,
            shellPromptTokens: providerMeasure.shellPromptTokens,
            buildToolIds: providerMeasure.buildToolIds,
            generalToolIds: providerMeasure.generalToolIds,
          },
          agents: {
            generalBaselineTokens: BASELINE.generalSubagentInheritedPromptTokens,
            generalUpdatedTokens: providerMeasure.generalPromptTokens,
            titleBaselineTokens: BASELINE.titleAgentTokens,
            titleUpdatedTokens: providerMeasure.titlePromptTokens,
          },
          liveAB: {
            grep: grepAB,
            duplicateRead: {
              baselineTokens: unDedupedBaselineTokens,
              updatedTokens: dedupedUpdatedTokens,
            },
            compactionPrune: {
              baselineTokens: pruneOffTokens,
              updatedTokens: pruneOnTokens,
            },
            totalBaselineTokens: liveAbBaseline,
            totalUpdatedTokens: liveAbUpdated,
            reductionPct: reductionPct(liveAbBaseline, liveAbUpdated),
          },
          summary: {
            systemPlusToolBaseline,
            systemPlusToolUpdated,
            systemPlusToolReductionPct: reductionPct(systemPlusToolBaseline, systemPlusToolUpdated),
            subagentReductionPct: reductionPct(
              BASELINE.generalSubagentInheritedPromptTokens,
              providerMeasure.generalPromptTokens,
            ),
            liveAbReductionPct: reductionPct(liveAbBaseline, liveAbUpdated),
          },
        }
      }).pipe(Effect.provide(benchLayer)),
    ),
  )

  await disposeAllInstances()
  return result
}

if (import.meta.main) {
  const report = await collectTokenBenchmarks()
  console.log("=== Token Consumption Benchmark ===")
  console.log(
    `System + Tool Prompt (anthropic + build): baseline=${report.summary.systemPlusToolBaseline} updated=${report.summary.systemPlusToolUpdated} reduction=${report.summary.systemPlusToolReductionPct.toFixed(1)}%`,
  )
  console.log(
    `Subagent Turn (general): baseline=${report.agents.generalBaselineTokens} updated=${report.agents.generalUpdatedTokens} reduction=${report.summary.subagentReductionPct.toFixed(1)}%`,
  )
  console.log(
    `Live A/B Workload (grep + dup-read + prune): baseline=${report.liveAB.totalBaselineTokens} updated=${report.liveAB.totalUpdatedTokens} reduction=${report.summary.liveAbReductionPct.toFixed(1)}%`,
  )
  console.log(`METRIC system_prompt_tokens=${report.system.updated.anthropic}`)
  console.log(`METRIC tool_prompt_tokens=${report.tools.updatedBuildTokens}`)
  console.log(`METRIC system_plus_tool_reduction_pct=${report.summary.systemPlusToolReductionPct.toFixed(2)}`)
  console.log(`METRIC subagent_prompt_tokens=${report.agents.generalUpdatedTokens}`)
  console.log(`METRIC subagent_reduction_pct=${report.summary.subagentReductionPct.toFixed(2)}`)
  console.log(`METRIC live_ab_baseline_tokens=${report.liveAB.totalBaselineTokens}`)
  console.log(`METRIC live_ab_updated_tokens=${report.liveAB.totalUpdatedTokens}`)
  console.log(`METRIC live_ab_reduction_pct=${report.summary.liveAbReductionPct.toFixed(2)}`)
  process.exit(0)
}
