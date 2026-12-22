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
// 每次搜索仍然列目录并 stat 所有文件，但只重新读取真正变化的文件。
export function createVaultSearchIndex(deps: VaultSearchIndexDeps): VaultSearchIndex {
  let folder: string | null = null
  let entries = new Map<string, IndexedFile>()

  const drop = (filePath: string): void => {
    entries.delete(filePath)
  }

  return {
    async files(target) {
      if (folder !== target) {
        folder = target
        entries = new Map()
      }
      const paths = await deps.listFiles(target)
      const seen = new Set<string>()
      for (const filePath of paths) {
        seen.add(filePath)
        let info: { mtimeMs: number; size: number }
        try {
          info = await deps.statFile(filePath)
        } catch {
          drop(filePath)
          continue
        }
        if (info.size > deps.maxFileBytes) {
          drop(filePath)
          continue
        }
        const cached = entries.get(filePath)
        if (cached && cached.mtimeMs === info.mtimeMs && cached.size === info.size) continue
        const content = await deps.readFile(filePath)
        if (content === null) {
          drop(filePath)
          continue
        }
        entries.set(filePath, { mtimeMs: info.mtimeMs, size: info.size, content })
      }
      for (const filePath of [...entries.keys()]) {
        if (!seen.has(filePath)) drop(filePath)
      }
      return entries
    },
    clear() {
      folder = null
      entries = new Map()
    },
  }
}
