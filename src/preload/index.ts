import { contextBridge, ipcRenderer } from 'electron'
import { IPC } from '../shared/ipc'
import type {
  LineEnding,
  MenuAction,
  PickDocumentResult,
  PickSavePathResult,
  ReadDocumentResult,
  TextEncoding,
  WriteDocumentResult,
} from '../shared/ipc'

const INITIAL_FILE_ARG = '--hypora-initial-file='

function readInitialFile(): string | null {
  const arg = process.argv.find((value) => value.startsWith(INITIAL_FILE_ARG))
  if (!arg) return null
  try {
    return decodeURIComponent(arg.slice(INITIAL_FILE_ARG.length))
  } catch {
    return null
  }
}

interface PreloadKeyboardEvent {
  key: string
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
  metaKey: boolean
  preventDefault(): void
}

interface PreloadWindow {
  addEventListener(type: 'keydown', listener: (event: PreloadKeyboardEvent) => void, capture: boolean): void
}

function menuActionForKey(event: PreloadKeyboardEvent): MenuAction | null {
  if (!event.ctrlKey || event.altKey || event.shiftKey || event.metaKey) return null
  const key = event.key.toLowerCase()
  if (key === 'n') return 'new'
  if (key === 'o') return 'open'
  if (key === 's') return 'save'
  return null
}

// 菜单动作可能在页面脚本订阅之前到达（菜单加速器或启动阶段的按键），先排队等订阅后补发。
let menuCallback: ((action: MenuAction) => void) | null = null
const pendingMenuActions: MenuAction[] = []

function dispatchMenuAction(action: MenuAction): void {
  if (menuCallback !== null) menuCallback(action)
  else pendingMenuActions.push(action)
}

ipcRenderer.on(IPC.menu, (_event, action: MenuAction) => {
  dispatchMenuAction(action)
})

// 快捷键在预加载阶段就监听，避免页面尚未挂载时按下的 Ctrl+N / Ctrl+O / Ctrl+S 丢失。
const preloadWindow = globalThis as unknown as PreloadWindow
preloadWindow.addEventListener(
  'keydown',
  (event) => {
    const action = menuActionForKey(event)
    if (action === null) return
    event.preventDefault()
    dispatchMenuAction(action)
  },
  true,
)

contextBridge.exposeInMainWorld('hypora', {
  initialFile: readInitialFile(),
  readDocument: (filePath: string): Promise<ReadDocumentResult> =>
    ipcRenderer.invoke(IPC.readDocument, filePath),
  writeDocument: (
    filePath: string,
    content: string,
    options: { encoding: TextEncoding; lineEnding: LineEnding },
  ): Promise<WriteDocumentResult> => ipcRenderer.invoke(IPC.writeDocument, filePath, content, options),
  pickDocument: (): Promise<PickDocumentResult> => ipcRenderer.invoke(IPC.pickDocument),
  pickSavePath: (defaultName: string, directory?: string): Promise<PickSavePathResult> =>
    ipcRenderer.invoke(IPC.pickSavePath, defaultName, directory),
  onMenu: (callback: (action: MenuAction) => void): (() => void) => {
    menuCallback = callback
    const queued = pendingMenuActions.splice(0, pendingMenuActions.length)
    for (const action of queued) callback(action)
    return () => {
      if (menuCallback === callback) menuCallback = null
    }
  },
})
