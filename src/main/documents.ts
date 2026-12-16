import { ipcMain } from 'electron'
import { IPC } from '../shared/ipc'
import type { LineEnding, ReadDocumentResult, TextEncoding, WriteDocumentResult } from '../shared/ipc'
import { readDocumentFile, writeDocumentFile } from './lib/documentFile'
import { noteOpenedFile } from './vault'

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
    if (result.ok) await noteOpenedFile(filePath)
    return result
  })

  ipcMain.handle(
    IPC.writeDocument,
    async (_event, filePath: unknown, content: unknown, options: unknown): Promise<WriteDocumentResult> => {
      if (typeof filePath !== 'string' || typeof content !== 'string' || !isWriteOptions(options)) {
        return { ok: false, code: 'io', message: '无效的写入参数' }
      }
      return writeDocumentFile(filePath, content, options)
    },
  )
}
