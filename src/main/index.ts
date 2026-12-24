import { app, BrowserWindow, dialog } from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { registerDialogIpc } from './dialogs'
import { registerDocumentIpc } from './documents'
import { registerExportIpc } from './export'
import { getPendingAssetsDir, registerImageIpc, registerImageScheme } from './images'
import { hardenWindowNavigation, registerLinkIpc } from './links'
import { installMenu } from './menu'
import { registerPlantUmlIpc } from './plantuml'
import { registerRecoveryIpc } from './recovery'
import { flushSettings, registerSettingsIpc } from './settings'
import { registerVaultIpc } from './vault'
import { registerVersionIpc } from './versions'
import { flushPendingBounds, initialWindowBounds, trackWindowBounds } from './windowBounds'

const INITIAL_FILE_ARG = '--hypora-initial-file='
const PENDING_ASSETS_ARG = '--hypora-pending-assets='

registerImageScheme()

function initialFileFromArgv(argv: string[]): string | null {
  const args = argv.slice(process.defaultApp ? 2 : 1)
  return args.find((arg) => arg.length > 0 && !arg.startsWith('-')) ?? null
}

function createWindow(): void {
  const initialFile = initialFileFromArgv(process.argv)
  const additionalArguments = [`${PENDING_ASSETS_ARG}${encodeURIComponent(getPendingAssetsDir())}`]
  if (initialFile) additionalArguments.push(`${INITIAL_FILE_ARG}${encodeURIComponent(initialFile)}`)
  const bounds = initialWindowBounds()
  const mainWindow = new BrowserWindow({
    width: bounds?.width ?? 1000,
    height: bounds?.height ?? 700,
    ...(bounds ? { x: bounds.x, y: bounds.y } : {}),
    title: 'Hypora',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      additionalArguments,
    },
  })
  if (bounds?.maximized) mainWindow.maximize()
  trackWindowBounds(mainWindow)

  mainWindow.webContents.on('will-prevent-unload', (event) => {
    const choice = dialog.showMessageBoxSync(mainWindow, {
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

  installMenu(mainWindow)

  const rendererUrl =
    process.env['ELECTRON_RENDERER_URL'] ??
    pathToFileURL(join(__dirname, '../renderer/index.html')).href
  hardenWindowNavigation(mainWindow, rendererUrl)

  const load = process.env['ELECTRON_RENDERER_URL']
    ? mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
    : mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  void load.catch((error) => {
    console.error('[Hypora] 加载界面失败', error)
  })
}

app.whenReady().then(() => {
  registerDocumentIpc()
  registerDialogIpc()
  registerImageIpc()
  registerSettingsIpc()
  registerVaultIpc()
  registerExportIpc()
  registerRecoveryIpc()
  registerVersionIpc()
  registerPlantUmlIpc()
  registerLinkIpc()
  createWindow()
})

app.on('window-all-closed', () => {
  // 先等窗口位置那次设置更新完成，再冲刷防抖中的设置写入，最后退出。
  void flushPendingBounds()
    .then(() => flushSettings())
    .catch((error: unknown) => console.error('[Hypora] 退出前保存设置失败', error))
    .finally(() => {
      app.quit()
    })
})
