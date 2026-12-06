import { afterEach, describe, expect } from "bun:test"
import { ConfigV1 } from "@ghost-ai/core/v1/config/config"
import { CrossSpawnSpawner } from "@ghost-ai/core/cross-spawn-spawner"
import { Database } from "@ghost-ai/core/database/database"
import { LayerNode } from "@ghost-ai/core/effect/layer-node"
import { FSUtil } from "@ghost-ai/core/fs-util"
import { ModelV2 } from "@ghost-ai/core/model"
import { ProviderV2 } from "@ghost-ai/core/provider"
import { Ripgrep } from "@ghost-ai/core/ripgrep"
import { SessionProjector } from "@ghost-ai/core/session/projector"
import { SessionV1 } from "@ghost-ai/core/v1/session"
import { Cause, Duration, Effect, Exit, Fiber, Layer, Result } from "effect"
import { Agent } from "@/agent/agent"
import { BackgroundJob } from "@/background/job"
import { Command } from "@/command"
import { Config } from "@/config/config"
import { Env } from "@/env"
import { EventV2Bridge } from "@/event-v2-bridge"
import { RuntimeFlags } from "@/effect/runtime-flags"
import { Format } from "@/format"
import { Git } from "@/git"
import { Image } from "@/image/image"
import { LSP } from "@/lsp/lsp"
import { MCP } from "@/mcp"
import { Orchestration } from "@/orchestration"
import { Permission } from "@/permission"
import { Plugin } from "@/plugin"
import { Provider } from "@/provider/provider"
import { Question } from "@/question"
import { Session } from "@/session/session"
import { SessionCompaction } from "@/session/compaction"
import { Instruction } from "@/session/instruction"
import { LLM } from "@/session/llm"
import { MessageV2 } from "@/session/message-v2"
import { SessionProcessor } from "@/session/processor"
import { SessionPrompt } from "@/session/prompt"
import { SessionRevert } from "@/session/revert"
import { SessionRunState } from "@/session/run-state"
import { MessageID, SessionID } from "@/session/schema"
import { SessionStatus } from "@/session/status"
import { SessionSummary } from "@/session/summary"
import { SystemPrompt } from "@/session/system"
import { Todo } from "@/session/todo"
import { Skill } from "@/skill"
import { Snapshot } from "@/snapshot"
import { ToolRegistry } from "@/tool/registry"
import { Truncate } from "@/tool/truncate"
import { disposeAllInstances, provideTmpdirServer } from "../fixture/fixture"
import { pollWithTimeout, testEffect } from "../lib/effect"
import { httpError, reply, TestLLMServer } from "../lib/llm-server"

const summary = Layer.succeed(
  SessionSummary.Service,
  SessionSummary.Service.of({
    summarize: () => Effect.void,
    diff: () => Effect.succeed([]),
    computeDiff: () => Effect.succeed([]),
  }),
)

const mcp = Layer.succeed(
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
    startAuth: () => Effect.die("unexpected MCP auth in orchestration tests"),
    authenticate: () => Effect.die("unexpected MCP auth in orchestration tests"),
    finishAuth: () => Effect.die("unexpected MCP auth in orchestration tests"),
    removeAuth: () => Effect.void,
    supportsOAuth: () => Effect.succeed(false),
    hasStoredTokens: () => Effect.succeed(false),
    getAuthStatus: () => Effect.succeed("not_authenticated" as const),
  }),
)

const lsp = Layer.succeed(
  LSP.Service,
  LSP.Service.of({
    init: () => Effect.void,
    status: () => Effect.succeed([]),
    hasClients: () => Effect.succeed(false),
    touchFile: () => Effect.void,
    diagnostics: () => Effect.succeed({}),
    hover: () => Effect.succeed(undefined),
    definition: () => Effect.succeed([]),
    references: () => Effect.succeed([]),
    implementation: () => Effect.succeed([]),
    documentSymbol: () => Effect.succeed([]),
    workspaceSymbol: () => Effect.succeed([]),
    prepareCallHierarchy: () => Effect.succeed([]),
    incomingCalls: () => Effect.succeed([]),
    outgoingCalls: () => Effect.succeed([]),
  }),
)

const testLLMServerNode = LayerNode.make({ service: TestLLMServer, layer: TestLLMServer.layer, deps: [] })

const root = LayerNode.group([
  SessionPrompt.node,
  Orchestration.node,
  Session.node,
  SessionProjector.node,
  MessageV2.node,
  Snapshot.node,
  LLM.node,
  Env.node,
  Agent.node,
  Command.node,
  Permission.node,
  Plugin.node,
  Config.node,
  Provider.node,
  LSP.node,
  MCP.node,
  FSUtil.node,
  BackgroundJob.node,
  SessionStatus.node,
  SessionRunState.node,
  Database.node,
  EventV2Bridge.node,
  Question.node,
  Todo.node,
  ToolRegistry.node,
  Skill.node,
  Git.node,
  Ripgrep.node,
  Format.node,
  Truncate.node,
  SessionProcessor.node,
  Image.node,
  SessionCompaction.node,
  SessionRevert.node,
  Instruction.node,
  SystemPrompt.node,
  CrossSpawnSpawner.node,
  RuntimeFlags.node,
  testLLMServerNode,
])

const it = testEffect(
  LayerNode.compile(root, [
    [SessionSummary.node, summary],
    [LSP.node, lsp],
    [MCP.node, mcp],
    [RuntimeFlags.node, RuntimeFlags.layer({ experimentalEventSystem: true })],
  ]),
)

afterEach(async () => {
  await disposeAllInstances()
})

const testRef = {
  providerID: ProviderV2.ID.make("test"),
  modelID: ModelV2.ID.make("test-model"),
}

function providerCfg(url: string): Partial<ConfigV1.Info> {
  return {
    provider: {
      test: {
        name: "Test",
        id: "test",
        env: [],
        npm: "@ai-sdk/openai-compatible",
        models: {
          "test-model": {
            id: "test-model",
            name: "Test Model",
            attachment: false,
            reasoning: false,
            temperature: false,
            tool_call: true,
            release_date: "2025-01-01",
            limit: { context: 100000, output: 10000 },
            cost: { input: 0, output: 0 },
            options: {},
          },
        },
        options: {
          apiKey: "test-key",
          baseURL: url,
        },
      },
    },
  }
}

function bodyIncludes(needle: string) {
  return (hit: { body: Record<string, unknown> }) => JSON.stringify(hit.body).includes(needle)
}

function isNonTitleHit(hit: { body: Record<string, unknown> }) {
  return !JSON.stringify(hit.body).includes("Generate a title for this conversation")
}

function orchestrationToolPart(parts: SessionV1.Part[]) {
  return parts.find((part): part is SessionV1.ToolPart => part.type === "tool")
}

describe("orchestration.e2e", () => {
  it.live("registers swarm & teamwork commands and hides orchestration tools from subagents", () =>
    provideTmpdirServer(
      () =>
        Effect.gen(function* () {
          const commands = yield* Command.Service
          const registry = yield* ToolRegistry.Service
          const agentSvc = yield* Agent.Service

          const list = yield* commands.list()
          expect(list.some((c) => c.name === "swarm")).toBe(true)
          expect(list.some((c) => c.name === "teamwork")).toBe(true)

          const buildAgent = yield* agentSvc.get("build")
          const generalAgent = yield* agentSvc.get("general")
          expect(buildAgent).toBeDefined()
          expect(generalAgent).toBeDefined()

          const primaryTools = yield* registry.tools({
            providerID: testRef.providerID,
            modelID: testRef.modelID,
            agent: buildAgent!,
          })
          const subagentTools = yield* registry.tools({
            providerID: testRef.providerID,
            modelID: testRef.modelID,
            agent: generalAgent!,
          })

          expect(primaryTools.some((t) => t.id === "swarm")).toBe(true)
          expect(primaryTools.some((t) => t.id === "teamwork")).toBe(true)
          expect(subagentTools.some((t) => t.id === "swarm")).toBe(false)
          expect(subagentTools.some((t) => t.id === "teamwork")).toBe(false)
        }),
      { config: providerCfg },
    ),
  )

  it.live("/swarm --help and /teamwork --help return usage with 0 LLM calls and idle status", () =>
    provideTmpdirServer(
      ({ llm }) =>
        Effect.gen(function* () {
          const sessions = yield* Session.Service
          const prompts = yield* SessionPrompt.Service
          const statusSvc = yield* SessionStatus.Service

          const session = yield* sessions.create({ title: "help test" })
          const swarmHelp = yield* prompts.command({
            sessionID: session.id,
            command: "swarm",
            arguments: "--help",
            model: "test/test-model",
          })
          expect(swarmHelp.info.role).toBe("assistant")
          if (swarmHelp.info.role === "assistant") {
            expect(swarmHelp.info.finish).toBe("stop")
          }
          const swarmText = swarmHelp.parts.find((p): p is SessionV1.TextPart => p.type === "text")
          expect(swarmText?.text).toContain("Usage: /swarm")
          expect(swarmText?.time?.end).toBeDefined()

          const teamworkHelp = yield* prompts.command({
            sessionID: session.id,
            command: "teamwork",
            arguments: "-h",
            model: "test/test-model",
          })
          const teamworkText = teamworkHelp.parts.find((p): p is SessionV1.TextPart => p.type === "text")
          expect(teamworkText?.text).toContain("Usage: /teamwork")
          expect(teamworkText?.time?.end).toBeDefined()

          expect((yield* statusSvc.get(session.id)).type).toBe("idle")
          expect(yield* llm.calls).toBe(0)
        }),
      { config: providerCfg },
    ),
  )

  it.live("/swarm rejects invalid arguments with InvalidInputError defect", () =>
    provideTmpdirServer(
      ({ llm }) =>
        Effect.gen(function* () {
          const sessions = yield* Session.Service
          const prompts = yield* SessionPrompt.Service
          const session = yield* sessions.create({ title: "invalid input" })

          const exit = yield* prompts
            .command({
              sessionID: session.id,
              command: "swarm",
              arguments: "--unknown-flag do work",
              model: "test/test-model",
            })
            .pipe(Effect.exit)

          expect(Exit.isFailure(exit)).toBe(true)
          if (Exit.isFailure(exit)) {
            const defect = Cause.findDefect(exit.cause)
            expect(Result.isSuccess(defect)).toBe(true)
            if (Result.isSuccess(defect)) {
              expect(defect.success).toBeInstanceOf(Orchestration.InvalidInputError)
            }
          }
          expect(yield* llm.calls).toBe(0)
        }),
      { config: providerCfg },
    ),
  )

  it.live("/swarm explicit || parallel fan-out skips planner, aggregates multi-step tokens, and denies recursive tools", () =>
    provideTmpdirServer(
      ({ llm }) =>
        Effect.gen(function* () {
          const sessions = yield* Session.Service
          const prompts = yield* SessionPrompt.Service

          yield* llm.pushMatch(
            bodyIncludes("task-alpha"),
            reply().tool("glob", { pattern: "*" }).usage({ input: 40, output: 10 }),
            reply().text("Alpha finding").usage({ input: 60, output: 15 }).stop(),
          )
          yield* llm.textMatch(bodyIncludes("task-beta"), "Beta finding", {
            usage: { input: 150, output: 25 },
          })

          const parent = yield* sessions.create({ title: "swarm explicit" })
          const result = yield* prompts.command({
            sessionID: parent.id,
            command: "swarm",
            arguments: "--workers=2 task-alpha || task-beta",
            model: "test/test-model",
          })

          const tool = orchestrationToolPart(result.parts)
          expect(tool?.tool).toBe("swarm")
          expect(tool?.state.status).toBe("completed")
          if (tool?.state.status === "completed") {
            const meta = tool.state.metadata as Orchestration.SwarmResult
            expect(meta.status).toBe("completed")
            expect(meta.planSource).toBe("explicit")
            expect(meta.workers).toHaveLength(2)
            expect(meta.workers.every((w) => w.status === "completed")).toBe(true)
            // Multi-step token aggregation: (40+60) + 150 = 250 input, (10+15) + 25 = 50 output
            expect(meta.totalTokens.input).toBe(250)
            expect(meta.totalTokens.output).toBe(50)
            expect(meta.synthesis).toContain("Alpha finding")
            expect(meta.synthesis).toContain("Beta finding")
          }

          const hits = (yield* llm.hits).filter(isNonTitleHit)
          expect(hits.some((h) => JSON.stringify(h.body).includes("Decompose the following objective"))).toBe(false)

          const children = yield* sessions.children(parent.id)
          expect(children).toHaveLength(2)
          for (const child of children) {
            expect(Permission.evaluate("swarm", "*", child.permission ?? []).action).toBe("deny")
            expect(Permission.evaluate("teamwork", "*", child.permission ?? []).action).toBe("deny")
            expect(Permission.evaluate("task", "*", child.permission ?? []).action).toBe("deny")
          }
        }),
      { config: providerCfg },
    ),
  )

  it.live("/swarm single-objective decomposes into subtasks and synthesizes worker results", () =>
    provideTmpdirServer(
      ({ llm }) =>
        Effect.gen(function* () {
          const sessions = yield* Session.Service
          const prompts = yield* SessionPrompt.Service

          yield* llm.textMatch(
            bodyIncludes("Decompose the following objective"),
            JSON.stringify([
              { title: "Inspect module A", prompt: "analyze-module-a" },
              { title: "Inspect module B", prompt: "analyze-module-b" },
            ]),
            { usage: { input: 30, output: 20 } },
          )
          yield* llm.textMatch(bodyIncludes("analyze-module-a"), "Module A ok", {
            usage: { input: 50, output: 10 },
          })
          yield* llm.textMatch(bodyIncludes("analyze-module-b"), "Module B ok", {
            usage: { input: 70, output: 12 },
          })

          const parent = yield* sessions.create({ title: "swarm decompose" })
          const result = yield* prompts.command({
            sessionID: parent.id,
            command: "swarm",
            arguments: "--workers=3 inspect modules A and B",
            model: "test/test-model",
          })

          const tool = orchestrationToolPart(result.parts)
          expect(tool?.state.status).toBe("completed")
          if (tool?.state.status === "completed") {
            const meta = tool.state.metadata as Orchestration.SwarmResult
            expect(meta.planSource).toBe("decomposed")
            expect(meta.status).toBe("completed")
            expect(meta.workers).toHaveLength(2)
            expect(meta.totalTokens.input).toBe(150)
            expect(meta.synthesis).toContain("Module A ok")
            expect(meta.synthesis).toContain("Module B ok")
          }
        }),
      { config: providerCfg },
    ),
  )

  it.live("/swarm handles partial failure (failFast=false) and cancels siblings on --fail-fast", () =>
    provideTmpdirServer(
      ({ llm }) =>
        Effect.gen(function* () {
          const sessions = yield* Session.Service
          const prompts = yield* SessionPrompt.Service

          // Case 1: failFast = false -> partial completion
          yield* llm.textMatch(bodyIncludes("partial-ok"), "Survived")
          yield* llm.pushMatch(
            bodyIncludes("partial-boom"),
            httpError(400, { error: { message: "worker bad request" } }),
          )

          const s1 = yield* sessions.create({ title: "swarm partial" })
          const r1 = yield* prompts.command({
            sessionID: s1.id,
            command: "swarm",
            arguments: "--workers=2 partial-ok || partial-boom",
            model: "test/test-model",
          })
          const t1 = orchestrationToolPart(r1.parts)
          expect(t1?.state.status).toBe("completed")
          if (t1?.state.status === "completed") {
            const meta = t1.state.metadata as Orchestration.SwarmResult
            expect(meta.status).toBe("partial")
            expect(meta.workers.find((w) => w.title.includes("partial-ok"))?.status).toBe("completed")
            expect(meta.workers.find((w) => w.title.includes("partial-boom"))?.status).toBe("error")
          }

          // Case 2: --fail-fast -> fast failure cancels hanging sibling
          yield* llm.reset
          yield* llm.pushMatch(
            bodyIncludes("ff-boom"),
            httpError(400, { error: { message: "fast fail error" } }),
          )
          yield* llm.pushMatch(bodyIncludes("ff-slow"), reply().hang())

          const s2 = yield* sessions.create({ title: "swarm fail-fast" })
          const r2 = yield* prompts.command({
            sessionID: s2.id,
            command: "swarm",
            arguments: "--fail-fast --workers=2 ff-boom || ff-slow",
            model: "test/test-model",
          })
          const t2 = orchestrationToolPart(r2.parts)
          expect(t2?.state.status).toBe("error")
          if (t2?.state.status === "error") {
            const meta = t2.state.metadata as Orchestration.SwarmResult
            expect(meta.status).toBe("failed")
            expect(meta.workers.some((w) => w.status === "cancelled")).toBe(true)
          }
        }),
      { config: providerCfg },
    ),
  )

  it.live("/swarm cancellation via SessionPrompt.cancel interrupts active child workers", () =>
    provideTmpdirServer(
      ({ llm }) =>
        Effect.gen(function* () {
          const sessions = yield* Session.Service
          const prompts = yield* SessionPrompt.Service
          const statusSvc = yield* SessionStatus.Service

          yield* llm.pushMatch(bodyIncludes("hang-one"), reply().hang())
          yield* llm.pushMatch(bodyIncludes("hang-two"), reply().hang())

          const parent = yield* sessions.create({ title: "swarm cancel" })
          const fiber = yield* prompts
            .command({
              sessionID: parent.id,
              command: "swarm",
              arguments: "--workers=2 hang-one || hang-two",
              model: "test/test-model",
            })
            .pipe(Effect.forkChild)

          yield* pollWithTimeout(
            Effect.gen(function* () {
              const nonTitle = (yield* llm.hits).filter(isNonTitleHit)
              return nonTitle.length >= 2 ? true : undefined
            }),
            "swarm workers never hit LLM server",
            Duration.seconds(15),
          )

          yield* prompts.cancel(parent.id)
          const exit = yield* Fiber.await(fiber)
          expect(Exit.isFailure(exit) || Exit.isSuccess(exit)).toBe(true)

          yield* pollWithTimeout(
            Effect.gen(function* () {
              const s = yield* statusSvc.get(parent.id)
              return s.type === "idle" ? true : undefined
            }),
            "parent session never returned to idle after cancel",
            Duration.seconds(5),
          )

          const children = yield* sessions.children(parent.id)
          expect(children).toHaveLength(2)
          for (const child of children) {
            expect((yield* statusSvc.get(child.id)).type).toBe("idle")
          }
        }),
      { config: providerCfg },
    ),
  )

  it.live("enforces plan mode restrictions for /swarm and /teamwork while allowing read-only modes", () =>
    provideTmpdirServer(
      ({ llm }) =>
        Effect.gen(function* () {
          const sessions = yield* Session.Service
          const prompts = yield* SessionPrompt.Service

          const s1 = yield* sessions.create({ title: "plan deny swarm" })
          const r1 = yield* prompts.command({
            sessionID: s1.id,
            agent: "plan",
            command: "swarm",
            arguments: "write-a || write-b",
            model: "test/test-model",
          })
          const t1 = orchestrationToolPart(r1.parts)
          expect(t1?.state.status).toBe("error")
          if (t1?.state.status === "error") {
            expect(t1.state.error.toLowerCase()).toContain("permission denied")
          }

          const s2 = yield* sessions.create({ title: "plan deny teamwork auto" })
          const r2 = yield* prompts.command({
            sessionID: s2.id,
            agent: "plan",
            command: "teamwork",
            arguments: "modify files",
            model: "test/test-model",
          })
          const t2 = orchestrationToolPart(r2.parts)
          expect(t2?.state.status).toBe("error")
          if (t2?.state.status === "error") {
            expect(t2.state.error.toLowerCase()).toContain("permission denied")
          }

          yield* llm.textMatch(bodyIncludes("explore-ro"), "Read-only result")
          const s3 = yield* sessions.create({ title: "plan allow explore swarm" })
          const r3 = yield* prompts.command({
            sessionID: s3.id,
            agent: "plan",
            command: "swarm",
            arguments: "--agent=explore explore-ro || explore-ro",
            model: "test/test-model",
          })
          expect(orchestrationToolPart(r3.parts)?.state.status).toBe("completed")

          yield* llm.textMatch(bodyIncludes("Inspect the relevant codebase files"), "Plan-only spec output")
          const s4 = yield* sessions.create({ title: "plan allow teamwork plan-only" })
          const r4 = yield* prompts.command({
            sessionID: s4.id,
            agent: "plan",
            command: "teamwork",
            arguments: "--mode=plan-only design architecture",
            model: "test/test-model",
          })
          const t4 = orchestrationToolPart(r4.parts)
          expect(t4?.state.status).toBe("completed")
          if (t4?.state.status === "completed") {
            const meta = t4.state.metadata as Orchestration.TeamworkResult
            expect(meta.verdict).toBe("plan_only")
            expect(meta.rounds).toBe(0)
          }
        }),
      { config: providerCfg },
    ),
  )

  it.live("/teamwork executes multi-round spec -> implement -> verify (changes_requested) -> remediate -> approved", () =>
    provideTmpdirServer(
      ({ llm }) =>
        Effect.gen(function* () {
          const sessions = yield* Session.Service
          const prompts = yield* SessionPrompt.Service

          yield* llm.textMatch(bodyIncludes("Inspect the relevant codebase files"), "Spec: update foo.ts", {
            usage: { input: 50, output: 20 },
          })
          yield* llm.textMatch(bodyIncludes("Implement the objective according to the specification"), "Implemented v1", {
            usage: { input: 80, output: 30 },
          })
          yield* llm.textMatch(
            bodyIncludes("Review and verify the implementation"),
            "Missing edge check.\nVERDICT: CHANGES_REQUESTED",
            { usage: { input: 60, output: 15 } },
          )
          yield* llm.textMatch(bodyIncludes("Remediation Round 2"), "Fixed edge check", {
            usage: { input: 90, output: 25 },
          })
          yield* llm.textMatch(
            bodyIncludes("Fixed edge check"),
            "All checks pass.\nVERDICT: APPROVED",
            { usage: { input: 65, output: 10 } },
          )

          const parent = yield* sessions.create({ title: "teamwork multi-round" })
          const result = yield* prompts.command({
            sessionID: parent.id,
            command: "teamwork",
            arguments: "--max-rounds=2 add pagination",
            model: "test/test-model",
          })

          const tool = orchestrationToolPart(result.parts)
          expect(tool?.tool).toBe("teamwork")
          expect(tool?.state.status).toBe("completed")
          if (tool?.state.status === "completed") {
            const meta = tool.state.metadata as Orchestration.TeamworkResult
            expect(meta.status).toBe("completed")
            expect(meta.verdict).toBe("approved")
            expect(meta.rounds).toBe(2)
            expect(meta.stages.map((s) => `${s.stage}:${s.round}`)).toEqual([
              "spec:1",
              "implement:1",
              "verify:1",
              "implement:2",
              "verify:2",
              "synthesize:2",
            ])
            expect(meta.totalTokens.input).toBe(345)
            expect(meta.totalTokens.output).toBe(100)
          }

          const remediationHit = (yield* llm.hits).find((h) =>
            JSON.stringify(h.body).includes("Remediation Round 2"),
          )
          expect(JSON.stringify(remediationHit?.body ?? {})).toContain("Missing edge check.")
        }),
      { config: providerCfg },
    ),
  )

  it.live("/teamwork short-circuits Stages 2-3 when Stage 1 spec fails", () =>
    provideTmpdirServer(
      ({ llm }) =>
        Effect.gen(function* () {
          const sessions = yield* Session.Service
          const prompts = yield* SessionPrompt.Service

          yield* llm.pushMatch(
            bodyIncludes("Inspect the relevant codebase files"),
            httpError(400, { error: { message: "spec stage failed" } }),
          )

          const parent = yield* sessions.create({ title: "teamwork spec fail" })
          const result = yield* prompts.command({
            sessionID: parent.id,
            command: "teamwork",
            arguments: "build feature",
            model: "test/test-model",
          })

          const tool = orchestrationToolPart(result.parts)
          expect(tool?.state.status).toBe("error")
          if (tool?.state.status === "error") {
            const meta = tool.state.metadata as Orchestration.TeamworkResult
            expect(meta.status).toBe("failed")
            expect(meta.verdict).toBe("failed")
            expect(meta.rounds).toBe(0)
            expect(meta.stages).toHaveLength(1)
            expect(meta.stages[0]?.stage).toBe("spec")
            expect(meta.stages[0]?.status).toBe("failed")
          }
          expect((yield* llm.hits).filter(isNonTitleHit)).toHaveLength(1)
        }),
      { config: providerCfg },
    ),
  )
})
