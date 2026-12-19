export type MenuPositionInput = {
  x: number
  y: number
  menuWidth: number
  menuHeight: number
  viewportWidth: number
  viewportHeight: number
  margin?: number
}

export function clampMenuPosition(input: MenuPositionInput): { left: number; top: number } {
  const margin = input.margin ?? 8
  const maxLeft = Math.max(margin, input.viewportWidth - margin - input.menuWidth)
  const maxTop = Math.max(margin, input.viewportHeight - margin - input.menuHeight)
  return {
    left: Math.min(Math.max(input.x, margin), maxLeft),
    top: Math.min(Math.max(input.y, margin), maxTop),
  }
}
