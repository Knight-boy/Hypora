export type LinkTarget =
  | { kind: 'external'; url: string }
  | { kind: 'markdown'; filePath: string }
  | { kind: 'unsupported' }

const ALLOWED_PROTOCOLS = new Set(['http:', 'https:', 'mailto:'])
const SCHEME_PATTERN = /^[a-zA-Z][a-zA-Z0-9+.-]*:/

export function isAllowedExternalUrl(url: string): boolean {
  try {
    const parsed = new URL(url)
    return ALLOWED_PROTOCOLS.has(parsed.protocol)
  } catch {
    return false
  }
}

function resolveMarkdownPath(decoded: string, documentPath: string): string | null {
  const useBackslash = documentPath.includes('\\')
  const lastSeparator = Math.max(documentPath.lastIndexOf('/'), documentPath.lastIndexOf('\\'))
  const baseDir = lastSeparator >= 0 ? documentPath.slice(0, lastSeparator) : ''
  const relativeSegments = decoded.split(/[\\/]+/)

  if (/^[a-zA-Z]:/.test(documentPath)) {
    const parts = baseDir.split(/[\\/]+/).filter((part) => part.length > 0)
    for (const segment of relativeSegments) {
      if (segment === '' || segment === '.') continue
      if (segment === '..') {
        if (parts.length <= 1) return null
        parts.pop()
      } else {
        parts.push(segment)
      }
    }
    return parts.join('\\')
  }

  if (documentPath.startsWith('/')) {
    const parts = baseDir.split('/').filter((part) => part.length > 0)
    for (const segment of relativeSegments) {
      if (segment === '' || segment === '.') continue
      if (segment === '..') {
        if (parts.length === 0) return null
        parts.pop()
      } else {
        parts.push(segment)
      }
    }
    return `/${parts.join('/')}`
  }

  const parts = baseDir.length > 0 ? baseDir.split(/[\\/]+/).filter((part) => part.length > 0) : []
  for (const segment of relativeSegments) {
    if (segment === '' || segment === '.') continue
    if (segment === '..') {
      if (parts.length === 0) return null
      parts.pop()
    } else {
      parts.push(segment)
    }
  }
  return parts.join(useBackslash ? '\\' : '/')
}

export function classifyLink(rawHref: string, documentPath: string | null): LinkTarget {
  const href = rawHref.trim()
  if (href.length === 0) return { kind: 'unsupported' }

  if (SCHEME_PATTERN.test(href)) {
    if (isAllowedExternalUrl(href)) return { kind: 'external', url: href }
    return { kind: 'unsupported' }
  }

  if (href.startsWith('#') || href.startsWith('/')) return { kind: 'unsupported' }

  let decoded: string
  try {
    decoded = decodeURIComponent(href)
  } catch {
    return { kind: 'unsupported' }
  }
  if (decoded.includes('?') || decoded.includes('#')) return { kind: 'unsupported' }
  if (!decoded.toLowerCase().endsWith('.md')) return { kind: 'unsupported' }
  if (documentPath === null) return { kind: 'unsupported' }

  const filePath = resolveMarkdownPath(decoded, documentPath)
  if (filePath === null) return { kind: 'unsupported' }
  return { kind: 'markdown', filePath }
}
