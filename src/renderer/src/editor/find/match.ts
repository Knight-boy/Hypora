export type FindSegment = {
  text: string
  /** ProseMirror document position of the first character in this segment. */
  startPos: number
}

export type FindMatch = {
  segmentIndex: number
  /** Inclusive offset inside the segment text. */
  start: number
  /** Exclusive offset inside the segment text. */
  end: number
  /** Inclusive ProseMirror document position. */
  from: number
  /** Exclusive ProseMirror document position. */
  to: number
}

export function findMatches(
  segments: readonly FindSegment[],
  query: string,
  caseSensitive: boolean,
): FindMatch[] {
  if (query.length === 0) return []
  const needle = caseSensitive ? query : query.toLowerCase()
  const matches: FindMatch[] = []
  for (let segmentIndex = 0; segmentIndex < segments.length; segmentIndex += 1) {
    const segment = segments[segmentIndex]
    const haystack = caseSensitive ? segment.text : segment.text.toLowerCase()
    let offset = 0
    while (offset <= haystack.length - needle.length) {
      const found = haystack.indexOf(needle, offset)
      if (found < 0) break
      const end = found + needle.length
      matches.push({
        segmentIndex,
        start: found,
        end,
        from: segment.startPos + found,
        to: segment.startPos + end,
      })
      offset = Math.max(end, found + 1)
    }
  }
  return matches
}

export function findAdjacentIndex(matches: readonly FindMatch[], preferredFrom: number): number {
  if (matches.length === 0) return -1
  for (let index = 0; index < matches.length; index += 1) {
    if (matches[index].from >= preferredFrom) return index
  }
  return matches.length - 1
}
