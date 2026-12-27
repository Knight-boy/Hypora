export type BlockContainer = {
  childCount: number
  child(index: number): { nodeSize: number }
}

// 返回 pos 所在顶层块（文档直接子节点）的 [from, to) 范围；空文档返回 null。
export function findTopLevelBlockRange(
  doc: BlockContainer,
  pos: number,
): { from: number; to: number } | null {
  if (doc.childCount === 0) return null
  let total = 0
  for (let index = 0; index < doc.childCount; index += 1) total += doc.child(index).nodeSize
  const clamped = Math.max(0, Math.min(pos, total))
  let offset = 0
  for (let index = 0; index < doc.childCount; index += 1) {
    const end = offset + doc.child(index).nodeSize
    if (clamped < end || (index === doc.childCount - 1 && clamped <= end)) {
      return { from: offset, to: end }
    }
    offset = end
  }
  return null
}
