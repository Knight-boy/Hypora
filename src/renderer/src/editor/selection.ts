export type EditorSelection = { anchor: number; head: number }

export function sameEditorSelection(a: EditorSelection | null, b: EditorSelection | null): boolean {
  if (a == null || b == null) return a === b
  return a.anchor === b.anchor && a.head === b.head
}

export function clampEditorSelection(selection: EditorSelection, maxPos: number): EditorSelection {
  const max = Number.isFinite(maxPos) ? Math.max(0, Math.trunc(maxPos)) : 0
  const clamp = (value: number): number => {
    const safe = Number.isFinite(value) ? Math.trunc(value) : 0
    return Math.min(max, Math.max(0, safe))
  }
  return { anchor: clamp(selection.anchor), head: clamp(selection.head) }
}
