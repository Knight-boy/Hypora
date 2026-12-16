export function numberFootnotes(labels: readonly string[]): Map<string, number> {
  const numbers = new Map<string, number>()
  let next = 1
  for (const label of labels) {
    if (numbers.has(label)) continue
    numbers.set(label, next)
    next += 1
  }
  return numbers
}
