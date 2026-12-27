import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { IpcRendererEvent } from 'electron'
import type { DocxModel } from '../shared/docx'
import { IPC } from '../shared/ipc'
import type { Settings } from '../shared/settings'
import { parseWindowRole } from '../shared/window'
import type {
  ExportFormat,
  ExportResult,
  ExternalChange,
  ImageSaveResult,
  LineEnding,
  MenuAction,
  PickDocumentResult,
  PickFolderResult,
  PickImagesResult,
  PickSavePathResult,
  PlantUmlRenderResult,
  PrintResult,
  ReadDocumentResult,
  RecoveryContent,
  RecoveryDeletePayload,
  RecoveryEntry,
  RecoveryWritePayload,
  RevealResult,
  TextEncoding,
  VaultListing,
  VaultMutationResult,
  VaultSearchResult,
  VersionListResult,
  VersionReadResult,
  VersionRevealResult,
  WriteDocumentResult,
} from '../shared/ipc'

const INITIAL_FILE_ARG = '--hypora-initial-file='
const PENDING_ASSETS_ARG = '--hypora-pending-assets='

function readInitialFile(): string | null {
  const arg = process.argv.find((value) => value.startsWith(INITIAL_FILE_ARG))
  if (!arg) return null
  try {
    return decodeURIComponent(arg.slice(INITIAL_FILE_ARG.length))
  } catch {
    return null
  }
}

function readPendingAssetsDir(): string | null {
  const arg = process.argv.find((value) => value.startsWith(PENDING_ASSETS_ARG))
  if (!arg) return null
  try {
    return decodeURIComponent(arg.slice(PENDING_ASSETS_ARG.length))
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
  repeat: boolean
  isComposing: boolean
  keyCode: number
  preventDefault(): void
  stopPropagation(): void
}

interface PreloadWindow {
  addEventListener(type: 'keydown', listener: (event: PreloadKeyboardEvent) => void, capture: boolean): void
}

function menuActionForKey(event: PreloadKeyboardEvent): MenuAction | null {
  if (!event.ctrlKey || event.altKey || event.metaKey) return null
  const key = event.key.toLowerCase()
  if (event.shiftKey) {
    if (key === 'n') return 'newWindow'
    if (key === 'o') return 'openFolder'
    if (key === 'l') return 'toggleSidebar'
    if (key === 'tab') return 'prevTab'
    if (key === 'f') return 'searchVault'
    if (key === 'p') return 'printDocument'
    if (key === 'x') return 'formatStrikethrough'
    if (key === 'h') return 'formatHighlight'
    if (key === 's') return 'saveAs'
    return null
  }
  if (key === 'n') return 'new'
  if (key === 'o') return 'open'
  if (key === 's') return 'save'
  if (key === 'w') return 'closeTab'
  if (key === 'f') return 'find'
  if (key === 'h') return 'replace'
  if (key === 'p') return 'quickOpen'
  if (key === 'tab') return 'nextTab'
  if (key === '/') return 'toggleSourceMode'
  if (key === ',') return 'preferences'
  if (key === 'b') return 'formatBold'
  if (key === 'i') return 'formatItalic'
  if (key === 'e') return 'formatInlineCode'
  if (key === 'k') return 'formatLink'
  return null
}

// 菜单动作可能在页面脚本订阅之前到达（菜单加速器或启动阶段的按键），先排队等订阅后补发。
let menuCallback: ((action: MenuAction) => void) | null = null
const pendingMenuActions: MenuAction[] = []

type MenuActionSource = 'menu' | 'key'
let lastDispatched: { action: MenuAction; source: MenuActionSource; at: number } | null = null

function dispatchMenuAction(action: MenuAction, source: MenuActionSource): void {
  // 同一次按键可能同时触发原生菜单加速器（IPC）和键盘监听；只跨来源去重，连续按键不受影响。
  const now = Date.now()
  if (
    lastDispatched !== null &&
    lastDispatched.action === action &&
    lastDispatched.source !== source &&
    now - lastDispatched.at < 100
  ) {
    return
  }
  lastDispatched = { action, source, at: now }
  if (menuCallback !== null) menuCallback(action)
  else pendingMenuActions.push(action)
}

ipcRenderer.on(IPC.menu, (_event, action: MenuAction) => {
  dispatchMenuAction(action, 'menu')
})

// 快捷键在预加载阶段就监听，避免页面尚未挂载时按下的 Ctrl+N / Ctrl+O / Ctrl+S 丢失。
const preloadWindow = globalThis as unknown as PreloadWindow
preloadWindow.addEventListener(
  'keydown',
  (event) => {
    // 输入法组词期间不处理快捷键，避免组合输入被切标签/关闭标签打断。
    if (event.repeat || event.isComposing || event.keyCode === 229) return
    const action = menuActionForKey(event)
    if (action === null) return
    event.preventDefault()
    // 阻止编辑器内置的同名快捷键再次切换（原生菜单加速器与键盘监听只会触发一次）。
    event.stopPropagation()
    dispatchMenuAction(action, 'key')
  },
  true,
)

contextBridge.exposeInMainWorld('hypora', {
  initialFile: readInitialFile(),
  pendingAssetsDir: readPendingAssetsDir(),
  isPrimaryWindow: parseWindowRole(process.argv) === 'primary',
  newWindow: (): Promise<void> => ipcRenderer.invoke(IPC.newWindow),
  getAppVersion: (): Promise<string> => ipcRenderer.invoke(IPC.getAppVersion),
  readDocument: (filePath: string): Promise<ReadDocumentResult> =>
    ipcRenderer.invoke(IPC.readDocument, filePath),
  writeDocument: (
    filePath: string,
    content: string,
    options: { encoding: TextEncoding; lineEnding: LineEnding },
    expectedContent?: string | null,
  ): Promise<WriteDocumentResult> =>
    ipcRenderer.invoke(IPC.writeDocument, filePath, content, options, expectedContent),
  clearCurrentDocument: (): Promise<void> => ipcRenderer.invoke(IPC.clearCurrentDocument),
  unwatchDocument: (filePath: string): Promise<void> => ipcRenderer.invoke(IPC.unwatchDocument, filePath),
  activateDocument: (filePath: string | null): Promise<void> =>
    ipcRenderer.invoke(IPC.activateDocument, filePath),
  revealDocument: (filePath: string): Promise<RevealResult> =>
    ipcRenderer.invoke(IPC.revealDocument, filePath),
  openExternal: (url: string): Promise<boolean> => ipcRenderer.invoke(IPC.openExternal, url),
  saveImage: (data: ArrayBuffer, extension: string): Promise<ImageSaveResult> =>
    ipcRenderer.invoke(IPC.saveImage, { data, extension }),
  importImage: (filePath: string): Promise<ImageSaveResult> => ipcRenderer.invoke(IPC.importImage, { filePath }),
  getPathForFile: (file: File): string => webUtils.getPathForFile(file),
  pickDocument: (): Promise<PickDocumentResult> => ipcRenderer.invoke(IPC.pickDocument),
  pickImages: (): Promise<PickImagesResult> => ipcRenderer.invoke(IPC.pickImages),
  pickSavePath: (defaultName: string, directory?: string): Promise<PickSavePathResult> =>
    ipcRenderer.invoke(IPC.pickSavePath, defaultName, directory),
  pickFolder: (): Promise<PickFolderResult> => ipcRenderer.invoke(IPC.pickFolder),
  listVault: (): Promise<VaultListing | null> => ipcRenderer.invoke(IPC.listVault),
  searchVault: (query: string): Promise<VaultSearchResult> => ipcRenderer.invoke(IPC.searchVault, query),
  createVaultNote: (dirPath: string, name: string): Promise<VaultMutationResult> =>
    ipcRenderer.invoke(IPC.createVaultNote, dirPath, name),
  renameVaultEntry: (entryPath: string, newName: string): Promise<VaultMutationResult> =>
    ipcRenderer.invoke(IPC.renameVaultEntry, entryPath, newName),
  deleteVaultEntry: (entryPath: string): Promise<VaultMutationResult> =>
    ipcRenderer.invoke(IPC.deleteVaultEntry, entryPath),
  moveVaultEntry: (entryPath: string, targetDir: string): Promise<VaultMutationResult> =>
    ipcRenderer.invoke(IPC.moveVaultEntry, entryPath, targetDir),
  onVaultChanged: (callback: (folderPath: string) => void): (() => void) => {
    const listener = (_event: IpcRendererEvent, folderPath: string): void => callback(folderPath)
    ipcRenderer.on(IPC.vaultChanged, listener)
    return () => {
      ipcRenderer.removeListener(IPC.vaultChanged, listener)
    }
  },
  onExternalChanged: (callback: (change: ExternalChange) => void): (() => void) => {
    const listener = (_event: IpcRendererEvent, change: ExternalChange): void => callback(change)
    ipcRenderer.on(IPC.externalChanged, listener)
    return () => {
      ipcRenderer.removeListener(IPC.externalChanged, listener)
    }
  },
  onMenu: (callback: (action: MenuAction) => void): (() => void) => {
    menuCallback = callback
    const queued = pendingMenuActions.splice(0, pendingMenuActions.length)
    for (const action of queued) callback(action)
    return () => {
      if (menuCallback === callback) menuCallback = null
    }
  },
  onOpenRecent: (callback: (filePath: string) => void): (() => void) => {
    const listener = (_event: IpcRendererEvent, filePath: string): void => callback(filePath)
    ipcRenderer.on(IPC.openRecent, listener)
    return () => {
      ipcRenderer.removeListener(IPC.openRecent, listener)
    }
  },
  getSettings: (): Promise<Settings> => ipcRenderer.invoke(IPC.getSettings),
  updateSettings: (patch: Partial<Settings>): Promise<Settings> =>
    ipcRenderer.invoke(IPC.updateSettings, patch),
  onSettingsChanged: (callback: (settings: Settings) => void): (() => void) => {
    const listener = (_event: IpcRendererEvent, settings: Settings): void => callback(settings)
    ipcRenderer.on(IPC.settingsChanged, listener)
    return () => {
      ipcRenderer.removeListener(IPC.settingsChanged, listener)
    }
  },
  exportDocument: (
    format: ExportFormat,
    html: string,
    defaultName: string,
    directory?: string,
  ): Promise<ExportResult> =>
    ipcRenderer.invoke(IPC.exportDocument, { format, html, defaultName, directory }),
  exportDocx: (
    model: DocxModel,
    defaultName: string,
    directory?: string,
  ): Promise<ExportResult> => ipcRenderer.invoke(IPC.exportDocx, { model, defaultName, directory }),
  printDocument: (html: string): Promise<PrintResult> => ipcRenderer.invoke(IPC.printDocument, html),
  renderPlantUml: (source: string): Promise<PlantUmlRenderResult> =>
    ipcRenderer.invoke(IPC.renderPlantUml, source),
  writeRecovery: (payload: RecoveryWritePayload): Promise<boolean> =>
    ipcRenderer.invoke(IPC.writeRecovery, payload),
  deleteRecovery: (payload: RecoveryDeletePayload): Promise<void> =>
    ipcRenderer.invoke(IPC.deleteRecovery, payload),
  listRecoveries: (): Promise<RecoveryEntry[]> => ipcRenderer.invoke(IPC.listRecoveries),
  readRecovery: (id: string): Promise<RecoveryContent | null> => ipcRenderer.invoke(IPC.readRecovery, id),
  discardRecovery: (id: string): Promise<void> => ipcRenderer.invoke(IPC.discardRecovery, id),
  listVersions: (filePath: string): Promise<VersionListResult> => ipcRenderer.invoke(IPC.listVersions, filePath),
  readVersion: (filePath: string, id: string): Promise<VersionReadResult> =>
    ipcRenderer.invoke(IPC.readVersion, filePath, id),
  revealVersion: (filePath: string, id: string): Promise<VersionRevealResult> =>
    ipcRenderer.invoke(IPC.revealVersion, filePath, id),
})
