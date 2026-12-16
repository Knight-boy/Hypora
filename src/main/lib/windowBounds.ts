export type Rect = { x: number; y: number; width: number; height: number }

export function isBoundsVisible(bounds: Rect, workAreas: readonly Rect[]): boolean {
  for (const area of workAreas) {
    const overlapWidth =
      Math.min(bounds.x + bounds.width, area.x + area.width) - Math.max(bounds.x, area.x)
    const overlapHeight =
      Math.min(bounds.y + bounds.height, area.y + area.height) - Math.max(bounds.y, area.y)
    if (overlapWidth >= 100 && overlapHeight >= 100) return true
  }
  return false
}
