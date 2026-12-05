import { run as runTui, type TuiInput } from "@ghost-ai/tui"
import { Global } from "@ghost-ai/core/global"
import { AppNodeBuilder } from "@ghost-ai/core/effect/app-node-builder"
import { Effect } from "effect"

export function run(input: TuiInput) {
  return runTui(input).pipe(Effect.provide(AppNodeBuilder.build(Global.node)))
}
