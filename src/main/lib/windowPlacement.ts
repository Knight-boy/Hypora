import type { Rect } from './windowBounds'

export const CASCADE_OFFSET = 24

export function cascadeWindowBounds(creator: Rect, workArea: Rect, offset = CASCADE_OFFSET): Rect {
  const width = Math.min(creator.width, workArea.width)
  const height = Math.min(creator.height, workArea.height)
  const x = Math.min(workArea.x + workArea.width - width, Math.max(workArea.x, creator.x + offset))
  const y = Math.min(workArea.y + workArea.height - height, Math.max(workArea.y, creator.y + offset))
  return { x, y, width, height }
}
