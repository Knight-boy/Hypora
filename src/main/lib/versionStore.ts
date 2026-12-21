import { createHash } from 'node:crypto'

const VERSION_FILE = /^(\d{13})-[A-Za-z0-9]+\.md$/
const MAX_BASE_LENGTH = 40

export function versionDirName(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/').toLowerCase()
  const hash = createHash('sha1').update(normalized).digest('hex').slice(0, 16)
  const segments = filePath.replace(/\\/g, '/').split('/')
  const base = segments[segments.length - 1] ?? ''
  const withoutExtension = base.replace(/\.[^.]+$/, '') || 'note'
  const safe = withoutExtension
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/[. ]+$/, '')
    .toLowerCase()
    .slice(0, MAX_BASE_LENGTH)
  return `${safe || 'note'}-${hash}`
}

export function parseVersionTimestamp(name: string): number | null {
  const match = VERSION_FILE.exec(name)
  return match === null ? null : Number(match[1])
}

// 每个版本旁放一份元数据（编码、换行符）：`<id>.json`。
export function versionMetaName(name: string): string | null {
  if (!VERSION_FILE.test(name)) return null
  return `${name.slice(0, -'.md'.length)}.json`
}

// 按时间倒序保留最新 keep 份，返回应删除的文件名。
export function selectExpiredVersions(names: string[], keep: number): string[] {
  const versions = names
    .map((name) => ({ name, at: parseVersionTimestamp(name) }))
    .filter((item): item is { name: string; at: number } => item.at !== null)
    .sort((a, b) => b.at - a.at)
  const limit = Math.max(0, Math.trunc(keep))
  return versions.slice(limit).map((item) => item.name)
}
