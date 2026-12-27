import { BrowserWindow, dialog, ipcMain } from 'electron'
import type { OpenDialogOptions, WebContents } from 'electron'
import { IPC } from '../shared/ipc'
import type { PickDocumentResult, PickImagesResult, PickSavePathResult } from '../shared/ipc'
import { imageOpenDialogOptions, saveDialogOptions } from './lib/dialogs'

function dialogParent(sender: WebContents): BrowserWindow | undefined {
  return BrowserWindow.getFocusedWindow() ?? BrowserWindow.fromWebContents(sender) ?? BrowserWindow.getAllWindows()[0]
}

export function registerDialogIpc(): void {
  ipcMain.handle(IPC.pickDocument, async (event): Promise<PickDocumentResult> => {
    const parent = dialogParent(event.sender)
    const options: OpenDialogOptions = {
      title: '打开文件',
      properties: ['openFile'],
      filters: [{ name: 'Markdown', extensions: ['md'] }],
    }
    const result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options)
    const filePath = result.filePaths[0]
    if (result.canceled || !filePath) return { canceled: true }
    return { canceled: false, filePath }
  })

  ipcMain.handle(IPC.pickImages, async (event): Promise<PickImagesResult> => {
    const parent = dialogParent(event.sender)
    const options = imageOpenDialogOptions()
    const result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options)
    if (result.canceled || result.filePaths.length === 0) return { canceled: true }
    return { canceled: false, filePaths: [...result.filePaths] }
  })

  ipcMain.handle(
    IPC.pickSavePath,
    async (event, defaultName: unknown, directory: unknown): Promise<PickSavePathResult> => {
      const name = typeof defaultName === 'string' && defaultName.length > 0 ? defaultName : '未命名'
      const dir = typeof directory === 'string' && directory.length > 0 ? directory : undefined
      const parent = dialogParent(event.sender)
      const options = saveDialogOptions(name, dir)
      const result = parent ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options)
      if (result.canceled || !result.filePath) return { canceled: true }
      return { canceled: false, filePath: result.filePath }
    },
  )
}
