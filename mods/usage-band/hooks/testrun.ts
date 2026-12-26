import type { Tests } from '../types'

// A Bash command that runs a test suite: a runner in command position, so a runner's name in an argument, a quoted text
// or a heredoc is not a run. shortcut: a list of the common runners; add one when a project's runner is missed.
// FLAGS: options between a tool and its subcommand, each with an optional value (cargo --locked test, pnpm -C app test).
const FLAGS = String.raw`(?:\s+[-+]\S+(?:\s+[^-\s]\S*)?)*?\s+`
// What may stand before the runner: variables, shell words, and tools that run another command.
const BEFORE = String.raw`(?:(?:\w+=\S*|!|\{|if|then|do|else|time|env|exec|command|nohup|timeout(?:\s+-\S+)*\s+\S+|npx|bunx|(?:pnpm|npm|yarn|bun|bundle)(?:\s+(?:run|exec|dlx|x))?|(?:uv|poetry|pipenv)${FLAGS}run|python3?\s+-m)\s+)*`
const RUNNER = String.raw`(?:(?:\S*/)?(?:vitest|jest|pytest|mocha|rspec|phpunit)|(?:\S*/)?playwright\s+test|cargo${FLAGS}(?:test|nextest\s+run)|(?:pnpm|npm|yarn|bun)${FLAGS}(?:run\s+)?test(?::\S+)?|(?:go|deno|swift|xcodebuild|maestro|mix|dotnet|mvn|(?:\./)?gradlew?)${FLAGS}test|claude\s+plugin\s+test|node(?:\s+\S+)*?\s+--test)`
const RUN = new RegExp(`^${BEFORE}${RUNNER}(?=\\s|$)(?!.*\\s--(?:version|help)\\b)`)

export const isTestCommand = (command: string) =>
  command
    .replace(/<<-?\s*(['"]?)(\w+)\1[\s\S]*?\n\s*\2(?=\s|$)/g, '')
    .replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, '""')
    .split(/&&|\|\||[;|&()\n]/)
    .some(part => RUN.test(part.trim()))

// Passed and failed counts from a runner's summary line, when it prints one.
export function testCounts(output: string): Pick<Tests, 'passed' | 'failed'> {
  const last = (re: RegExp) => {
    const all = [...output.matchAll(re)]
    const n = all.length > 0 ? Number(all[all.length - 1]![1]) : undefined
    return Number.isFinite(n) ? n : undefined
  }
  return { passed: last(/(\d+)\s+(?:tests?\s+)?pass(?:ed|ing)?\b/gi), failed: last(/(\d+)\s+(?:tests?\s+)?fail(?:ed|ures?|ing)?\b/gi) }
}

export function testOutcome(isError: boolean, output: string): Tests {
  const counts = testCounts(output)
  return { state: isError || (counts.failed ?? 0) > 0 ? 'fail' : 'pass', ...counts }
}

// A file whose change makes the last test run stale: source code, not docs or config.
export const isCode = (path: string) => /\.(m?[jt]sx?|cjs|py|rb|go|rs|swift|kt|java|cs|php|ex|exs|c|cc|cpp|h|hpp|vue|svelte)$/i.test(path)
