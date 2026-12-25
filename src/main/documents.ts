import { ipcMain, shell } from 'electron'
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
import { noteDocumentRoot, prepareImagesForDocumentWrite, setActiveDocument } from './images'
import { readDocumentFile, writeDocumentFile } from './lib/documentFile'
import { createDocumentWatchers, type DocumentWatchers } from './lib/externalChange'
import { noteOpenedFile } from './vault'
import { backupVersion } from './versions'
import { getWindowContextByWebContents, onWindowContextDispose, type WindowContext } from './windowState'

type WindowDocumentState = {
  context: WindowContext
  watchers: DocumentWatchers
  disposed: boolean
}

const documentStates = new Map<number, WindowDocumentState>()

function disposeDocumentState(state: WindowDocumentState): void {
  if (state.disposed) return
  state.disposed = true
  state.watchers.dispose()
  if (documentStates.get(state.context.id) === state) documentStates.delete(state.context.id)
}

function documentStateFor(context: WindowContext): WindowDocumentState | null {
  const existing = documentStates.get(context.id)
  if (existing !== undefined) {
    if (existing.context === context && !existing.disposed) return existing
    disposeDocumentState(existing)
  }
  let state: WindowDocumentState | null = null
  const watchers = createDocumentWatchers((change) => {
    if (state === null || state.disposed || context.window.isDestroyed()) return
    context.window.webContents.send(IPC.externalChanged, change)
  })
  state = { context, watchers, disposed: false }
  const created = state
  documentStates.set(context.id, created)
  onWindowContextDispose(context, () => {
    disposeDocumentState(created)
  })
  return created.disposed ? null : created
}

function existingDocumentState(context: WindowContext): WindowDocumentState | null {
  const state = documentStates.get(context.id)
  if (state === undefined || state.context !== context || state.disposed) return null
  return state
}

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
  ipcMain.handle(IPC.readDocument, async (event, filePath: unknown): Promise<ReadDocumentResult> => {
    if (typeof filePath !== 'string') {
      return { ok: false, code: 'io', message: '无效的文件路径' }
    }
    const context = getWindowContextByWebContents(event.sender)
    if (context === null) {
      return { ok: false, code: 'io', message: '窗口不可用' }
    }
    const state = documentStateFor(context)
    if (state === null) {
      return { ok: false, code: 'io', message: '窗口不可用' }
    }
    const result = await readDocumentFile(filePath)
    if (result.ok) {
      // 后台读取不改变图片保存目录或“上次打开的文档”，由渲染进程在标签激活时通过 document:activate 设置。
      if (!state.disposed) state.watchers.arm(filePath, result.content)
    }
    return result
  })

  ipcMain.handle(
    IPC.writeDocument,
    async (
      event,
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
      const context = getWindowContextByWebContents(event.sender)
      if (context === null) {
        return { ok: false, code: 'io', message: '窗口不可用' }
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
        noteDocumentRoot(context, filePath)
        const state = documentStateFor(context)
        if (state !== null) state.watchers.arm(filePath, prepared.content)
      } else {
        await prepared.rollback()
      }
      return result
    },
  )

  ipcMain.handle(IPC.unwatchDocument, async (event, filePath: unknown): Promise<void> => {
    if (typeof filePath !== 'string' || filePath.length === 0) return
    const context = getWindowContextByWebContents(event.sender)
    if (context === null) return
    const state = existingDocumentState(context)
    if (state !== null) state.watchers.unwatch(filePath)
  })

  ipcMain.handle(IPC.activateDocument, async (event, filePath: unknown): Promise<void> => {
    const context = getWindowContextByWebContents(event.sender)
    if (context === null) return
    if (filePath === null) {
      context.activeDocumentPath = null
      setActiveDocument(context, null)
      return
    }
    if (typeof filePath === 'string' && filePath.length > 0) {
      context.activeDocumentPath = filePath
      setActiveDocument(context, filePath)
      // 以当前激活的标签为准记录该窗口文件夹上次打开的文档（包括会话恢复和切换标签）。
      await noteOpenedFile(filePath, context)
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
