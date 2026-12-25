import { randomUUID } from 'node:crypto'
import type { BrowserWindow, WebContents } from 'electron'

export type WindowContext = {
  id: number
  window: BrowserWindow
  isPrimary: boolean
  ownerId: string
  folderPath: string | null
  activeDocumentPath: string | null
}

const contexts = new Map<number, WindowContext>()
const disposers = new Map<number, Array<() => void>>()

export function registerWindowContext(
  win: BrowserWindow,
  options: { isPrimary: boolean; initialFolder: string | null },
): WindowContext {
  const id = win.webContents.id
  const context: WindowContext = {
    id,
    window: win,
    isPrimary: options.isPrimary,
    ownerId: randomUUID(),
    folderPath: options.initialFolder,
    activeDocumentPath: null,
  }
  contexts.set(id, context)
  win.on('closed', () => {
    if (contexts.get(id) === context) contexts.delete(id)
    const pending = disposers.get(id) ?? []
    disposers.delete(id)
    for (const dispose of pending) {
      try {
        dispose()
      } catch (error) {
        console.error('[Hypora] 窗口清理失败', error)
      }
    }
  })
  return context
}

export function getWindowContextByWebContents(sender: WebContents): WindowContext | null {
  return contexts.get(sender.id) ?? null
}

export function getWindowContextByWindow(win: BrowserWindow): WindowContext | null {
  return contexts.get(win.webContents.id) ?? null
}

export function getPrimaryWindowContext(): WindowContext | null {
  for (const context of contexts.values()) {
    if (context.isPrimary) return context
  }
  return null
}

export function getWindowContexts(): WindowContext[] {
  return [...contexts.values()]
}

export function getLiveWindowOwnerIds(): ReadonlySet<string> {
  return new Set([...contexts.values()].map((context) => context.ownerId))
}

export function onWindowContextDispose(context: WindowContext, dispose: () => void): void {
  if (contexts.get(context.id) !== context) {
    dispose()
    return
  }
  const list = disposers.get(context.id)
  if (list) list.push(dispose)
  else disposers.set(context.id, [dispose])
}
