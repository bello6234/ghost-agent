import { LayerNode } from "@ghost-ai/core/effect/layer-node"
import { PermissionV1 } from "@ghost-ai/core/v1/permission"
import { Cause, Context, Deferred, Duration, Effect, Exit, Fiber, Layer, Option, Schema } from "effect"
import { Agent } from "@/agent/agent"
import { deriveSubagentSessionPermission } from "@/agent/subagent-permissions"
import { Config } from "@/config/config"
import { EffectBridge } from "@/effect/bridge"
import { Permission } from "@/permission"
import { Session } from "@/session/session"
import { MessageID, SessionID } from "@/session/schema"
import { SessionV1 } from "@ghost-ai/core/v1/session"
import { parseTeamworkVerdict } from "./parser"
import type {
  Directive,
  SwarmInput,
  SwarmResult,
  SwarmWorkerResult,
  TeamworkInput,
  TeamworkResult,
  TeamworkStageResult,
  TokenUsage,
} from "./types"

export interface Interface {
  readonly swarm: (input: SwarmInput) => Effect.Effect<SwarmResult, Error>
  readonly teamwork: (input: TeamworkInput) => Effect.Effect<TeamworkResult, Error>
}

export class Service extends Context.Service<Service, Interface>()("@opencode/Orchestration") {}

type WorkItem = {
  id: string
  title: string
  prompt: string
  agent: string
}

type ChildRunResult =
  | {
      ok: true
      sessionID: SessionID
      output: string
      durationMs: number
      tokens: TokenUsage
    }
  | {
      ok: false
      sessionID: SessionID
      error: string
      durationMs: number
      tokens: TokenUsage
    }

class WorkerAbortSignal extends Error {
  constructor(message: string) {
    super(message)
    this.name = "WorkerAbortSignal"
  }
}

export function isDirective(value: unknown): value is Directive {
  if (!isRecord(value)) return false
  if (value.kind !== "swarm" && value.kind !== "teamwork") return false
  if (!isRecord(value.args)) return false
  return value.args.kind === "run" && typeof value.args.objective === "string"
}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const sessions = yield* Session.Service
    const agents = yield* Agent.Service
    const config = yield* Config.Service

    const sumSessionTokens = Effect.fn("Orchestration.sumSessionTokens")(function* (sessionID: SessionID) {
      const msgs = yield* sessions
        .messages({ sessionID })
        .pipe(Effect.catch(() => Effect.succeed([] as SessionV1.WithParts[])))
      return msgs
        .filter((msg) => msg.info.role === "assistant")
        .reduce((acc, msg) => {
          if (msg.info.role !== "assistant") return acc
          return {
            input: acc.input + msg.info.tokens.input,
            output: acc.output + msg.info.tokens.output,
            reasoning: acc.reasoning + msg.info.tokens.reasoning,
            cacheRead: acc.cacheRead + msg.info.tokens.cache.read,
            cacheWrite: acc.cacheWrite + msg.info.tokens.cache.write,
            cost: acc.cost + msg.info.cost,
          }
        }, zeroTokens())
    })

    const checkDepth = Effect.fn("Orchestration.checkDepth")(function* (sessionID: SessionID, maxDepth: number) {
      let current = yield* sessions.get(sessionID).pipe(
        Effect.mapError((err) => (err instanceof Error ? err : new Error(String(err)))),
      )
      let depth = 0
      while (current.parentID) {
        depth++
        current = yield* sessions.get(current.parentID).pipe(
          Effect.mapError((err) => (err instanceof Error ? err : new Error(String(err)))),
        )
      }
      if (depth >= maxDepth) {
        return yield* Effect.fail(
          new Error(
            `Subagent depth limit reached (${maxDepth}). Increase "subagent_depth" to allow nested orchestration.`,
          ),
        )
      }
      return current
    })

    const requireTargetAgent = Effect.fn("Orchestration.requireTargetAgent")(function* (
      agentName: string,
      cfg: Effect.Effect.Success<ReturnType<Config.Interface["get"]>>,
      opts?: { allowHidden?: boolean },
    ) {
      if (cfg.agent?.[agentName]?.disable) {
        return yield* Effect.fail(new Error(`Agent "${agentName}" is disabled in configuration`))
      }
      const info = yield* agents.get(agentName)
      if (!info) {
        return yield* Effect.fail(new Error(`Unknown agent type: "${agentName}"`))
      }
      if (!opts?.allowHidden && info.hidden === true) {
        return yield* Effect.fail(new Error(`Agent "${agentName}" is hidden and cannot be targeted`))
      }
      return info
    })

    const runWithAbort = <A, E>(
      abort: AbortSignal | undefined,
      eff: Effect.Effect<A, E>,
      cancelActive: Effect.Effect<void>,
    ): Effect.Effect<A, E> =>
      Effect.gen(function* () {
        if (!abort) return yield* eff.pipe(Effect.onInterrupt(() => cancelActive))
        if (abort.aborted) {
          yield* cancelActive
          return yield* Effect.interrupt
        }
        const bridge = yield* EffectBridge.make()
        const aborted = yield* Deferred.make<void>()
        const onAbort = () => {
          bridge.fork(
            Effect.gen(function* () {
              yield* Deferred.succeed(aborted, undefined).pipe(Effect.ignore)
              yield* cancelActive
            }),
          )
        }
        return yield* Effect.acquireUseRelease(
          Effect.sync(() => {
            abort.addEventListener("abort", onAbort, { once: true })
          }),
          () =>
            Effect.gen(function* () {
              const fiber = yield* eff.pipe(Effect.forkChild)
              const watcher = yield* Deferred.await(aborted).pipe(
                Effect.andThen(Fiber.interrupt(fiber)),
                Effect.forkChild,
              )
              return yield* Fiber.join(fiber).pipe(Effect.ensuring(Fiber.interrupt(watcher)))
            }).pipe(Effect.onInterrupt(() => cancelActive)),
          () =>
            Effect.sync(() => {
              abort.removeEventListener("abort", onAbort)
            }),
        )
      })

    const runChildSession = Effect.fn("Orchestration.runChildSession")(function* (input: {
      ops: SwarmInput["ops"]
      activeSessions: Set<SessionID>
      parentSessionID: SessionID
      title: string
      agent: Agent.Info
      permission: PermissionV1.Ruleset
      model?: SwarmInput["model"]
      promptText: string
      timeoutMs?: number
    }) {
      const start = Date.now()
      const child = yield* sessions.create({
        parentID: input.parentSessionID,
        title: input.title,
        agent: input.agent.name,
        permission: input.permission,
      })
      input.activeSessions.add(child.id)

      const execute = Effect.gen(function* () {
        const parts = yield* input.ops.resolvePromptParts(input.promptText)
        const model = input.agent.model ?? input.model
        const promptFx = input.ops
          .prompt({
            messageID: MessageID.ascending(),
            sessionID: child.id,
            ...(model
              ? {
                  model: {
                    modelID: model.modelID,
                    providerID: model.providerID,
                  },
                }
              : {}),
            variant: input.agent.model ? undefined : input.model?.variant,
            agent: input.agent.name,
            parts,
          })
          .pipe(Effect.onInterrupt(() => input.ops.cancel(child.id).pipe(Effect.ignore)))

        const timed =
          input.timeoutMs !== undefined
            ? yield* promptFx.pipe(Effect.timeoutOption(Duration.millis(input.timeoutMs)))
            : Option.some(yield* promptFx)

        if (Option.isNone(timed)) {
          yield* input.ops.cancel(child.id).pipe(Effect.ignore)
          return {
            ok: false,
            sessionID: child.id,
            error: `Timed out after ${input.timeoutMs}ms`,
            durationMs: Date.now() - start,
            tokens: yield* sumSessionTokens(child.id),
          } satisfies ChildRunResult
        }

        const result = timed.value
        const tokens = yield* sumSessionTokens(child.id)
        const failure = extractAssistantFailure(result)
        if (failure !== undefined) {
          return {
            ok: false,
            sessionID: child.id,
            error: failure,
            durationMs: Date.now() - start,
            tokens,
          } satisfies ChildRunResult
        }
        return {
          ok: true,
          sessionID: child.id,
          output: result.parts.findLast((item) => item.type === "text")?.text ?? "",
          durationMs: Date.now() - start,
          tokens,
        } satisfies ChildRunResult
      })

      const exit = yield* execute.pipe(
        Effect.ensuring(
          Effect.sync(() => {
            input.activeSessions.delete(child.id)
          }),
        ),
        Effect.exit,
      )

      if (Exit.isSuccess(exit)) return exit.value
      if (Cause.hasInterruptsOnly(exit.cause)) {
        return yield* Effect.failCause(exit.cause)
      }
      const err = Cause.squash(exit.cause)
      return {
        ok: false,
        sessionID: child.id,
        error: err instanceof Error ? err.message : String(err),
        durationMs: Date.now() - start,
        tokens: yield* sumSessionTokens(child.id),
      } satisfies ChildRunResult
    })

    const swarm: Interface["swarm"] = Effect.fn("Orchestration.swarm")(function* (input: SwarmInput) {
      const startedAt = Date.now()
      const explicitInputTasks = (input.tasks ?? []).map((t) => t.trim()).filter(Boolean)
      if (!input.objective.trim() && explicitInputTasks.length === 0) {
        return yield* Effect.fail(new Error("Swarm objective or tasks are required"))
      }
      const cfg = yield* config.get()
      const parentSession = yield* sessions.get(input.sessionID).pipe(
        Effect.mapError((err) => (err instanceof Error ? err : new Error(String(err)))),
      )
      yield* checkDepth(input.sessionID, cfg.subagent_depth ?? 1)

      const parentAgent = yield* agents.get(input.agent)
      if (!parentAgent) {
        return yield* Effect.fail(new Error(`Unknown parent agent: "${input.agent}"`))
      }

      const targetAgentName = input.targetAgent ?? "general"
      const targetAgent = yield* requireTargetAgent(targetAgentName, cfg)

      const parentRuleset = Permission.merge(parentAgent.permission, parentSession.permission ?? [])
      if (Permission.evaluate("task", targetAgentName, parentRuleset).action === "deny") {
        return yield* Effect.fail(
          new Error(`Permission denied: agent "${parentAgent.name}" cannot invoke "${targetAgentName}" in swarm`),
        )
      }
      const targetCanEdit = Permission.evaluate("edit", "*", targetAgent.permission).action !== "deny"
      const parentEditDenied = Permission.evaluate("edit", "*", parentRuleset).action === "deny"
      const explicitTaskAllow =
        Permission.evaluate("task", targetAgentName, parentSession.permission ?? []).action === "allow"
      if (targetCanEdit && parentEditDenied && !explicitTaskAllow) {
        return yield* Effect.fail(
          new Error(
            `Permission denied: "${parentAgent.name}" (read-only/plan mode) cannot delegate to write-capable agent "${targetAgentName}"`,
          ),
        )
      }

      if (!input.bypassAgentCheck && input.ask) {
        yield* input.ask({
          permission: "task",
          patterns: [targetAgentName],
          always: ["*"],
          metadata: { workflow: "swarm" },
        })
      }

      const workers = Math.max(1, Math.min(8, input.workers ?? 4))
      const failFast = input.failFast === true
      const activeSessions = new Set<SessionID>()
      const cancelActive = cancelAllSessions(input.ops, activeSessions)
      const emitProgress = (title: string, metadata: Record<string, unknown>) =>
        input.onProgress ? input.onProgress({ title, metadata }).pipe(Effect.ignore) : Effect.void

      const planWorkItems = Effect.fn("Orchestration.planWorkItems")(function* () {
        const explicitTasks = (input.tasks ?? []).map((t) => t.trim()).filter(Boolean)
        if (explicitTasks.length >= 1) {
          return {
            planSource: "explicit" as const,
            planningTokens: zeroTokens(),
            workItems: explicitTasks.map((taskText, idx) => ({
              id: `w${idx + 1}`,
              title: summarizeTitle(taskText),
              prompt: taskText,
              agent: targetAgent.name,
            })),
          }
        }

        yield* emitProgress("Decomposing objective", {
          workflow: "swarm",
          phase: "decompose",
          objective: input.objective,
        })

        const planEnabled = !cfg.agent?.plan?.disable
        const exploreEnabled = !cfg.agent?.explore?.disable
        const plannerAgent =
          (planEnabled ? yield* agents.get("plan") : undefined) ??
          (exploreEnabled ? yield* agents.get("explore") : undefined)

        const fallback = {
          planSource: "decomposed" as const,
          planningTokens: zeroTokens(),
          workItems: [
            {
              id: "w1",
              title: summarizeTitle(input.objective),
              prompt: input.objective,
              agent: targetAgent.name,
            },
          ],
        }
        if (!plannerAgent) return fallback

        const plannerResult = yield* runChildSession({
          ops: input.ops,
          activeSessions,
          parentSessionID: input.sessionID,
          title: "Swarm task decomposition (@planner)",
          agent: plannerAgent,
          permission: [{ permission: "*", pattern: "*", action: "deny" }],
          model: input.model,
          promptText: [
            `Decompose the following objective into 1 to ${workers} independent, non-overlapping subtasks.`,
            `Return ONLY a JSON array of objects with "title" and "prompt" string fields.`,
            `If the objective is a single cohesive task, return a 1-element array.`,
            "",
            `Objective: ${input.objective}`,
          ].join("\n"),
          timeoutMs: input.timeoutMs,
        })

        if (!plannerResult.ok) {
          return { ...fallback, planningTokens: plannerResult.tokens }
        }
        const parsedItems = parseTaskList(extractJsonBlock(plannerResult.output), workers)
        if (parsedItems.length < 2) {
          return { ...fallback, planningTokens: plannerResult.tokens }
        }
        return {
          planSource: "decomposed" as const,
          planningTokens: plannerResult.tokens,
          workItems: parsedItems.map((item, idx) => ({
            id: `w${idx + 1}`,
            title: item.title,
            prompt: item.prompt,
            agent: targetAgent.name,
          })),
        }
      })

      return yield* runWithAbort(
        input.abort,
        Effect.gen(function* () {
          const { planSource, planningTokens, workItems } = yield* planWorkItems()
          const workerPermission = buildChildPermission({
            cfg,
            parentSessionPermission: parentSession.permission ?? [],
            subagent: targetAgent,
          })

          yield* emitProgress(`Running ${workItems.length} swarm worker${workItems.length === 1 ? "" : "s"}`, {
            workflow: "swarm",
            phase: "execute",
            planSource,
            workerCount: workItems.length,
          })

          const resultsByIndex: Array<SwarmWorkerResult | undefined> = Array.from(
            { length: workItems.length },
            () => undefined,
          )

          const executeItem = Effect.fn("Orchestration.swarmWorker")(function* (item: WorkItem, index: number) {
            const childResult = yield* runChildSession({
              ops: input.ops,
              activeSessions,
              parentSessionID: input.sessionID,
              title: `${item.title} (@${targetAgent.name} swarm:${item.id})`,
              agent: targetAgent,
              permission: workerPermission,
              model: input.model,
              promptText: item.prompt,
              timeoutMs: input.timeoutMs,
            })

            const workerResult: SwarmWorkerResult = childResult.ok
              ? {
                  id: item.id,
                  title: item.title,
                  agent: targetAgent.name,
                  sessionID: childResult.sessionID,
                  status: "completed",
                  output: childResult.output,
                  durationMs: childResult.durationMs,
                  tokens: childResult.tokens,
                }
              : {
                  id: item.id,
                  title: item.title,
                  agent: targetAgent.name,
                  sessionID: childResult.sessionID,
                  status: "error",
                  error: childResult.error,
                  durationMs: childResult.durationMs,
                  tokens: childResult.tokens,
                }

            resultsByIndex[index] = workerResult
            yield* emitProgress(`Swarm worker ${item.id} ${workerResult.status}`, {
              workflow: "swarm",
              phase: "execute",
              workers: resultsByIndex.filter((w): w is SwarmWorkerResult => w !== undefined),
            })

            if (failFast && !childResult.ok) {
              return yield* Effect.fail(new WorkerAbortSignal(childResult.error))
            }
            return workerResult
          })

          const batchExit = yield* Effect.forEach(workItems, executeItem, {
            concurrency: Math.min(workers, workItems.length),
          }).pipe(Effect.exit)

          if (Exit.isFailure(batchExit)) {
            if (Cause.hasInterruptsOnly(batchExit.cause)) {
              return yield* Effect.failCause(batchExit.cause)
            }
            yield* cancelActive
          }

          const finalWorkers: SwarmWorkerResult[] = workItems.map((item, idx) => {
            const existing = resultsByIndex[idx]
            if (existing) return existing
            return {
              id: item.id,
              title: item.title,
              agent: item.agent,
              status: "cancelled",
              error: "Cancelled due to fail-fast",
              durationMs: 0,
              tokens: zeroTokens(),
            }
          })

          const totalTokens = finalWorkers.reduce((acc, w) => addTokens(acc, w.tokens), planningTokens)
          const succeeded = finalWorkers.filter((w) => w.status === "completed").length
          const status: SwarmResult["status"] =
            succeeded === finalWorkers.length ? "completed" : succeeded > 0 ? "partial" : "failed"

          const baseResult: Omit<SwarmResult, "synthesis"> = {
            status,
            objective: input.objective,
            planSource,
            workers: finalWorkers,
            totalTokens,
            durationMs: Date.now() - startedAt,
          }
          const result: SwarmResult = {
            ...baseResult,
            synthesis: formatSwarmSynthesis(baseResult),
          }
          yield* emitProgress(`Swarm ${status}`, {
            workflow: "swarm",
            phase: "done",
            status: result.status,
            workers: result.workers,
            totalTokens: result.totalTokens,
          })
          return result
        }),
        cancelActive,
      )
    })

    const teamwork: Interface["teamwork"] = Effect.fn("Orchestration.teamwork")(function* (input: TeamworkInput) {
      const startedAt = Date.now()
      if (!input.objective.trim()) {
        return yield* Effect.fail(new Error("Teamwork objective is required"))
      }
      const cfg = yield* config.get()
      const parentSession = yield* sessions.get(input.sessionID).pipe(
        Effect.mapError((err) => (err instanceof Error ? err : new Error(String(err)))),
      )
      yield* checkDepth(input.sessionID, cfg.subagent_depth ?? 1)

      const parentAgent = yield* agents.get(input.agent)
      if (!parentAgent) {
        return yield* Effect.fail(new Error(`Unknown parent agent: "${input.agent}"`))
      }

      const mode = input.mode ?? "auto"
      const maxRounds = Math.max(1, Math.min(3, input.maxRounds ?? 2))
      const workers = Math.max(1, Math.min(6, input.workers ?? 3))

      const planAgent = mode !== "implement" ? yield* requireTargetAgent("plan", cfg, { allowHidden: true }) : undefined
      const generalAgent = mode !== "plan-only" ? yield* requireTargetAgent("general", cfg) : undefined
      const exploreAgent = mode !== "plan-only" ? yield* requireTargetAgent("explore", cfg) : undefined

      const parentRuleset = Permission.merge(parentAgent.permission, parentSession.permission ?? [])
      if (mode === "auto" || mode === "implement") {
        if (
          Permission.evaluate("edit", "*", parentRuleset).action === "deny" ||
          Permission.evaluate("task", "general", parentRuleset).action === "deny"
        ) {
          return yield* Effect.fail(
            new Error(
              `Permission denied: "${parentAgent.name}" (read-only/plan mode) cannot run teamwork in "${mode}" mode. Use --mode=plan-only.`,
            ),
          )
        }
      }

      if (!input.bypassAgentCheck && input.ask) {
        const patterns =
          mode === "plan-only" ? ["plan"] : mode === "implement" ? ["general", "explore"] : ["plan", "general", "explore"]
        yield* input.ask({
          permission: "task",
          patterns,
          always: ["*"],
          metadata: { workflow: "teamwork", mode },
        })
      }

      const activeSessions = new Set<SessionID>()
      const cancelActive = cancelAllSessions(input.ops, activeSessions)
      const emitProgress = (title: string, metadata: Record<string, unknown>) =>
        input.onProgress ? input.onProgress({ title, metadata }).pipe(Effect.ignore) : Effect.void

      return yield* runWithAbort(
        input.abort,
        Effect.gen(function* () {
          const stages: TeamworkStageResult[] = []
          let specText = input.objective

          if (mode === "implement") {
            stages.push({
              stage: "spec",
              round: 1,
              status: "skipped",
              summary: "Skipped (mode=implement); using objective directly as specification.",
              durationMs: 0,
              tokens: zeroTokens(),
            })
          }

          if (mode !== "implement" && planAgent) {
            yield* emitProgress("Teamwork Stage 1: Spec", {
              workflow: "teamwork",
              stage: "spec",
              round: 1,
            })
            const planPermission = buildChildPermission({
              cfg,
              parentSessionPermission: parentSession.permission ?? [],
              subagent: planAgent,
            })
            const specRun = yield* runChildSession({
              ops: input.ops,
              activeSessions,
              parentSessionID: input.sessionID,
              title: "Teamwork Stage 1: Spec (@plan)",
              agent: planAgent,
              permission: planPermission,
              model: input.model,
              promptText: [
                "Inspect the relevant codebase files and produce a concise technical specification with:",
                "1. Objective",
                "2. Target Files & Boundaries",
                "3. Implementation Steps",
                "4. Verification Command(s)",
                `If the work splits cleanly into independent file-scoped tasks (up to ${workers}), also include a JSON code block { "tasks": [{ "title": "...", "prompt": "..." }] }.`,
                "",
                `Objective: ${input.objective}`,
              ].join("\n"),
              timeoutMs: input.timeoutMs,
            })

            if (!specRun.ok) {
              stages.push({
                stage: "spec",
                round: 1,
                status: "failed",
                sessionID: specRun.sessionID,
                summary: "",
                error: specRun.error,
                durationMs: specRun.durationMs,
                tokens: specRun.tokens,
              })
              const totalTokens = stages.reduce((acc, s) => addTokens(acc, s.tokens), zeroTokens())
              const base: Omit<TeamworkResult, "synthesis"> = {
                status: "failed",
                mode,
                objective: input.objective,
                rounds: 0,
                verdict: "failed",
                stages,
                totalTokens,
                durationMs: Date.now() - startedAt,
              }
              return { ...base, synthesis: formatTeamworkSynthesis(base) }
            }

            specText = specRun.output
            stages.push({
              stage: "spec",
              round: 1,
              status: "completed",
              sessionID: specRun.sessionID,
              summary: specRun.output,
              durationMs: specRun.durationMs,
              tokens: specRun.tokens,
            })

            if (mode === "plan-only") {
              const totalTokens = stages.reduce((acc, s) => addTokens(acc, s.tokens), zeroTokens())
              const base: Omit<TeamworkResult, "synthesis"> = {
                status: "completed",
                mode,
                objective: input.objective,
                rounds: 0,
                verdict: "plan_only",
                stages: [
                  ...stages,
                  {
                    stage: "synthesize",
                    round: 1,
                    status: "completed",
                    summary: specRun.output,
                    durationMs: 0,
                    tokens: zeroTokens(),
                  },
                ],
                totalTokens,
                durationMs: Date.now() - startedAt,
              }
              const result: TeamworkResult = {
                ...base,
                synthesis: formatTeamworkSynthesis(base),
              }
              yield* emitProgress("Teamwork plan-only completed", {
                workflow: "teamwork",
                stage: "done",
                status: result.status,
                verdict: result.verdict,
                stages: result.stages,
                totalTokens: result.totalTokens,
              })
              return result
            }
          }

          if (!generalAgent || !exploreAgent) {
            return yield* Effect.fail(new Error("Required teamwork agents (general, explore) are unavailable"))
          }

          const implPermission = buildChildPermission({
            cfg,
            parentSessionPermission: parentSession.permission ?? [],
            subagent: generalAgent,
          })
          const verifyPermission = buildChildPermission({
            cfg,
            parentSessionPermission: parentSession.permission ?? [],
            subagent: exploreAgent,
          })
          const disjointTasks =
            mode === "auto" && workers >= 2 ? parseTaskList(extractJsonBlock(specText), workers) : []

          const runImplementRound = Effect.fn("Orchestration.teamworkImplement")(function* (
            round: number,
            blockers: string,
          ) {
            const implStart = Date.now()
            if (round === 1 && disjointTasks.length >= 2) {
              const implRuns = yield* Effect.forEach(
                disjointTasks,
                (task, idx) =>
                  runChildSession({
                    ops: input.ops,
                    activeSessions,
                    parentSessionID: input.sessionID,
                    title: `Teamwork Stage 2 r${round} w${idx + 1}: ${task.title} (@general)`,
                    agent: generalAgent,
                    permission: implPermission,
                    model: input.model,
                    promptText: [
                      "Implement this scoped task following the specification below.",
                      "",
                      `Objective: ${input.objective}`,
                      `Specification:\n${specText}`,
                      "",
                      `Assigned Task (${task.title}):\n${task.prompt}`,
                    ].join("\n"),
                    timeoutMs: input.timeoutMs,
                  }),
                { concurrency: Math.min(workers, disjointTasks.length) },
              )
              const tokens = implRuns.reduce((acc, r) => addTokens(acc, r.tokens), zeroTokens())
              const succeeded = implRuns.some((r) => r.ok)
              const summary = implRuns
                .map((r, i) =>
                  r.ok
                    ? `Worker ${i + 1} (${disjointTasks[i]!.title}):\n${r.output}`
                    : `Worker ${i + 1} (${disjointTasks[i]!.title}) FAILED: ${r.error}`,
                )
                .join("\n\n")
              const error = succeeded
                ? undefined
                : implRuns
                    .map((r) => (r.ok ? "" : r.error))
                    .filter(Boolean)
                    .join("; ") || "Implementation failed"
              return {
                stage: "implement" as const,
                round,
                status: succeeded ? ("completed" as const) : ("failed" as const),
                sessionID: implRuns[0]?.sessionID,
                summary,
                ...(error ? { error } : {}),
                durationMs: Date.now() - implStart,
                tokens,
              } satisfies TeamworkStageResult
            }

            const implPrompt =
              round === 1
                ? [
                    "Implement the objective according to the specification below.",
                    "",
                    `Objective: ${input.objective}`,
                    `Specification:\n${specText}`,
                  ].join("\n")
                : [
                    `Remediation Round ${round}: Fix all issues identified by the reviewer below.`,
                    "",
                    `Objective: ${input.objective}`,
                    `Specification:\n${specText}`,
                    "",
                    `Reviewer Findings (CHANGES_REQUESTED):\n${blockers}`,
                  ].join("\n")

            const implRun = yield* runChildSession({
              ops: input.ops,
              activeSessions,
              parentSessionID: input.sessionID,
              title: `Teamwork Stage 2 r${round}: Implement (@general)`,
              agent: generalAgent,
              permission: implPermission,
              model: input.model,
              promptText: implPrompt,
              timeoutMs: input.timeoutMs,
            })
            return {
              stage: "implement" as const,
              round,
              status: implRun.ok ? ("completed" as const) : ("failed" as const),
              sessionID: implRun.sessionID,
              summary: implRun.ok ? implRun.output : "",
              ...(implRun.ok ? {} : { error: implRun.error }),
              durationMs: Date.now() - implStart,
              tokens: implRun.tokens,
            } satisfies TeamworkStageResult
          })

          let roundsExecuted = 0
          let blockers = ""
          let finalStatus: TeamworkResult["status"] = "needs_attention"
          let finalVerdict: TeamworkResult["verdict"] = "changes_requested"

          for (let round = 1; round <= maxRounds; round++) {
            roundsExecuted = round
            yield* emitProgress(`Teamwork Stage 2: Implement (round ${round}/${maxRounds})`, {
              workflow: "teamwork",
              stage: "implement",
              round,
              maxRounds,
            })

            const implStage = yield* runImplementRound(round, blockers)
            stages.push(implStage)
            if (implStage.status === "failed") {
              finalStatus = "failed"
              finalVerdict = "failed"
              break
            }

            yield* emitProgress(`Teamwork Stage 3: Verify (round ${round}/${maxRounds})`, {
              workflow: "teamwork",
              stage: "verify",
              round,
              maxRounds,
            })

            const verifyRun = yield* runChildSession({
              ops: input.ops,
              activeSessions,
              parentSessionID: input.sessionID,
              title: `Teamwork Stage 3 r${round}: Verify (@explore)`,
              agent: exploreAgent,
              permission: verifyPermission,
              model: input.model,
              promptText: [
                "Review and verify the implementation against the objective and specification.",
                "Inspect modified files (e.g. git status / git diff / file reads) and run relevant read-only checks if permitted.",
                "End your response with an explicit verdict line: `VERDICT: APPROVED` or `VERDICT: CHANGES_REQUESTED` followed by concise findings.",
                "",
                `Objective: ${input.objective}`,
                `Specification:\n${specText}`,
                "",
                `Implementation Summary:\n${implStage.summary}`,
              ].join("\n"),
              timeoutMs: input.timeoutMs,
            })

            if (!verifyRun.ok) {
              stages.push({
                stage: "verify",
                round,
                status: "failed",
                sessionID: verifyRun.sessionID,
                summary: "",
                error: verifyRun.error,
                durationMs: verifyRun.durationMs,
                tokens: verifyRun.tokens,
              })
              finalStatus = "failed"
              finalVerdict = "failed"
              break
            }

            const verdict = parseTeamworkVerdict(verifyRun.output)
            stages.push({
              stage: "verify",
              round,
              status: "completed",
              sessionID: verifyRun.sessionID,
              summary: verifyRun.output,
              durationMs: verifyRun.durationMs,
              tokens: verifyRun.tokens,
            })

            if (verdict === "approved") {
              finalStatus = "completed"
              finalVerdict = "approved"
              break
            }

            blockers = verifyRun.output
            finalStatus = "needs_attention"
            finalVerdict = "changes_requested"
          }

          const totalTokens = stages.reduce((acc, s) => addTokens(acc, s.tokens), zeroTokens())
          const base: Omit<TeamworkResult, "synthesis"> = {
            status: finalStatus,
            mode,
            objective: input.objective,
            rounds: roundsExecuted,
            verdict: finalVerdict,
            stages: [
              ...stages,
              {
                stage: "synthesize",
                round: Math.max(1, roundsExecuted),
                status: "completed",
                summary: `Completed ${roundsExecuted} round(s) with verdict ${finalVerdict}.`,
                durationMs: 0,
                tokens: zeroTokens(),
              },
            ],
            totalTokens,
            durationMs: Date.now() - startedAt,
          }
          const result: TeamworkResult = {
            ...base,
            synthesis: formatTeamworkSynthesis(base),
          }
          yield* emitProgress(`Teamwork ${result.status} (${result.verdict})`, {
            workflow: "teamwork",
            stage: "done",
            status: result.status,
            verdict: result.verdict,
            rounds: result.rounds,
            stages: result.stages,
            totalTokens: result.totalTokens,
          })
          return result
        }),
        cancelActive,
      )
    })

    return Service.of({ swarm, teamwork })
  }),
)

function cancelAllSessions(ops: SwarmInput["ops"], activeSessions: Set<SessionID>) {
  return Effect.gen(function* () {
    const ids = [...activeSessions]
    if (ids.length === 0) return
    yield* Effect.forEach(ids, (id) => ops.cancel(id).pipe(Effect.ignore), {
      concurrency: "unbounded",
      discard: true,
    })
  })
}

function extractAssistantFailure(result: SessionV1.WithParts): string | undefined {
  if (result.info.role === "assistant" && result.info.error) {
    return "message" in result.info.error.data && typeof result.info.error.data.message === "string"
      ? result.info.error.data.message
      : result.info.error.name
  }
  const failedTool = result.parts.findLast((item) => item.type === "tool" && item.state.status === "error")
  if (failedTool?.type === "tool" && failedTool.state.status === "error") {
    return failedTool.state.error
  }
  return undefined
}

function zeroTokens(): TokenUsage {
  return { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0, cost: 0 }
}

function addTokens(a: TokenUsage, b: TokenUsage): TokenUsage {
  return {
    input: a.input + b.input,
    output: a.output + b.output,
    reasoning: a.reasoning + b.reasoning,
    cacheRead: a.cacheRead + b.cacheRead,
    cacheWrite: a.cacheWrite + b.cacheWrite,
    cost: a.cost + b.cost,
  }
}

function summarizeTitle(text: string, maxLen = 60): string {
  const firstLine = text
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line.length > 0)
  const clean = (firstLine ?? text).replace(/\s+/g, " ").trim()
  if (clean.length <= maxLen) return clean
  return clean.slice(0, maxLen - 3) + "..."
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function parseJsonSafe(raw: string): unknown {
  return Option.getOrUndefined(Schema.decodeUnknownOption(Schema.UnknownFromJsonString)(raw))
}

function extractJsonBlock(text: string): unknown {
  const trimmed = text.trim()
  if (!trimmed) return undefined
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const candidate = fenced ? fenced[1]!.trim() : trimmed
  const parsed = parseJsonSafe(candidate)
  if (parsed !== undefined) return parsed
  const arrayStart = candidate.indexOf("[")
  const arrayEnd = candidate.lastIndexOf("]")
  if (arrayStart !== -1 && arrayEnd > arrayStart) {
    return parseJsonSafe(candidate.slice(arrayStart, arrayEnd + 1))
  }
  const objStart = candidate.indexOf("{")
  const objEnd = candidate.lastIndexOf("}")
  if (objStart !== -1 && objEnd > objStart) {
    return parseJsonSafe(candidate.slice(objStart, objEnd + 1))
  }
  return undefined
}

function parseTaskList(raw: unknown, maxWorkers: number): Array<{ title: string; prompt: string; agent?: string }> {
  const list = Array.isArray(raw) ? raw : isRecord(raw) && Array.isArray(raw.tasks) ? raw.tasks : []
  return list
    .filter((item): item is Record<string, unknown> => isRecord(item))
    .flatMap((item) => {
      const prompt = typeof item.prompt === "string" ? item.prompt.trim() : ""
      if (!prompt) return []
      const title = typeof item.title === "string" && item.title.trim() ? item.title.trim() : summarizeTitle(prompt)
      const agent = typeof item.agent === "string" && item.agent.trim() ? item.agent.trim() : undefined
      return [{ title, prompt, agent }]
    })
    .slice(0, maxWorkers)
}

function buildChildPermission(input: {
  cfg: Effect.Effect.Success<ReturnType<Config.Interface["get"]>>
  parentSessionPermission: PermissionV1.Ruleset
  subagent: Agent.Info
}): PermissionV1.Ruleset {
  const base = deriveSubagentSessionPermission({
    parentSessionPermission: input.parentSessionPermission,
    subagent: input.subagent,
  })
  const denyTools = ["swarm", "teamwork", "task", "todowrite", ...(input.cfg.experimental?.primary_tools ?? [])]
  const extraDenies: PermissionV1.Rule[] = denyTools.map((permission) => ({
    permission,
    pattern: "*",
    action: "deny",
  }))
  const filteredBase = base.filter(
    (rule) =>
      !extraDenies.some(
        (deny) => deny.permission === rule.permission && deny.pattern === rule.pattern && deny.action === rule.action,
      ),
  )
  return [...filteredBase, ...extraDenies]
}

function formatSwarmSynthesis(result: Omit<SwarmResult, "synthesis">): string {
  const completed = result.workers.filter((w) => w.status === "completed").length
  const errored = result.workers.filter((w) => w.status === "error").length
  const cancelled = result.workers.filter((w) => w.status === "cancelled").length
  const header = [
    `## Swarm Result (${result.status})`,
    `- **Objective**: ${result.objective}`,
    `- **Plan**: ${result.planSource} | **Workers**: ${completed} completed, ${errored} failed, ${cancelled} cancelled | **Duration**: ${result.durationMs}ms`,
    `- **Tokens**: in=${result.totalTokens.input} out=${result.totalTokens.output} reasoning=${result.totalTokens.reasoning} cache_read=${result.totalTokens.cacheRead} cost=$${result.totalTokens.cost.toFixed(4)}`,
  ]
  const sections = result.workers.map((worker) => {
    const body =
      worker.status === "completed"
        ? (worker.output?.trim() || "(no output)")
        : worker.status === "error"
          ? `Error: ${worker.error ?? "Worker failed"}`
          : "Cancelled"
    const meta = worker.sessionID ? ` (${worker.agent}, ${worker.durationMs}ms, session: ${worker.sessionID})` : ""
    return `### ${worker.id}: ${worker.title} [${worker.status}]${meta}\n${body}`
  })
  return [...header, "", ...sections].join("\n")
}

function formatTeamworkSynthesis(result: Omit<TeamworkResult, "synthesis">): string {
  const header = [
    `## Teamwork Result (${result.status})`,
    `- **Objective**: ${result.objective}`,
    `- **Mode**: ${result.mode} | **Rounds**: ${result.rounds} | **Verdict**: ${result.verdict} | **Duration**: ${result.durationMs}ms`,
    `- **Tokens**: in=${result.totalTokens.input} out=${result.totalTokens.output} reasoning=${result.totalTokens.reasoning} cache_read=${result.totalTokens.cacheRead} cost=$${result.totalTokens.cost.toFixed(4)}`,
  ]
  const sections = result.stages
    .filter((stage) => stage.stage !== "synthesize")
    .map((stage) => {
      const meta = stage.sessionID ? ` (session: ${stage.sessionID}, ${stage.durationMs}ms)` : ` (${stage.durationMs}ms)`
      const body =
        stage.status === "failed"
          ? `Error: ${stage.error ?? "Stage failed"}`
          : stage.summary.trim() || `(${stage.status})`
      return `### Stage: ${stage.stage} (round ${stage.round}) [${stage.status}]${meta}\n${body}`
    })
  return [...header, "", ...sections].join("\n")
}

export const node = LayerNode.make({
  service: Service,
  layer,
  deps: [Session.node, Agent.node, Config.node, Permission.node],
})
