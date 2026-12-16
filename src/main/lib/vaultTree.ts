import { join } from 'node:path'
import type { VaultEntry } from '../../shared/ipc'

export type { VaultEntry }

type MutableDir = VaultEntry & { type: 'dir'; children: VaultEntry[] }

function compareEntries(a: VaultEntry, b: VaultEntry): number {
  if (a.type !== b.type) return a.type === 'dir' ? -1 : 1
  return a.name.localeCompare(b.name)
}

// 根据相对路径列表构建嵌套目录树：只保留 .md 文件，忽略以 . 开头的目录和文件。
export function buildVaultTree(root: string, relativePaths: string[]): VaultEntry[] {
  const topLevel: VaultEntry[] = []
  const dirs = new Map<string, MutableDir>()

  const ensureDir = (segments: string[]): MutableDir => {
    const key = segments.join('/')
    const existing = dirs.get(key)
    if (existing) return existing
    const node: MutableDir = {
      name: segments[segments.length - 1],
      path: join(root, ...segments),
      type: 'dir',
      children: [],
    }
    dirs.set(key, node)
    if (segments.length > 1) ensureDir(segments.slice(0, -1)).children.push(node)
    else topLevel.push(node)
    return node
  }

  for (const relativePath of relativePaths) {
    if (typeof relativePath !== 'string') continue
    const segments = relativePath.split(/[\\/]+/).filter((segment) => segment.length > 0)
    if (segments.length === 0) continue
    if (segments.some((segment) => segment.startsWith('.'))) continue
    const fileName = segments[segments.length - 1]
    if (!fileName.toLowerCase().endsWith('.md')) continue
    const dirSegments = segments.slice(0, -1)
    const parent = dirSegments.length > 0 ? ensureDir(dirSegments) : null
    const entry: VaultEntry = {
      name: fileName,
      path: join(root, ...segments),
      type: 'file',
    }
    if (parent) parent.children.push(entry)
    else topLevel.push(entry)
  }

  const sortRecursive = (entries: VaultEntry[]): void => {
    entries.sort(compareEntries)
    for (const entry of entries) {
      if (entry.type === 'dir' && entry.children) sortRecursive(entry.children)
    }
  }
  sortRecursive(topLevel)

  return topLevel
}
