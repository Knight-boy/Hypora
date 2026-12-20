import type { VaultEntry } from '../../../shared/ipc'

export type FlatVaultEntry = {
  path: string
  name: string
  type: 'dir' | 'file'
  depth: number
  parentPath: string | null
}

export function flattenVisibleEntries(
  entries: VaultEntry[],
  isExpanded: (dirPath: string) => boolean,
): FlatVaultEntry[] {
  const result: FlatVaultEntry[] = []
  const walk = (list: VaultEntry[], depth: number, parentPath: string | null): void => {
    for (const entry of list) {
      result.push({ path: entry.path, name: entry.name, type: entry.type, depth, parentPath })
      if (entry.type === 'dir' && isExpanded(entry.path) && entry.children !== undefined) {
        walk(entry.children, depth + 1, entry.path)
      }
    }
  }
  walk(entries, 0, null)
  return result
}

export function filterVaultTree(entries: VaultEntry[], query: string): VaultEntry[] {
  const needle = query.trim().toLowerCase()
  if (needle.length === 0) return entries
  // 按相对路径匹配：目录名命中时，其下所有文件也命中。
  const walk = (list: VaultEntry[], prefix: string): VaultEntry[] => {
    const result: VaultEntry[] = []
    for (const entry of list) {
      if (entry.type === 'file') {
        if (`${prefix}${entry.name}`.toLowerCase().includes(needle)) result.push(entry)
        continue
      }
      const children = walk(entry.children ?? [], `${prefix}${entry.name}/`)
      if (children.length > 0) result.push({ ...entry, children })
    }
    return result
  }
  return walk(entries, '')
}

export type VaultNavKey = 'ArrowDown' | 'ArrowUp' | 'ArrowLeft' | 'ArrowRight' | 'Home' | 'End'

export function navigateVault(
  flat: FlatVaultEntry[],
  currentPath: string | null,
  key: VaultNavKey,
  isExpanded: (dirPath: string) => boolean,
): { focus: string | null; toggle?: { path: string; expand: boolean } } | null {
  if (flat.length === 0) return null
  const found = currentPath === null ? -1 : flat.findIndex((entry) => entry.path === currentPath)
  const index = found < 0 ? 0 : found
  const entry = flat[index]
  if (key === 'Home') return { focus: flat[0].path }
  if (key === 'End') return { focus: flat[flat.length - 1].path }
  if (key === 'ArrowDown') return { focus: flat[Math.min(flat.length - 1, index + 1)].path }
  if (key === 'ArrowUp') return { focus: flat[Math.max(0, index - 1)].path }
  if (key === 'ArrowRight') {
    if (entry.type !== 'dir') return null
    if (!isExpanded(entry.path)) return { focus: entry.path, toggle: { path: entry.path, expand: true } }
    const child = flat[index + 1]
    return child !== undefined && child.depth === entry.depth + 1 ? { focus: child.path } : null
  }
  if (entry.type === 'dir' && isExpanded(entry.path)) {
    return { focus: entry.path, toggle: { path: entry.path, expand: false } }
  }
  return entry.parentPath === null ? null : { focus: entry.parentPath }
}
