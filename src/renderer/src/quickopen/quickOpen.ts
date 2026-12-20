import type { VaultEntry } from '../../../shared/ipc'

export type QuickOpenItem = { filePath: string; name: string; dir: string }

export function flattenVaultFiles(entries: VaultEntry[]): QuickOpenItem[] {
  const result: QuickOpenItem[] = []
  const walk = (list: VaultEntry[], dir: string): void => {
    for (const entry of list) {
      if (entry.type === 'file') {
        result.push({ filePath: entry.path, name: entry.name, dir })
      } else if (entry.children) {
        walk(entry.children, dir.length === 0 ? entry.name : `${dir}/${entry.name}`)
      }
    }
  }
  walk(entries, '')
  return result
}

export function quickOpenItems(
  vaultEntries: VaultEntry[] | null,
  openTabs: { filePath: string | null }[],
): QuickOpenItem[] {
  const items = vaultEntries === null ? [] : flattenVaultFiles(vaultEntries)
  const seen = new Set(items.map((item) => item.filePath.toLowerCase()))
  for (const tab of openTabs) {
    if (tab.filePath === null) continue
    const key = tab.filePath.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    const normalized = tab.filePath.replace(/\\/g, '/')
    const slash = normalized.lastIndexOf('/')
    items.push({
      filePath: tab.filePath,
      name: slash < 0 ? normalized : normalized.slice(slash + 1),
      dir: slash < 0 ? '' : normalized.slice(0, slash),
    })
  }
  return items
}

// 返回越小越好：首个匹配位置 + 中间跳过的字符数。
function subsequenceScore(query: string, text: string): number | null {
  let index = 0
  let score = 0
  let previous = -1
  for (const char of query) {
    const found = text.indexOf(char, index)
    if (found < 0) return null
    score += found - previous - 1
    previous = found
    index = found + 1
  }
  return score
}

export function filterQuickOpen(query: string, items: QuickOpenItem[], limit = 50): QuickOpenItem[] {
  const q = query.trim().toLowerCase()
  if (q.length === 0) return items.slice(0, limit)
  const scored: Array<{ item: QuickOpenItem; score: number; index: number }> = []
  items.forEach((item, index) => {
    const fullPath = `${item.dir}/${item.name}`.toLowerCase().replace(/^\/+/, '')
    const fullScore = subsequenceScore(q, fullPath)
    if (fullScore === null) return
    const nameScore = subsequenceScore(q, item.name.toLowerCase())
    // 文件名内的匹配总是排在只有目录匹配之前。
    scored.push({ item, score: nameScore === null ? fullScore + 1000 : nameScore, index })
  })
  scored.sort((a, b) => a.score - b.score || a.index - b.index)
  return scored.slice(0, limit).map((entry) => entry.item)
}
