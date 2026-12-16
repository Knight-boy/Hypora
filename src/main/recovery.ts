import { app, ipcMain } from 'electron'
import { mkdir, readFile, stat, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { IPC, type RecoveryContent, type RecoveryEntry } from '../shared/ipc'
import {
  RECOVERY_UNTITLED_ID,
  isRecoveryId,
  parseRecoveryIndex,
  parseRecoveryWritePayload,
  recoveryIdForFile,
  removeRecoveryEntry,
  shouldOfferRecovery,
  upsertRecoveryEntry,
} from './lib/recoveryStore'

function recoveryDir(): string {
  return join(app.getPath('userData'), 'recovery')
}

function indexPath(): string {
  return join(recoveryDir(), 'index.json')
}

function contentPath(id: string): string {
  return join(recoveryDir(), `${id}.md`)
}

let queue: Promise<void> = Promise.resolve()

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task)
  queue = run.then(
    () => undefined,
    () => undefined,
  )
  return run
}

async function readIndex(): Promise<RecoveryEntry[]> {
  try {
    const raw = await readFile(indexPath(), 'utf8')
    return parseRecoveryIndex(JSON.parse(raw) as unknown)
  } catch {
    return []
  }
}

async function writeIndex(entries: RecoveryEntry[]): Promise<void> {
  await mkdir(recoveryDir(), { recursive: true })
  await writeFile(indexPath(), JSON.stringify({ version: 1, entries }, null, 2), 'utf8')
}

async function unlinkContent(id: string): Promise<void> {
  try {
    await unlink(contentPath(id))
  } catch {
    // 文件可能不存在，忽略
  }
}

async function removeById(id: string): Promise<void> {
  await enqueue(async () => {
    const entries = await readIndex()
    await writeIndex(removeRecoveryEntry(entries, id))
    await unlinkContent(id)
  })
}

export function writeRecovery(payload: unknown): Promise<boolean> {
  const parsed = parseRecoveryWritePayload(payload)
  if (parsed === null) return Promise.resolve(false)
  const id = parsed.kind === 'file' ? recoveryIdForFile(parsed.filePath as string) : (parsed.untitledId as string)
  return enqueue(async () => {
    try {
      await mkdir(recoveryDir(), { recursive: true })
      await writeFile(contentPath(id), parsed.markdown, 'utf8')
      const entry: RecoveryEntry = {
        id,
        kind: parsed.kind,
        filePath: parsed.kind === 'file' ? parsed.filePath : null,
        title: parsed.title,
        encoding: parsed.encoding,
        lineEnding: parsed.lineEnding,
        updatedAt: Date.now(),
      }
      const entries = upsertRecoveryEntry(await readIndex(), entry)
      await writeIndex(entries)
      return true
    } catch (error) {
      console.error('[Hypora] 写入恢复副本失败', error)
      return false
    }
  })
}

export function deleteRecovery(payload: unknown): Promise<void> {
  if (typeof payload !== 'object' || payload === null) return Promise.resolve()
  const record = payload as Record<string, unknown>
  let id: string | null = null
  if (record.kind === 'file') {
    if (typeof record.filePath === 'string' && record.filePath.length > 0) {
      id = recoveryIdForFile(record.filePath)
    }
  } else if (record.kind === 'untitled') {
    if (typeof record.untitledId === 'string' && isRecoveryId(record.untitledId) && RECOVERY_UNTITLED_ID.test(record.untitledId)) {
      id = record.untitledId
    }
  }
  if (id === null) return Promise.resolve()
  return removeById(id)
}

export function listRecoveries(): Promise<RecoveryEntry[]> {
  return enqueue(async () => {
    const entries = await readIndex()
    const kept: RecoveryEntry[] = []
    let changed = false
    for (const entry of entries) {
      let contentExists = true
      try {
        await stat(contentPath(entry.id))
      } catch {
        contentExists = false
      }
      if (!contentExists) {
        changed = true
        continue
      }
      if (entry.kind === 'file' && typeof entry.filePath === 'string') {
        let diskMtime: number | null = null
        try {
          diskMtime = (await stat(entry.filePath)).mtimeMs
        } catch {
          diskMtime = null
        }
        if (!shouldOfferRecovery(entry.updatedAt, diskMtime)) {
          changed = true
          await unlinkContent(entry.id)
          continue
        }
      }
      kept.push(entry)
    }
    if (changed) {
      try {
        await writeIndex(kept)
      } catch (error) {
        console.error('[Hypora] 清理恢复副本索引失败', error)
      }
    }
    return [...kept].sort((a, b) => b.updatedAt - a.updatedAt)
  })
}

export function readRecovery(id: unknown): Promise<RecoveryContent | null> {
  if (!isRecoveryId(id)) return Promise.resolve(null)
  return enqueue(async () => {
    const entries = await readIndex()
    const entry = entries.find((item) => item.id === id)
    if (!entry) return null
    try {
      const markdown = await readFile(contentPath(id), 'utf8')
      return { ...entry, markdown }
    } catch {
      return null
    }
  })
}

export function discardRecovery(id: unknown): Promise<void> {
  if (!isRecoveryId(id)) return Promise.resolve()
  return removeById(id)
}

export function registerRecoveryIpc(): void {
  ipcMain.handle(IPC.writeRecovery, async (_event, payload: unknown): Promise<boolean> => writeRecovery(payload))
  ipcMain.handle(IPC.deleteRecovery, async (_event, payload: unknown): Promise<void> => {
    await deleteRecovery(payload)
  })
  ipcMain.handle(IPC.listRecoveries, async (): Promise<RecoveryEntry[]> => listRecoveries())
  ipcMain.handle(IPC.readRecovery, async (_event, id: unknown): Promise<RecoveryContent | null> => readRecovery(id))
  ipcMain.handle(IPC.discardRecovery, async (_event, id: unknown): Promise<void> => {
    await discardRecovery(id)
  })
}
