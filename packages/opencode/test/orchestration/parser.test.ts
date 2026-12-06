import { describe, expect, test } from "bun:test"
import { Orchestration } from "@/orchestration"

function expectInvalid(command: string, fn: () => unknown) {
  let caught: unknown
  try {
    fn()
  } catch (err) {
    caught = err
  }
  expect(caught).toBeInstanceOf(Orchestration.InvalidInputError)
  if (caught instanceof Orchestration.InvalidInputError) {
    expect(caught.command).toBe(command)
    expect(caught.message.length).toBeGreaterThan(0)
  }
}

describe("orchestration.parser", () => {
  describe("parseSwarmArgs", () => {
    test("parses single objective with defaults", () => {
      expect(Orchestration.parseSwarmArgs("audit auth and session storage")).toEqual({
        kind: "run",
        objective: "audit auth and session storage",
        tasks: [],
        workers: 4,
        agent: "general",
        failFast: false,
      })
    })

    test("splits || multi-task prompts and trims segments", () => {
      expect(Orchestration.parseSwarmArgs("audit auth || check sql queries || review tests")).toEqual({
        kind: "run",
        objective: "audit auth || check sql queries || review tests",
        tasks: ["audit auth", "check sql queries", "review tests"],
        workers: 4,
        agent: "general",
        failFast: false,
      })
    })

    test("keeps quoted || inside a single objective", () => {
      expect(Orchestration.parseSwarmArgs('"a || b"')).toEqual({
        kind: "run",
        objective: "a || b",
        tasks: [],
        workers: 4,
        agent: "general",
        failFast: false,
      })
    })

    test("parses = and space-separated flags anywhere before --", () => {
      expect(
        Orchestration.parseSwarmArgs(
          "--workers=6 --agent explore --timeout 2500 --fail-fast inspect src || check docs",
        ),
      ).toEqual({
        kind: "run",
        objective: "inspect src || check docs",
        tasks: ["inspect src", "check docs"],
        workers: 6,
        agent: "explore",
        timeoutMs: 2500,
        failFast: true,
      })

      expect(
        Orchestration.parseSwarmArgs("task one --workers 2 --agent=plan --timeout=900 --fail-fast=false"),
      ).toEqual({
        kind: "run",
        objective: "task one",
        tasks: [],
        workers: 2,
        agent: "plan",
        timeoutMs: 900,
        failFast: false,
      })
    })

    test("returns help for --help and -h", () => {
      expect(Orchestration.parseSwarmArgs("--help")).toEqual({ kind: "help" })
      expect(Orchestration.parseSwarmArgs("-h")).toEqual({ kind: "help" })
      expect(Orchestration.parseSwarmArgs("--workers=2 -h something")).toEqual({ kind: "help" })
    })

    test("stops flag parsing after --", () => {
      expect(Orchestration.parseSwarmArgs("--workers=2 -- --unknown-flag --help")).toEqual({
        kind: "run",
        objective: "--unknown-flag --help",
        tasks: [],
        workers: 2,
        agent: "general",
        failFast: false,
      })
    })

    test("rejects unknown flags, invalid bounds, missing values, and empty inputs", () => {
      expectInvalid("swarm", () => Orchestration.parseSwarmArgs(""))
      expectInvalid("swarm", () => Orchestration.parseSwarmArgs("   "))
      expectInvalid("swarm", () => Orchestration.parseSwarmArgs("--workers=3"))
      expectInvalid("swarm", () => Orchestration.parseSwarmArgs("--bogus objective"))
      expectInvalid("swarm", () => Orchestration.parseSwarmArgs("--workers=0 objective"))
      expectInvalid("swarm", () => Orchestration.parseSwarmArgs("--workers=9 objective"))
      expectInvalid("swarm", () => Orchestration.parseSwarmArgs("--workers=abc objective"))
      expectInvalid("swarm", () => Orchestration.parseSwarmArgs("--workers"))
      expectInvalid("swarm", () => Orchestration.parseSwarmArgs("--agent= objective"))
      expectInvalid("swarm", () => Orchestration.parseSwarmArgs("--timeout=0 objective"))
      expectInvalid("swarm", () => Orchestration.parseSwarmArgs("--timeout=-10 objective"))
      expectInvalid("swarm", () => Orchestration.parseSwarmArgs("--fail-fast=maybe objective"))
      expectInvalid("swarm", () => Orchestration.parseSwarmArgs('"unterminated'))
      expectInvalid("swarm", () => Orchestration.parseSwarmArgs("first || "))
      expectInvalid("swarm", () => Orchestration.parseSwarmArgs("|| second"))
    })
  })

  describe("parseTeamworkArgs", () => {
    test("parses objective with defaults", () => {
      expect(Orchestration.parseTeamworkArgs("implement pagination")).toEqual({
        kind: "run",
        objective: "implement pagination",
        mode: "auto",
        maxRounds: 2,
        workers: 3,
      })
    })

    test("parses mode, max-rounds, workers, timeout, and --", () => {
      expect(
        Orchestration.parseTeamworkArgs(
          "--mode=plan-only --max-rounds=3 --workers 5 --timeout=12000 audit api",
        ),
      ).toEqual({
        kind: "run",
        objective: "audit api",
        mode: "plan-only",
        maxRounds: 3,
        workers: 5,
        timeoutMs: 12000,
      })

      expect(Orchestration.parseTeamworkArgs("--mode implement -- --unknown-flag fix bug")).toEqual({
        kind: "run",
        objective: "--unknown-flag fix bug",
        mode: "implement",
        maxRounds: 2,
        workers: 3,
      })
    })

    test("returns help for --help and -h", () => {
      expect(Orchestration.parseTeamworkArgs("--help")).toEqual({ kind: "help" })
      expect(Orchestration.parseTeamworkArgs("-h")).toEqual({ kind: "help" })
    })

    test("rejects unknown flags, invalid mode, out-of-range bounds, and empty objective", () => {
      expectInvalid("teamwork", () => Orchestration.parseTeamworkArgs(""))
      expectInvalid("teamwork", () => Orchestration.parseTeamworkArgs("--mode=auto"))
      expectInvalid("teamwork", () => Orchestration.parseTeamworkArgs("--unknown objective"))
      expectInvalid("teamwork", () => Orchestration.parseTeamworkArgs("--mode=fast objective"))
      expectInvalid("teamwork", () => Orchestration.parseTeamworkArgs("--max-rounds=0 objective"))
      expectInvalid("teamwork", () => Orchestration.parseTeamworkArgs("--max-rounds=4 objective"))
      expectInvalid("teamwork", () => Orchestration.parseTeamworkArgs("--workers=0 objective"))
      expectInvalid("teamwork", () => Orchestration.parseTeamworkArgs("--workers=7 objective"))
      expectInvalid("teamwork", () => Orchestration.parseTeamworkArgs("--timeout=0 objective"))
      expectInvalid("teamwork", () => Orchestration.parseTeamworkArgs("'unterminated"))
    })
  })

  describe("parseTeamworkVerdict & isDirective", () => {
    test("conservatively parses reviewer verdicts", () => {
      expect(Orchestration.parseTeamworkVerdict("Looks great.\nVERDICT: APPROVED")).toBe("approved")
      expect(Orchestration.parseTeamworkVerdict("All checks pass. APPROVED")).toBe("approved")
      expect(Orchestration.parseTeamworkVerdict("VERDICT: CHANGES_REQUESTED\nFix null check")).toBe("changes_requested")
      expect(Orchestration.parseTeamworkVerdict("NOT APPROVED yet")).toBe("changes_requested")
      expect(Orchestration.parseTeamworkVerdict("UNAPPROVED")).toBe("changes_requested")
      expect(Orchestration.parseTeamworkVerdict("APPROVED previously but CHANGES_REQUESTED now")).toBe(
        "changes_requested",
      )
      expect(Orchestration.parseTeamworkVerdict("")).toBe("changes_requested")
      expect(Orchestration.parseTeamworkVerdict("Looks mostly okay")).toBe("changes_requested")
    })

    test("validates runtime directives", () => {
      expect(
        Orchestration.isDirective({
          kind: "swarm",
          args: { kind: "run", objective: "check", tasks: [], workers: 2, agent: "general", failFast: false },
        }),
      ).toBe(true)
      expect(
        Orchestration.isDirective({
          kind: "teamwork",
          args: { kind: "run", objective: "build", mode: "auto", maxRounds: 2, workers: 3 },
        }),
      ).toBe(true)
      expect(Orchestration.isDirective({ kind: "swarm", args: { kind: "help" } })).toBe(false)
      expect(Orchestration.isDirective({ kind: "other", args: { kind: "run", objective: "x" } })).toBe(false)
      expect(Orchestration.isDirective(null)).toBe(false)
    })
  })
})
