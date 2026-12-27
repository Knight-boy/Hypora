import { $prose } from '@milkdown/kit/utils'
import { Plugin, PluginKey } from '@milkdown/kit/prose/state'
import type { EditorView } from '@milkdown/kit/prose/view'

const typewriterKey = new PluginKey('hypora-typewriter')

export function centerCaretInScrollContainer(view: EditorView): void {
  if (view.isDestroyed) return
  const scrollEl = view.dom.closest('.hypora-editor-scroll')
  if (!(scrollEl instanceof HTMLElement)) return
  let coords: { top: number; bottom: number }
  try {
    coords = view.coordsAtPos(view.state.selection.head)
  } catch {
    return
  }
  if (coords.top === 0 && coords.bottom === 0) return
  const rect = scrollEl.getBoundingClientRect()
  const caretY = (coords.top + coords.bottom) / 2
  const targetY = rect.top + rect.height / 2
  const delta = caretY - targetY
  if (Math.abs(delta) < 1) return
  scrollEl.scrollTop += delta
}

export function createTypewriterPlugin(isEnabled: () => boolean) {
  return $prose(() => {
    let frame: number | null = null
    let frameWindow: Window | null = null
    const cancelFrame = (): void => {
      if (frame !== null && frameWindow !== null) frameWindow.cancelAnimationFrame(frame)
      frame = null
      frameWindow = null
    }
    const schedule = (view: EditorView): void => {
      const win = view.dom.ownerDocument.defaultView
      if (!win) {
        centerCaretInScrollContainer(view)
        return
      }
      if (frame !== null) return
      frameWindow = win
      frame = win.requestAnimationFrame(() => {
        frame = null
        frameWindow = null
        if (!view.isDestroyed) centerCaretInScrollContainer(view)
      })
    }
    return new Plugin({
      key: typewriterKey,
      view: () => ({
        update: (editorView, prevState) => {
          if (!isEnabled()) return
          if (
            prevState.selection.eq(editorView.state.selection) &&
            prevState.doc.eq(editorView.state.doc)
          ) {
            return
          }
          schedule(editorView)
        },
        destroy: cancelFrame,
      }),
    })
  })
}
