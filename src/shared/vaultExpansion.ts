function normalizePath(value: string): string {
  return value.replace(/\\/g, '/').replace(/\/+/g, '/')
}

export function ancestorDirsOf(filePath: string, folderPath: string): string[] {
  const caseInsensitive =
    /^[a-zA-Z]:/.test(filePath) ||
    /^[a-zA-Z]:/.test(folderPath) ||
    filePath.includes('\\') ||
    folderPath.includes('\\')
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
