import { app, BrowserWindow } from 'electron'
import { join } from 'node:path'
import { registerDocumentIpc } from './documents'

function createWindow(): void {
  const mainWindow = new BrowserWindow({
    width: 1000,
    height: 700,
    title: 'Hypora',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  // Temporary bridge for Task 4 e2e tests: pass the command-line file path to the
  // renderer via the URL query. Task 5 replaces this with full argv document loading.
  const args = process.argv.slice(process.defaultApp ? 2 : 1)
  const initialFile = args.find((arg) => arg.length > 0 && !arg.startsWith('-')) ?? null

  if (process.env['ELECTRON_RENDERER_URL']) {
    const url = new URL(process.env['ELECTRON_RENDERER_URL'])
    if (initialFile) url.searchParams.set('file', initialFile)
    void mainWindow.loadURL(url.toString())
  } else {
    void mainWindow.loadFile(
      join(__dirname, '../renderer/index.html'),
      initialFile ? { query: { file: initialFile } } : undefined,
    )
  }
}

app.whenReady().then(() => {
  registerDocumentIpc()
  createWindow()
})

app.on('window-all-closed', () => {
  app.quit()
})
