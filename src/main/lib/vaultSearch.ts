import type { VaultSearchMatch } from '../../shared/ipc'

export type SearchLineMatch = VaultSearchMatch

const MAX_LINE_LENGTH = 400

function windowAround(line: string, start: number, end: number): { text: string; start: number; end: number } {
  if (line.length <= MAX_LINE_LENGTH) return { text: line, start, end }
  const padding = Math.floor((MAX_LINE_LENGTH - (end - start)) / 2)
  const from = Math.max(0, start - padding)
  const to = Math.min(line.length, from + MAX_LINE_LENGTH)
  const adjustedFrom = Math.max(0, to - MAX_LINE_LENGTH)
  return { text: line.slice(adjustedFrom, to), start: start - adjustedFrom, end: end - adjustedFrom }
}

export function findMatchesInText(
  text: string,
  query: string,
  limits: { perFile: number; totalRemaining: number },
): { matches: SearchLineMatch[]; truncated: boolean } {
  const matches: SearchLineMatch[] = []
  const needle = query.toLowerCase()
  if (needle.length === 0) return { matches, truncated: false }
  const lines = text.split('\n')
  for (let index = 0; index < lines.length; index += 1) {
    if (matches.length >= limits.perFile || matches.length >= limits.totalRemaining) {
      return { matches, truncated: true }
    }
    const line = lines[index].replace(/\r$/, '')
    const at = line.toLowerCase().indexOf(needle)
    if (at < 0) continue
    matches.push({ line: index + 1, ...windowAround(line, at, at + needle.length) })
  }
  const truncated = matches.length >= limits.perFile || matches.length >= limits.totalRemaining
  return { matches, truncated }
}
