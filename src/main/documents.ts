import { BrowserWindow, ipcMain, shell } from 'electron'
import { access } from 'node:fs/promises'
import { isAbsolute, resolve } from 'node:path'
import { IPC } from '../shared/ipc'
import type {
  LineEnding,
  ReadDocumentResult,
  RevealResult,
  TextEncoding,
  WriteDocumentResult,
} from '../shared/ipc'
import { prepareImagesForDocumentWrite, noteDocumentRoot, setActiveDocument } from './images'
import { readDocumentFile, writeDocumentFile } from './lib/documentFile'
import { createDocumentWatchers } from './lib/externalChange'
import { noteOpenedFile } from './vault'
import { backupVersion } from './versions'
import { getWindowContextByWebContents } from './windowState'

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
      // 后台读取不改变图片保存目录或“上次打开的文档”，由渲染进程在标签激活时通过 document:activate 设置。
      documentWatchers.arm(filePath, result.content)
    }
    return result
  })

  ipcMain.handle(
    IPC.writeDocument,
    async (
      _event,
      filePath: unknown,
      content: unknown,
      options: unknown,
      expectedContent: unknown,
    ): Promise<WriteDocumentResult> => {
      if (
        typeof filePath !== 'string' ||
        typeof content !== 'string' ||
        !isWriteOptions(options) ||
        (expectedContent !== undefined && expectedContent !== null && typeof expectedContent !== 'string')
      ) {
        return { ok: false, code: 'io', message: '无效的写入参数' }
      }
      const prepared = await prepareImagesForDocumentWrite(filePath, content)
      if (!prepared.ok) return { ok: false, code: 'io', message: prepared.message }
      const result = await writeDocumentFile(
        filePath,
        prepared.content,
        options,
        typeof expectedContent === 'string' ? expectedContent : undefined,
        (previous) => backupVersion(filePath, previous),
      )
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

  ipcMain.handle(IPC.activateDocument, async (event, filePath: unknown): Promise<void> => {
    if (filePath === null) {
      setActiveDocument(null)
      return
    }
    if (typeof filePath === 'string' && filePath.length > 0) {
      setActiveDocument(filePath)
      // 以当前激活的标签为准记录该窗口文件夹上次打开的文档（包括会话恢复和切换标签）。
      await noteOpenedFile(filePath, getWindowContextByWebContents(event.sender))
    }
  })

  ipcMain.handle(IPC.revealDocument, async (_event, filePath: unknown): Promise<RevealResult> => {
    if (typeof filePath !== 'string' || filePath.length === 0 || !isAbsolute(filePath)) {
      return { ok: false, message: '无效的文件路径' }
    }
    const resolved = resolve(filePath)
    try {
      await access(resolved)
    } catch {
      return { ok: false, message: '文件不存在' }
    }
    shell.showItemInFolder(resolved)
    return { ok: true }
  })
}
