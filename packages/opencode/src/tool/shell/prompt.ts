import { Schema } from "effect"
import DESCRIPTION from "./shell.txt"
import { PositiveInt } from "@ghost-ai/core/schema"
import { Global } from "@ghost-ai/core/global"

const PS = new Set(["powershell", "pwsh"])
const CMD = new Set(["cmd"])

export type Limits = {
  maxLines: number
  maxBytes: number
}

export function parameterSchema() {
  return Schema.Struct({
    command: Schema.String.annotate({ description: "The command to execute" }),
    timeout: Schema.optional(PositiveInt).annotate({ description: "Optional timeout in milliseconds" }),
    workdir: Schema.optional(Schema.String).annotate({
      description: `The working directory to run the command in. Defaults to the current directory. Use this instead of 'cd' commands.`,
    }),
  })
}

export const Parameters = parameterSchema()
export type Parameters = Schema.Schema.Type<typeof Parameters>

function renderPrompt(template: string, values: Record<string, string>) {
  return template.replace(/\$\{(\w+)\}/g, (_, key: string) => {
    const value = values[key]
    if (value === undefined) throw new Error(`Missing shell prompt value: ${key}`)
    return value
  })
}

function shellDisplayName(name: string) {
  if (name === "pwsh") return "PowerShell (7+)"
  if (name === "powershell") return "Windows PowerShell (5.1)"
  if (name === "cmd") return "cmd.exe"
  return name
}

function powershellNotes(name: string) {
  if (name === "pwsh") {
    return `# PowerShell (7+) notes: supports \`&&\`/\`||\`; quote strings with spaces (\`& "path/to/exe" args\`); prefer full cmdlets (\`Get-ChildItem\`, \`Set-Content\`) over aliases; escape with backtick.`
  }
  if (name === "powershell") {
    return `# Windows PowerShell (5.1) notes: chain with \`cmd1; if ($?) { cmd2 }\`; quote paths (\`& "path/to/exe" args\`); prefer full cmdlets over aliases; escape with backtick.`
  }
  return ""
}

function chainGuidance(name: string) {
  if (name === "powershell") {
    return "Chain dependent commands with `cmd1; if ($?) { cmd2 }` (PowerShell 5.1 lacks `&&`)."
  }
  if (PS.has(name) || CMD.has(name)) {
    return "Chain dependent commands in one call with `&&`; run independent commands in parallel calls."
  }
  return "Chain dependent commands in one call with `&&`; run independent commands in parallel calls."
}

function bashCommandSection(chain: string, limits: Limits, defaultTimeoutMs: number) {
  return `Usage:
- Quote paths containing spaces with double quotes.
- \`command\` is required; optional \`timeout\` in ms (commands will time out after ${defaultTimeoutMs}ms).
- Output exceeding ${limits.maxLines} lines or ${limits.maxBytes} bytes is truncated and saved to a file (search/read it instead of piping through \`head\`/\`tail\`).
- Avoid \`find\`, \`grep\`, \`cat\`, \`head\`, \`tail\`, \`sed\`, \`awk\`, \`echo\` when Glob/Grep/Read/Edit/Write or direct text output apply.
- ${chain} Use \`;\` only when order matters regardless of exit code. Do not separate commands with newlines.
- Use \`workdir\` instead of \`cd <dir> && <cmd>\`.`
}

function powershellCommandSection(
  name: string,
  chain: string,
  pathSep: string,
  limits: Limits,
  defaultTimeoutMs: number,
) {
  return `${powershellNotes(name)}
Usage:
- Quote paths containing spaces (e.g., \`& "path with spaces${pathSep}script.ps1"\`).
- \`command\` is required; optional \`timeout\` in ms (commands will time out after ${defaultTimeoutMs}ms).
- Output exceeding ${limits.maxLines} lines or ${limits.maxBytes} bytes is truncated and saved to a file (do not use \`Select-Object -First/-Last\`).
- Prefer Glob/Grep/Read/Edit/Write and direct text over PowerShell file/content cmdlets.
- ${chain} Use \`;\` only when failure is acceptable. Do not separate commands with newlines.
- Use \`workdir\` instead of \`Set-Location\`.`
}

function cmdCommandSection(chain: string, limits: Limits, defaultTimeoutMs: number) {
  return `# cmd.exe notes: double-quote spaced paths, use \`%VAR%\`, \`if exist\`, and \`call\` for batch files.
Usage:
- \`command\` is required; optional \`timeout\` in ms (commands will time out after ${defaultTimeoutMs}ms).
- Output exceeding ${limits.maxLines} lines or ${limits.maxBytes} bytes is truncated and saved to a file (do not use \`more\`).
- Prefer Glob/Grep/Read/Edit/Write and direct text over \`dir /s\`, \`findstr\`, \`type\`, \`copy\`, \`echo\`.
- ${chain} Use \`&\` only when failure is acceptable. Do not separate commands with newlines.
- Use \`workdir\` instead of \`cd /d\`.`
}

function profile(name: string, platform: NodeJS.Platform, limits: Limits, defaultTimeoutMs: number) {
  const isPowerShell = PS.has(name)
  const chain = chainGuidance(name)
  if (CMD.has(name)) {
    return {
      intro: `Executes a ${shellDisplayName(name)} command.`,
      workdirSection: "Defaults to current working directory; use `workdir` instead of `cd`.",
      commandSection: cmdCommandSection(chain, limits, defaultTimeoutMs),
    }
  }
  if (isPowerShell) {
    return {
      intro: `Executes a ${shellDisplayName(name)} command.`,
      workdirSection: "Defaults to current working directory; use `workdir` instead of `cd`.",
      commandSection: powershellCommandSection(
        name,
        chain,
        platform === "win32" ? "\\" : "/",
        limits,
        defaultTimeoutMs,
      ),
    }
  }
  return {
    intro: "Executes a bash command in a persistent shell session.",
    workdirSection: "Defaults to current working directory; use `workdir` instead of `cd`.",
    commandSection: bashCommandSection(chain, limits, defaultTimeoutMs),
  }
}

export function render(name: string, platform: NodeJS.Platform, limits: Limits, defaultTimeoutMs: number) {
  const selected = profile(name, platform, limits, defaultTimeoutMs)
  return {
    description: renderPrompt(DESCRIPTION, {
      intro: selected.intro,
      os: platform,
      shell: name,
      tmp: Global.Path.tmp,
      workdirSection: selected.workdirSection,
      commandSection: selected.commandSection,
    }),
    parameters: parameterSchema(),
  }
}

export * as ShellPrompt from "./prompt"
