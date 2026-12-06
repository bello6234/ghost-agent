import { Database } from "@ghost-ai/core/database/database"
import { PositiveInt } from "@ghost-ai/core/schema"
import { Deferred, Effect, Fiber, Schema } from "effect"
import { EffectBridge } from "@/effect/bridge"
import { Orchestration } from "@/orchestration"
import { MessageV2 } from "@/session/message-v2"
import type { TaskPromptOps } from "./task"
import * as Tool from "./tool"

const DESCRIPTION =
  "Run parallel worker subagents on an objective or explicit tasks and synthesize results. Use for independent research, audits, or non-overlapping edits."

export const Parameters = Schema.Struct({
  objective: Schema.String.annotate({ description: "Overall objective for the swarm" }),
  tasks: Schema.optional(Schema.Array(Schema.String)).annotate({
    description: "Optional explicit list of independent tasks to run in parallel",
  }),
  workers: Schema.optional(PositiveInt).annotate({
    description: "Maximum concurrent workers (1-8, default 4)",
  }),
  agent: Schema.optional(Schema.String).annotate({
    description: "Subagent type for workers (default general)",
  }),
  timeoutMs: Schema.optional(PositiveInt).annotate({
    description: "Optional per-worker timeout in milliseconds",
  }),
  failFast: Schema.optional(Schema.Boolean).annotate({
    description: "Cancel remaining workers on first failure (default false)",
  }),
})

export const SwarmTool = Tool.define(
  "swarm",
  Effect.gen(function* () {
    const orchestration = yield* Orchestration.Service
    const database = yield* Database.Service

    const run = Effect.fn("SwarmTool.execute")(function* (
      params: Schema.Schema.Type<typeof Parameters>,
      ctx: Tool.Context,
    ) {
      const ops = ctx.extra?.promptOps as TaskPromptOps | undefined
      if (!ops) return yield* Effect.fail(new Error("SwarmTool requires promptOps in ctx.extra"))

      const msg = yield* MessageV2.get({ sessionID: ctx.sessionID, messageID: ctx.messageID }).pipe(
        Effect.provideService(Database.Service, database),
        Effect.orDie,
      )
      if (msg.info.role !== "assistant") return yield* Effect.fail(new Error("Not an assistant message"))

      const model = {
        providerID: msg.info.providerID,
        modelID: msg.info.modelID,
        variant: msg.info.variant,
      }

      if (ctx.abort.aborted) return yield* Effect.interrupt
      const bridge = yield* EffectBridge.make()
      const aborted = yield* Deferred.make<void>()
      const onAbort = () => {
        bridge.fork(Deferred.succeed(aborted, undefined).pipe(Effect.ignore))
      }

      const result = yield* Effect.acquireUseRelease(
        Effect.sync(() => {
          ctx.abort.addEventListener("abort", onAbort, { once: true })
        }),
        () =>
          Effect.gen(function* () {
            const fiber = yield* orchestration
              .swarm({
                sessionID: ctx.sessionID,
                messageID: ctx.messageID,
                agent: ctx.agent,
                model,
                objective: params.objective,
                tasks: params.tasks,
                workers: params.workers,
                targetAgent: params.agent,
                timeoutMs: params.timeoutMs,
                failFast: params.failFast,
                bypassAgentCheck: ctx.extra?.bypassAgentCheck === true,
                abort: ctx.abort,
                ops,
                ask: ctx.ask,
                onProgress: (progress) => ctx.metadata({ title: progress.title, metadata: progress.metadata }),
              })
              .pipe(Effect.forkChild)
            const watcher = yield* Deferred.await(aborted).pipe(
              Effect.andThen(Fiber.interrupt(fiber)),
              Effect.forkChild,
            )
            return yield* Fiber.join(fiber).pipe(Effect.ensuring(Fiber.interrupt(watcher)))
          }),
        () =>
          Effect.sync(() => {
            ctx.abort.removeEventListener("abort", onAbort)
          }),
      )

      return {
        title: `Swarm: ${params.objective.slice(0, 60)}`,
        metadata: result,
        output: result.synthesis,
      }
    })

    return {
      description: DESCRIPTION,
      parameters: Parameters,
      execute: (params: Schema.Schema.Type<typeof Parameters>, ctx: Tool.Context) =>
        run(params, ctx).pipe(Effect.orDie),
    }
  }),
)
