import { app, ipcMain, type WebContents } from 'electron'
import { readFile, readdir, stat, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { IPC, type RecoveryContent, type RecoveryEntry } from '../shared/ipc'
import { writeFileAtomic } from './lib/atomicWrite'
import {
  RECOVERY_UNTITLED_ID,
  isValidRecoveryOwner,
  isRecoveryId,
  metaOfEntry,
  normalizeRecoveryFilePath,
  parseRecoveryIndex,
  parseRecoveryMeta,
  parseRecoveryWritePayload,
  recoveryIdForFile,
  removeRecoveryEntry,
  sameRecoveryMeta,
  shouldOfferRecovery,
  upsertRecoveryEntry,
  type RecoveryMeta,
} from './lib/recoveryStore'
import { getLiveWindowOwnerIds, getWindowContextByWebContents } from './windowState'

export type RecoveryRequester = {
  ownerId: string
  isPrimary: boolean
  liveOwnerIds: ReadonlySet<string>
}

function isVisibleTo(entry: RecoveryEntry, requester: RecoveryRequester): boolean {
  return (
    entry.owner === requester.ownerId ||
    (requester.isPrimary && !requester.liveOwnerIds.has(entry.owner ?? ''))
  )
}

function recoveryDir(): string {
  return join(app.getPath('userData'), 'recovery')
}

function indexPath(): string {
  return join(recoveryDir(), 'index.json')
}

function contentPath(id: string): string {
  return join(recoveryDir(), `${id}.md`)
}

function metaPath(id: string): string {
  return join(recoveryDir(), `${id}.json`)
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

// 内存中的索引：写入时同步更新，避免每次快照都重新读盘。
let cachedIndex: RecoveryEntry[] | null = null

// 返回 null 表示索引文件存在但已损坏；文件缺失时返回空数组。
async function readIndexFile(): Promise<RecoveryEntry[] | null> {
  let raw: string
  try {
    raw = await readFile(indexPath(), 'utf8')
  } catch (error) {
    return (error as NodeJS.ErrnoException | null)?.code === 'ENOENT' ? [] : null
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (typeof parsed !== 'object' || parsed === null || !Array.isArray((parsed as Record<string, unknown>).entries)) {
    return null
  }
  return parseRecoveryIndex(parsed)
}

async function writeIndex(entries: RecoveryEntry[]): Promise<void> {
  await writeFileAtomic(indexPath(), JSON.stringify({ version: 1, entries }, null, 2))
  cachedIndex = entries
}

async function unlinkQuiet(filePath: string): Promise<void> {
  try {
    await unlink(filePath)
  } catch {
    // 文件可能不存在，忽略
  }
}

async function writeMeta(meta: RecoveryMeta): Promise<void> {
  await writeFileAtomic(metaPath(meta.id), JSON.stringify(meta, null, 2))
}

async function scanSidecars(): Promise<Map<string, RecoveryMeta>> {
  const result = new Map<string, RecoveryMeta>()
  let names: string[]
  try {
    names = await readdir(recoveryDir())
  } catch {
    return result
  }
  for (const name of names) {
    if (!name.endsWith('.json') || name === 'index.json') continue
    const id = name.slice(0, -'.json'.length)
    if (!isRecoveryId(id)) continue
    try {
      const meta = parseRecoveryMeta(JSON.parse(await readFile(metaPath(id), 'utf8')) as unknown)
      if (meta !== null && meta.id === id) result.set(id, meta)
    } catch {
      // 损坏的 sidecar 忽略
    }
  }
  return result
}

async function contentMtime(id: string): Promise<number | null> {
  try {
    return (await stat(contentPath(id))).mtimeMs
  } catch {
    return null
  }
}

// 读取索引并自愈：索引损坏时从 sidecar 重建，缺少的条目补入，索引条目缺少 sidecar 时补写。
async function loadIndex(): Promise<RecoveryEntry[]> {
  if (cachedIndex !== null) return cachedIndex
  const fromFile = await readIndexFile()
  const sidecars = await scanSidecars()
  const entries: RecoveryEntry[] = []
  const seen = new Set<string>()
  let changed = fromFile === null
  for (const entry of fromFile ?? []) {
    if (seen.has(entry.id)) {
      changed = true
      continue
    }
    seen.add(entry.id)
    const meta = sidecars.get(entry.id)
    if (meta === undefined) {
      await writeMeta(metaOfEntry(entry)).catch(() => undefined)
    } else if (!sameRecoveryMeta(meta, entry)) {
      // sidecar 在索引之前写入，不一致时它至少和索引一样新；保留它并用内容时间修正 updatedAt。
      const mtime = await contentMtime(entry.id)
      entries.push({ ...meta, updatedAt: Math.max(entry.updatedAt, mtime ?? 0) })
      changed = true
      continue
    }
    entries.push(entry)
  }
  for (const [id, meta] of sidecars) {
    if (seen.has(id)) continue
    const updatedAt = await contentMtime(id)
    if (updatedAt === null) continue
    entries.push({ ...meta, updatedAt })
    changed = true
  }
  if (changed) {
    try {
      await writeIndex(entries)
    } catch (error) {
      console.error('[Hypora] 重建恢复索引失败', error)
    }
  }
  cachedIndex = entries
  return entries
}

async function removeById(id: string, requester?: RecoveryRequester): Promise<void> {
  await enqueue(async () => {
    const entries = await loadIndex()
    if (requester !== undefined) {
      const entry = entries.find((item) => item.id === id)
      if (!entry || !isVisibleTo(entry, requester)) return
    }
    // 先删内容与 sidecar，再更新索引：中途崩溃时残留索引条目会因内容不存在被过滤，不会复活。
    await unlinkQuiet(contentPath(id))
    await unlinkQuiet(metaPath(id))
    await writeIndex(removeRecoveryEntry(entries, id))
  })
}

export function writeRecovery(payload: unknown, owner: string | null = null): Promise<boolean> {
  const parsed = parseRecoveryWritePayload(payload)
  if (parsed === null) return Promise.resolve(false)
  if (owner !== null && !isValidRecoveryOwner(owner)) return Promise.resolve(false)
  const entryOwner = owner === null ? undefined : owner
  const id =
    parsed.kind === 'file'
      ? recoveryIdForFile(parsed.filePath as string, entryOwner)
      : (parsed.untitledId as string)
  return enqueue(async () => {
    try {
      await writeFileAtomic(contentPath(id), parsed.markdown)
      const entry: RecoveryEntry = {
        id,
        kind: parsed.kind,
        filePath: parsed.kind === 'file' ? parsed.filePath : null,
        title: parsed.title,
        encoding: parsed.encoding,
        lineEnding: parsed.lineEnding,
        updatedAt: Date.now(),
        ...(entryOwner === undefined ? {} : { owner: entryOwner }),
      }
      const entries = await loadIndex()
      const previous = entries.find((item) => item.id === id)
      const meta = metaOfEntry(entry)
      // sidecar 只在元数据变化时重写，常规快照仍只有内容与索引两次写入。
      if (previous === undefined || !sameRecoveryMeta(metaOfEntry(previous), meta)) {
        await writeMeta(meta)
      }
      await writeIndex(upsertRecoveryEntry(entries, entry))
      return true
    } catch (error) {
      cachedIndex = null
      console.error('[Hypora] 写入恢复副本失败', error)
      return false
    }
  })
}

type RecoveryDeleteTarget =
  | { kind: 'file'; filePath: string }
  | { kind: 'untitled'; untitledId: string }

function parseDeleteTarget(payload: unknown): RecoveryDeleteTarget | null {
  if (typeof payload !== 'object' || payload === null) return null
  const record = payload as Record<string, unknown>
  if (record.kind === 'file') {
    if (typeof record.filePath === 'string' && record.filePath.length > 0) {
      return { kind: 'file', filePath: record.filePath }
    }
    return null
  }
  if (record.kind === 'untitled') {
    if (
      typeof record.untitledId === 'string' &&
      isRecoveryId(record.untitledId) &&
      RECOVERY_UNTITLED_ID.test(record.untitledId)
    ) {
      return { kind: 'untitled', untitledId: record.untitledId }
    }
  }
  return null
}

export function deleteRecoveryForWindow(payload: unknown, requester: RecoveryRequester): Promise<void> {
  const target = parseDeleteTarget(payload)
  if (target === null) return Promise.resolve()
  return enqueue(async () => {
    const entries = await loadIndex()
    const ids = new Set<string>()
    if (target.kind === 'file') {
      const ownId = recoveryIdForFile(target.filePath, requester.ownerId)
      const normalized = normalizeRecoveryFilePath(target.filePath)
      for (const entry of entries) {
        if (entry.kind !== 'file' || entry.filePath === null) continue
        if (entry.id === ownId && isVisibleTo(entry, requester)) {
          ids.add(entry.id)
          continue
        }
        if (
          requester.isPrimary &&
          !requester.liveOwnerIds.has(entry.owner ?? '') &&
          normalizeRecoveryFilePath(entry.filePath) === normalized
        ) {
          ids.add(entry.id)
        }
      }
    } else {
      const entry = entries.find((item) => item.id === target.untitledId)
      if (entry && isVisibleTo(entry, requester)) ids.add(entry.id)
    }
    if (ids.size === 0) return
    for (const id of ids) {
      await unlinkQuiet(contentPath(id))
      await unlinkQuiet(metaPath(id))
    }
    let next = entries
    for (const id of ids) next = removeRecoveryEntry(next, id)
    await writeIndex(next)
  })
}

export function deleteRecovery(payload: unknown): Promise<void> {
  const target = parseDeleteTarget(payload)
  if (target === null) return Promise.resolve()
  const id = target.kind === 'file' ? recoveryIdForFile(target.filePath) : target.untitledId
  return removeById(id)
}

function listAllRecoveries(requester?: RecoveryRequester): Promise<RecoveryEntry[]> {
  return enqueue(async () => {
    const entries = await loadIndex()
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
        await unlinkQuiet(metaPath(entry.id))
        continue
      }
      // 带 owner 的条目不能按磁盘 mtime 判过期：另一窗口保存同一文件会让磁盘比本窗口快照更新，
      // 但本窗口仍有未保存修改。仅保留旧版无 owner 条目的过期清理，且只清理对请求方可见的条目。
      const visible = requester === undefined || isVisibleTo(entry, requester)
      if (visible && entry.owner === undefined && entry.kind === 'file' && typeof entry.filePath === 'string') {
        let diskMtime: number | null = null
        try {
          diskMtime = (await stat(entry.filePath)).mtimeMs
        } catch {
          diskMtime = null
        }
        if (!shouldOfferRecovery(entry.updatedAt, diskMtime)) {
          changed = true
          await unlinkQuiet(contentPath(entry.id))
          await unlinkQuiet(metaPath(entry.id))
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
    const visibleEntries =
      requester === undefined ? kept : kept.filter((entry) => isVisibleTo(entry, requester))
    return [...visibleEntries].sort((a, b) => b.updatedAt - a.updatedAt)
  })
}

export function listRecoveriesForWindow(requester: RecoveryRequester): Promise<RecoveryEntry[]> {
  return listAllRecoveries(requester)
}

export function listRecoveries(): Promise<RecoveryEntry[]> {
  return listAllRecoveries()
}

function readRecoveryById(id: string, requester?: RecoveryRequester): Promise<RecoveryContent | null> {
  return enqueue(async () => {
    const entries = await loadIndex()
    const entry = entries.find((item) => item.id === id)
    if (!entry || (requester !== undefined && !isVisibleTo(entry, requester))) return null
    try {
      const markdown = await readFile(contentPath(id), 'utf8')
      return { ...entry, markdown }
    } catch {
      return null
    }
  })
}

export function readRecoveryForWindow(id: unknown, requester: RecoveryRequester): Promise<RecoveryContent | null> {
  if (!isRecoveryId(id)) return Promise.resolve(null)
  return readRecoveryById(id, requester)
}

export function readRecovery(id: unknown): Promise<RecoveryContent | null> {
  if (!isRecoveryId(id)) return Promise.resolve(null)
  return readRecoveryById(id)
}

export function discardRecoveryForWindow(id: unknown, requester: RecoveryRequester): Promise<void> {
  if (!isRecoveryId(id)) return Promise.resolve()
  return removeById(id, requester)
}

export function discardRecovery(id: unknown): Promise<void> {
  if (!isRecoveryId(id)) return Promise.resolve()
  return removeById(id)
}

function requesterFromSender(sender: WebContents): RecoveryRequester | null {
  const context = getWindowContextByWebContents(sender)
  if (!context) return null
  return {
    ownerId: context.ownerId,
    isPrimary: context.isPrimary,
    liveOwnerIds: getLiveWindowOwnerIds(),
  }
}

export function registerRecoveryIpc(): void {
  ipcMain.handle(IPC.writeRecovery, async (event, payload: unknown): Promise<boolean> => {
    const context = getWindowContextByWebContents(event.sender)
    if (!context) return false
    return writeRecovery(payload, context.ownerId)
  })
  ipcMain.handle(IPC.deleteRecovery, async (event, payload: unknown): Promise<void> => {
    const requester = requesterFromSender(event.sender)
    if (!requester) return
    await deleteRecoveryForWindow(payload, requester)
  })
  ipcMain.handle(IPC.listRecoveries, async (event): Promise<RecoveryEntry[]> => {
    const requester = requesterFromSender(event.sender)
    if (!requester) return []
    return listRecoveriesForWindow(requester)
  })
  ipcMain.handle(IPC.readRecovery, async (event, id: unknown): Promise<RecoveryContent | null> => {
    const requester = requesterFromSender(event.sender)
    if (!requester) return null
    return readRecoveryForWindow(id, requester)
  })
  ipcMain.handle(IPC.discardRecovery, async (event, id: unknown): Promise<void> => {
    const requester = requesterFromSender(event.sender)
    if (!requester) return
    await discardRecoveryForWindow(id, requester)
  })
}
