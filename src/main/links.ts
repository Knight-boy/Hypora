import { BrowserWindow, ipcMain, shell } from 'electron'
import { IPC } from '../shared/ipc'
import { isAllowedExternalUrl } from '../shared/links'

function isAllowedAppUrl(url: string, allowedUrl: string): boolean {
  try {
    const allowed = new URL(allowedUrl)
    const candidate = new URL(url)
    if (allowed.protocol === 'file:') {
      return candidate.href.split('#')[0] === allowed.href.split('#')[0]
    }
    return candidate.origin === allowed.origin
  } catch {
    return false
  }
}

export function registerLinkIpc(): void {
  ipcMain.handle(IPC.openExternal, async (_event, url: unknown): Promise<boolean> => {
    if (typeof url !== 'string' || !isAllowedExternalUrl(url)) return false
    try {
      await shell.openExternal(url)
      return true
    } catch {
      return false
    }
  })
}

export function hardenWindowNavigation(win: BrowserWindow, allowedUrl: string): void {
  win.webContents.on('will-navigate', (event, url) => {
    if (!isAllowedAppUrl(url, allowedUrl)) event.preventDefault()
  })
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternalUrl(url)) void shell.openExternal(url).catch(() => {})
    return { action: 'deny' }
  })
}
