import { Database } from "@ghost-ai/core/database/database"
import { PositiveInt } from "@ghost-ai/core/schema"
import { Deferred, Effect, Fiber, Schema } from "effect"
import { EffectBridge } from "@/effect/bridge"
import { Orchestration } from "@/orchestration"
import { MessageV2 } from "@/session/message-v2"
import type { TaskPromptOps } from "./task"
import * as Tool from "./tool"

const DESCRIPTION =
  "Run a staged spec -> implement -> verify/review workflow with automated remediation rounds. Use for multi-step features or fixes needing planning and review."

export const Parameters = Schema.Struct({
  objective: Schema.String.annotate({ description: "Goal for the staged workflow" }),
  mode: Schema.optional(Schema.Literals(["auto", "plan-only", "implement"])).annotate({
    description: "Workflow mode: auto (spec+implement+verify), plan-only, or implement",
  }),
  maxRounds: Schema.optional(PositiveInt).annotate({
    description: "Maximum implement->verify remediation rounds (1-3, default 2)",
  }),
  workers: Schema.optional(PositiveInt).annotate({
    description: "Maximum parallel workers during implement stage (1-6, default 3)",
  }),
  timeoutMs: Schema.optional(PositiveInt).annotate({
    description: "Optional per-stage/worker timeout in milliseconds",
  }),
})

export const TeamworkTool = Tool.define(
  "teamwork",
  Effect.gen(function* () {
    const orchestration = yield* Orchestration.Service
    const database = yield* Database.Service

    const run = Effect.fn("TeamworkTool.execute")(function* (
      params: Schema.Schema.Type<typeof Parameters>,
      ctx: Tool.Context,
    ) {
      const ops = ctx.extra?.promptOps as TaskPromptOps | undefined
      if (!ops) return yield* Effect.fail(new Error("TeamworkTool requires promptOps in ctx.extra"))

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
              .teamwork({
                sessionID: ctx.sessionID,
                messageID: ctx.messageID,
                agent: ctx.agent,
                model,
                objective: params.objective,
                mode: params.mode,
                maxRounds: params.maxRounds,
                workers: params.workers,
                timeoutMs: params.timeoutMs,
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
        title: `Teamwork (${result.verdict}): ${params.objective.slice(0, 50)}`,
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
