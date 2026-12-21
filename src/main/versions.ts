import { app, ipcMain, shell } from 'electron'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, stat, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import {
  IPC,
  type DocumentSnapshot,
  type LineEnding,
  type TextEncoding,
  type VersionEntry,
  type VersionListResult,
  type VersionReadResult,
  type VersionRevealResult,
} from '../shared/ipc'
import { writeFileAtomic } from './lib/atomicWrite'
import { parseVersionTimestamp, selectExpiredVersions, versionDirName, versionMetaName } from './lib/versionStore'

const MAX_VERSIONS_PER_FILE = 20
const VERSION_ID = /^\d{13}-[A-Za-z0-9]+\.md$/

type VersionMeta = { encoding: TextEncoding; lineEnding: LineEnding }

function versionsRoot(): string {
  return join(app.getPath('userData'), 'versions')
}

function versionDir(filePath: string): string {
  return join(versionsRoot(), versionDirName(filePath))
}

async function readVersionMeta(dir: string, id: string): Promise<VersionMeta> {
  const metaName = versionMetaName(id)
  if (metaName === null) return { encoding: 'utf8', lineEnding: 'lf' }
  try {
    const parsed = JSON.parse(await readFile(join(dir, metaName), 'utf8')) as Record<string, unknown>
    return {
      encoding: parsed.encoding === 'utf8-bom' ? 'utf8-bom' : 'utf8',
      lineEnding: parsed.lineEnding === 'crlf' ? 'crlf' : 'lf',
    }
  } catch {
    return { encoding: 'utf8', lineEnding: 'lf' }
  }
}

async function writeMetaIfMissing(dir: string, filePath: string): Promise<void> {
  const metaPath = join(dir, 'meta.json')
  try {
    await stat(metaPath)
    return
  } catch {
    // 不存在时补写
  }
  await writeFileAtomic(metaPath, JSON.stringify({ filePath }, null, 2)).catch(() => undefined)
}

// 覆盖保存前保留旧版本：去重、限 20 份；失败只记录日志，不影响保存。
export async function backupVersion(filePath: string, previous: DocumentSnapshot): Promise<void> {
  const dir = versionDir(filePath)
  await mkdir(dir, { recursive: true })
  await writeMetaIfMissing(dir, filePath)

  const names = await readdir(dir)
  const latest = names
    .filter((name) => parseVersionTimestamp(name) !== null)
    .sort((a, b) => (parseVersionTimestamp(b) ?? 0) - (parseVersionTimestamp(a) ?? 0))[0]
  if (latest !== undefined) {
    try {
      const latestMeta = await readVersionMeta(dir, latest)
      const latestContent = await readFile(join(dir, latest), 'utf8')
      if (
        latestContent === previous.content &&
        latestMeta.encoding === previous.encoding &&
        latestMeta.lineEnding === previous.lineEnding
      ) {
        return
      }
    } catch {
      // 读不到最近一份时继续写入新版本
    }
  }

  const id = `${Date.now()}-${randomUUID().slice(0, 8)}.md`
  await writeFileAtomic(join(dir, id), previous.content)
  const metaName = versionMetaName(id)
  if (metaName !== null) {
    await writeFileAtomic(
      join(dir, metaName),
      JSON.stringify({ encoding: previous.encoding, lineEnding: previous.lineEnding }, null, 2),
    )
  }
  const after = await readdir(dir)
  for (const expired of selectExpiredVersions(after, MAX_VERSIONS_PER_FILE)) {
    await unlink(join(dir, expired)).catch(() => undefined)
    const expiredMeta = versionMetaName(expired)
    if (expiredMeta !== null) await unlink(join(dir, expiredMeta)).catch(() => undefined)
  }
}

export function listVersions(filePath: unknown): Promise<VersionListResult> {
  if (typeof filePath !== 'string' || filePath.length === 0) {
    return Promise.resolve({ ok: false, message: '无效的文件路径' })
  }
  return (async (): Promise<VersionListResult> => {
    const dir = versionDir(filePath)
    let names: string[]
    try {
      names = await readdir(dir)
    } catch {
      return { ok: true, versions: [] }
    }
    const versions: VersionEntry[] = []
    for (const name of names) {
      const savedAt = parseVersionTimestamp(name)
      if (savedAt === null) continue
      try {
        versions.push({ id: name, savedAt, size: (await stat(join(dir, name))).size })
      } catch {
        // 文件可能刚被清理
      }
    }
    versions.sort((a, b) => b.savedAt - a.savedAt)
    return { ok: true, versions }
  })()
}

export function readVersion(filePath: unknown, id: unknown): Promise<VersionReadResult> {
  if (typeof filePath !== 'string' || filePath.length === 0 || typeof id !== 'string' || !VERSION_ID.test(id)) {
    return Promise.resolve({ ok: false, message: '无效的版本' })
  }
  return (async (): Promise<VersionReadResult> => {
    try {
      const dir = versionDir(filePath)
      const content = await readFile(join(dir, id), 'utf8')
      const meta = await readVersionMeta(dir, id)
      return { ok: true, content, savedAt: parseVersionTimestamp(id) ?? 0, ...meta }
    } catch {
      return { ok: false, message: '版本文件不存在' }
    }
  })()
}

export function revealVersion(filePath: unknown, id: unknown): Promise<VersionRevealResult> {
  if (typeof filePath !== 'string' || filePath.length === 0 || typeof id !== 'string' || !VERSION_ID.test(id)) {
    return Promise.resolve({ ok: false, message: '无效的版本' })
  }
  shell.showItemInFolder(join(versionDir(filePath), id))
  return Promise.resolve({ ok: true })
}

export function registerVersionIpc(): void {
  ipcMain.handle(IPC.listVersions, async (_event, filePath: unknown): Promise<VersionListResult> =>
    listVersions(filePath),
  )
  ipcMain.handle(IPC.readVersion, async (_event, filePath: unknown, id: unknown): Promise<VersionReadResult> =>
    readVersion(filePath, id),
  )
  ipcMain.handle(IPC.revealVersion, async (_event, filePath: unknown, id: unknown): Promise<VersionRevealResult> =>
    revealVersion(filePath, id),
  )
}
