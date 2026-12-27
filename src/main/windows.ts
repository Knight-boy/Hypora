import { app, BrowserWindow, dialog, ipcMain, screen } from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { IPC } from '../shared/ipc'
import { windowRoleArg } from '../shared/window'
import { getPendingAssetsDir } from './images'
import { hardenWindowNavigation } from './links'
import { syncFullscreenMenuItem } from './menu'
import { cascadeWindowBounds } from './lib/windowPlacement'
import { ensureVaultInitialized } from './vault'
import { initialWindowBounds, trackWindowBounds } from './windowBounds'
import { getWindowContextByWebContents, registerWindowContext } from './windowState'

const INITIAL_FILE_ARG = '--hypora-initial-file='
const PENDING_ASSETS_ARG = '--hypora-pending-assets='
const DEFAULT_WINDOW_WIDTH = 1000
const DEFAULT_WINDOW_HEIGHT = 700

export type CreateWindowOptions = {
  isPrimary?: boolean
  initialFile?: string | null
  initialFolder?: string | null
  cascadeFrom?: BrowserWindow | null
}

type WindowPlacement = { x?: number; y?: number; width: number; height: number }

function secondaryWindowBounds(cascadeFrom: BrowserWindow | null | undefined): WindowPlacement {
  if (cascadeFrom && !cascadeFrom.isDestroyed()) {
    const creator = cascadeFrom.getNormalBounds()
    const workArea = screen.getDisplayMatching(creator).workArea
    return cascadeWindowBounds(creator, workArea)
  }
  const saved = initialWindowBounds()
  if (saved) return { x: saved.x, y: saved.y, width: saved.width, height: saved.height }
  return { width: DEFAULT_WINDOW_WIDTH, height: DEFAULT_WINDOW_HEIGHT }
}

export function createAppWindow(options: CreateWindowOptions = {}): BrowserWindow {
  const isPrimary = options.isPrimary ?? true
  const initialFile = options.initialFile ?? null
  const initialFolder = options.initialFolder ?? null

  const additionalArguments = [`${PENDING_ASSETS_ARG}${encodeURIComponent(getPendingAssetsDir())}`]
  if (initialFile) additionalArguments.push(`${INITIAL_FILE_ARG}${encodeURIComponent(initialFile)}`)
  additionalArguments.push(windowRoleArg(isPrimary ? 'primary' : 'secondary'))

  const primaryBounds = isPrimary ? initialWindowBounds() : null
  const placement: WindowPlacement = isPrimary
    ? primaryBounds
      ? { x: primaryBounds.x, y: primaryBounds.y, width: primaryBounds.width, height: primaryBounds.height }
      : { width: DEFAULT_WINDOW_WIDTH, height: DEFAULT_WINDOW_HEIGHT }
    : secondaryWindowBounds(options.cascadeFrom)

  const iconPath = app.isPackaged
    ? join(process.resourcesPath, 'icon.png')
    : join(__dirname, '../../resources/icon.png')
  const win = new BrowserWindow({
    ...placement,
    title: 'Hypora',
    icon: iconPath,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      additionalArguments,
    },
  })
  if (primaryBounds?.maximized) win.maximize()

  registerWindowContext(win, { isPrimary, initialFolder })
  trackWindowBounds(win, { persist: isPrimary })
  win.on('enter-full-screen', () => syncFullscreenMenuItem(win))
  win.on('leave-full-screen', () => syncFullscreenMenuItem(win))

  win.webContents.on('will-prevent-unload', (event) => {
    const choice = dialog.showMessageBoxSync(win, {
      type: 'question',
      buttons: ['取消', '关闭'],
      defaultId: 0,
      cancelId: 0,
      title: 'Hypora',
      message: '有文档尚未保存，确定要关闭吗？',
      detail: '关闭后未保存的修改将丢失。',
    })
    if (choice === 1) event.preventDefault()
  })

  const rendererUrl =
    process.env['ELECTRON_RENDERER_URL'] ??
    pathToFileURL(join(__dirname, '../renderer/index.html')).href
  hardenWindowNavigation(win, rendererUrl)

  const load = process.env['ELECTRON_RENDERER_URL']
    ? win.loadURL(process.env['ELECTRON_RENDERER_URL'])
    : win.loadFile(join(__dirname, '../renderer/index.html'))
  void load.catch((error) => {
    console.error('[Hypora] 加载界面失败', error)
  })

  return win
}

export function registerNewWindowIpc(): void {
  ipcMain.handle(IPC.newWindow, async (event) => {
    const creatorWindow = BrowserWindow.fromWebContents(event.sender)
    const creator = getWindowContextByWebContents(event.sender)
    if (creator) await ensureVaultInitialized(creator)
    const initialFolder = creator?.folderPath ?? null
    createAppWindow({
      isPrimary: false,
      cascadeFrom: creatorWindow,
      initialFolder: initialFolder !== null && initialFolder.length > 0 ? initialFolder : null,
    })
  })
}
