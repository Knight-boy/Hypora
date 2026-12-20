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
  // 字面量正则在原串上匹配，避免 toLowerCase 改变长度（如 İ → i̇）导致位置错位。
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), caseSensitive ? 'g' : 'gi')
  const matches: FindMatch[] = []
  for (let segmentIndex = 0; segmentIndex < segments.length; segmentIndex += 1) {
    const segment = segments[segmentIndex]
    pattern.lastIndex = 0
    let found = pattern.exec(segment.text)
    while (found !== null) {
      const start = found.index
      const end = start + found[0].length
      if (end === start) {
        pattern.lastIndex += 1
      } else {
        matches.push({
          segmentIndex,
          start,
          end,
          from: segment.startPos + start,
          to: segment.startPos + end,
        })
      }
      found = pattern.exec(segment.text)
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
