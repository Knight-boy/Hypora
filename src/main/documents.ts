import { BrowserWindow, ipcMain } from 'electron'
import { IPC } from '../shared/ipc'
import type { LineEnding, ReadDocumentResult, TextEncoding, WriteDocumentResult } from '../shared/ipc'
import { noteDocumentRoot, prepareImagesForDocumentWrite, setActiveDocument } from './images'
import { readDocumentFile, writeDocumentFile } from './lib/documentFile'
import { createDocumentWatchers } from './lib/externalChange'
import { noteOpenedFile } from './vault'

const documentWatchers = createDocumentWatchers((change) => {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.externalChanged, change)
  }
})

interface WriteOptions {
  encoding: TextEncoding
  lineEnding: LineEnding
}

function isWriteOptions(value: unknown): value is WriteOptions {
  if (typeof value !== 'object' || value === null) return false
  const { encoding, lineEnding } = value as Record<string, unknown>
  return (encoding === 'utf8' || encoding === 'utf8-bom') && (lineEnding === 'lf' || lineEnding === 'crlf')
}

export function registerDocumentIpc(): void {
  ipcMain.handle(IPC.readDocument, async (_event, filePath: unknown): Promise<ReadDocumentResult> => {
    if (typeof filePath !== 'string') {
      return { ok: false, code: 'io', message: '无效的文件路径' }
    }
    const result = await readDocumentFile(filePath)
    if (result.ok) {
      // 读取仍设置图片目录，直到渲染进程在标签激活时调用 document:activate（Task 4 移除）。
      noteDocumentRoot(filePath)
      await noteOpenedFile(filePath)
      documentWatchers.arm(filePath, result.content)
    }
    return result
  })

  ipcMain.handle(
    IPC.writeDocument,
    async (_event, filePath: unknown, content: unknown, options: unknown): Promise<WriteDocumentResult> => {
      if (typeof filePath !== 'string' || typeof content !== 'string' || !isWriteOptions(options)) {
        return { ok: false, code: 'io', message: '无效的写入参数' }
      }
      const prepared = await prepareImagesForDocumentWrite(filePath, content)
      if (!prepared.ok) return { ok: false, code: 'io', message: prepared.message }
      const result = await writeDocumentFile(filePath, prepared.content, options)
      if (result.ok) {
        await prepared.commit()
        noteDocumentRoot(filePath)
        documentWatchers.arm(filePath, prepared.content)
      } else {
        await prepared.rollback()
      }
      return result
    },
  )

  ipcMain.handle(IPC.unwatchDocument, async (_event, filePath: unknown): Promise<void> => {
    if (typeof filePath !== 'string' || filePath.length === 0) return
    documentWatchers.unwatch(filePath)
  })

  ipcMain.handle(IPC.activateDocument, async (_event, filePath: unknown): Promise<void> => {
    if (filePath === null) {
      setActiveDocument(null)
      return
    }
    if (typeof filePath === 'string' && filePath.length > 0) setActiveDocument(filePath)
  })
}
