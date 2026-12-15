import { app, BrowserWindow } from 'electron'
import { join } from 'node:path'
import { registerDialogIpc } from './dialogs'
import { registerDocumentIpc } from './documents'
import { installMenu } from './menu'
import { registerSettingsIpc } from './settings'

const INITIAL_FILE_ARG = '--hypora-initial-file='

function initialFileFromArgv(argv: string[]): string | null {
  const args = argv.slice(process.defaultApp ? 2 : 1)
  return args.find((arg) => arg.length > 0 && !arg.startsWith('-')) ?? null
}

function createWindow(): void {
  const initialFile = initialFileFromArgv(process.argv)
  const mainWindow = new BrowserWindow({
    width: 1000,
    height: 700,
    title: 'Hypora',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      additionalArguments: initialFile ? [`${INITIAL_FILE_ARG}${encodeURIComponent(initialFile)}`] : [],
    },
  })

  installMenu(mainWindow)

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
  registerSettingsIpc()
  createWindow()
})

app.on('before-quit', () => {
  // app.quit()（系统关机、程序主动退出）不再逐个等待渲染进程的 beforeunload 确认，
  // 避免关闭流程被阻塞；用户关闭窗口仍会经过 beforeunload 的未保存确认。
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.destroy()
  }
})

app.on('window-all-closed', () => {
  app.quit()
})
