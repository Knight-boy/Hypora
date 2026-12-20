function normalizePath(value: string): string {
  return value.replace(/\\/g, '/').replace(/\/+/g, '/')
}

function isCaseInsensitivePath(value: string): boolean {
  return /^[a-zA-Z]:/.test(value) || value.includes('\\')
}

export function foldDirKey(key: string, folderPath: string): string {
  return isCaseInsensitivePath(folderPath) ? key.toLowerCase() : key
}

export function ancestorDirsOf(filePath: string, folderPath: string): string[] {
  const caseInsensitive = isCaseInsensitivePath(filePath) || isCaseInsensitivePath(folderPath)
  const normalizedFile = normalizePath(filePath)
  let normalizedFolder = normalizePath(folderPath)
  if (normalizedFolder.length > 1) normalizedFolder = normalizedFolder.replace(/\/+$/, '')
  const compareFile = caseInsensitive ? normalizedFile.toLowerCase() : normalizedFile
  const compareFolder = caseInsensitive ? normalizedFolder.toLowerCase() : normalizedFolder
  const prefix = compareFolder.endsWith('/') ? compareFolder : `${compareFolder}/`
  if (!compareFile.startsWith(prefix)) return []
  const relative = normalizedFile.slice(prefix.length)
  const parts = relative.split('/').filter((part) => part.length > 0)
  if (parts.length <= 1) return []
  const parents = parts.slice(0, -1)
  const ancestors: string[] = []
  let current = ''
  for (const part of parents) {
    current = current.length === 0 ? part : `${current}/${part}`
    ancestors.push(current)
  }
  return ancestors
}
