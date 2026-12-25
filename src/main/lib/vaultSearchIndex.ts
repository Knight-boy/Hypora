export type IndexedFile = { mtimeMs: number; size: number; content: string }

export type VaultSearchIndexDeps = {
  listFiles: (folder: string) => Promise<string[]>
  statFile: (filePath: string) => Promise<{ mtimeMs: number; size: number }>
  readFile: (filePath: string) => Promise<string | null>
  maxFileBytes: number
}

export type VaultSearchIndex = {
  files: (folder: string) => Promise<Map<string, IndexedFile>>
  clear: () => void
}

// 按 mtime + 大小增量维护全库搜索的文本索引：
// 每个文件夹独立缓存，避免多个窗口交替搜索时互相清空或串数据；
// 每次搜索仍然列目录并 stat 所有文件，但只重新读取真正变化的文件。
export function createVaultSearchIndex(deps: VaultSearchIndexDeps): VaultSearchIndex {
  const folders = new Map<string, Map<string, IndexedFile>>()

  const drop = (entries: Map<string, IndexedFile>, filePath: string): void => {
    entries.delete(filePath)
  }

  return {
    async files(target) {
      let entries = folders.get(target)
      if (!entries) {
        entries = new Map()
        folders.set(target, entries)
      }
      const paths = await deps.listFiles(target)
      const seen = new Set<string>()
      for (const filePath of paths) {
        seen.add(filePath)
        let info: { mtimeMs: number; size: number }
        try {
          info = await deps.statFile(filePath)
        } catch {
          drop(entries, filePath)
          continue
        }
        if (info.size > deps.maxFileBytes) {
          drop(entries, filePath)
          continue
        }
        const cached = entries.get(filePath)
        if (cached && cached.mtimeMs === info.mtimeMs && cached.size === info.size) continue
        const content = await deps.readFile(filePath)
        if (content === null) {
          drop(entries, filePath)
          continue
        }
        entries.set(filePath, { mtimeMs: info.mtimeMs, size: info.size, content })
      }
      for (const filePath of [...entries.keys()]) {
        if (!seen.has(filePath)) drop(entries, filePath)
      }
      return entries
    },
    clear() {
      folders.clear()
    },
  }
}
