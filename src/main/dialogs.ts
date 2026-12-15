import { dialog, ipcMain } from 'electron'
import { IPC } from '../shared/ipc'
import type { PickDocumentResult, PickSavePathResult } from '../shared/ipc'
import { saveDialogOptions } from './lib/dialogs'

export function registerDialogIpc(): void {
  ipcMain.handle(IPC.pickDocument, async (): Promise<PickDocumentResult> => {
    const result = await dialog.showOpenDialog({
      title: '打开文件',
      properties: ['openFile'],
      filters: [{ name: 'Markdown', extensions: ['md'] }],
    })
    const filePath = result.filePaths[0]
    if (result.canceled || !filePath) return { canceled: true }
    return { canceled: false, filePath }
  })

  ipcMain.handle(
    IPC.pickSavePath,
    async (_event, defaultName: unknown, directory: unknown): Promise<PickSavePathResult> => {
      const name = typeof defaultName === 'string' && defaultName.length > 0 ? defaultName : '未命名'
      const dir = typeof directory === 'string' && directory.length > 0 ? directory : undefined
      const result = await dialog.showSaveDialog(saveDialogOptions(name, dir))
      if (result.canceled || !result.filePath) return { canceled: true }
      return { canceled: false, filePath: result.filePath }
    },
  )
}
