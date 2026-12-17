import { normalizeRootRelativeImagePath } from '../../../shared/images'

export type ImageDisplay = { kind: 'image'; url: string } | { kind: 'placeholder'; text: string }

const ABSOLUTE_OR_SCHEME_PREFIX = /^(?:[A-Za-z]:|[A-Za-z][A-Za-z0-9+.-]*:|\/\/|\\\\)/

function isRootRelative(src: string): boolean {
  return !ABSOLUTE_OR_SCHEME_PREFIX.test(src) && (src.startsWith('/') || src.startsWith('\\'))
}

function normalizeAbsolutePath(input: string): string {
  const normalized = input.replace(/\\/g, '/')
  let prefix = ''
  let rest = normalized
  const drive = /^([A-Za-z]:)\/?/.exec(normalized)
  if (drive) {
    prefix = drive[1]
    rest = normalized.slice(drive[0].length)
  } else if (normalized.startsWith('//')) {
    prefix = '//'
    rest = normalized.slice(2)
  }
  const segments: string[] = []
  for (const segment of rest.split('/')) {
    if (segment === '' || segment === '.') continue
    if (segment === '..') {
      if (segments.length > 0) segments.pop()
      continue
    }
    segments.push(segment)
  }
  if (prefix === '//') return `//${segments.join('/')}`
  if (prefix !== '') return `${prefix}/${segments.join('/')}`
  return `/${segments.join('/')}`
}

function decodeImagePath(src: string): string {
  if (!src.includes('%')) return src
  try {
    return decodeURIComponent(src)
  } catch {
    return src
  }
}

function documentDirectoryOf(documentPath: string): string | null {
  const lastSeparator = Math.max(documentPath.lastIndexOf('\\'), documentPath.lastIndexOf('/'))
  if (lastSeparator <= 0) return null
  return documentPath.slice(0, lastSeparator)
}

export function resolveRelativeImagePath(documentPath: string, src: string): string | null {
  const directory = documentDirectoryOf(documentPath)
  if (directory === null) return null
  return normalizeAbsolutePath(`${directory}/${decodeImagePath(src)}`)
}

// 迁移自博客等站点的文章常把站根图片写成 ../assets/x 或 ./assets/x；文档目录找不到时去掉开头的 ./、../ 再回退查找。
function relativeFallbackPath(decodedSrc: string): string | null {
  let trimmed = decodedSrc.replace(/\\/g, '/')
  while (trimmed.startsWith('./') || trimmed.startsWith('../')) {
    trimmed = trimmed.slice(trimmed.indexOf('/') + 1)
  }
  return normalizeRootRelativeImagePath(trimmed)
}

export function imageDisplayFor(
  src: string,
  documentPath: string | null,
  pendingAssetsDir: string | null,
): ImageDisplay {
  const decodedSrc = decodeImagePath(src)
  if (decodedSrc.trim() === '' || ABSOLUTE_OR_SCHEME_PREFIX.test(decodedSrc)) {
    return { kind: 'placeholder', text: src }
  }
  if (isRootRelative(decodedSrc)) {
    if (documentPath === null) return { kind: 'placeholder', text: src }
    const relativePath = normalizeRootRelativeImagePath(decodedSrc)
    const base = documentDirectoryOf(documentPath)
    if (relativePath === null || base === null) return { kind: 'placeholder', text: src }
    return {
      kind: 'image',
      url: `hypora-file://local-root/${encodeURIComponent(relativePath)}?base=${encodeURIComponent(base)}`,
    }
  }
  if (documentPath === null) {
    if (decodedSrc.startsWith('pending-assets/') && pendingAssetsDir !== null) {
      const fileName = decodedSrc.slice('pending-assets/'.length)
      if (/^[A-Za-z0-9._-]+$/.test(fileName)) {
        const absolutePath = normalizeAbsolutePath(`${pendingAssetsDir}/${fileName}`)
        return { kind: 'image', url: `hypora-file://local/${encodeURIComponent(absolutePath)}` }
      }
    }
    return { kind: 'placeholder', text: src }
  }
  const absolutePath = resolveRelativeImagePath(documentPath, src)
  if (absolutePath === null) return { kind: 'placeholder', text: src }
  const base = documentDirectoryOf(documentPath)
  const fallback = relativeFallbackPath(decodedSrc)
  if (base === null || fallback === null) {
    return { kind: 'image', url: `hypora-file://local/${encodeURIComponent(absolutePath)}` }
  }
  return {
    kind: 'image',
    url:
      `hypora-file://local/${encodeURIComponent(absolutePath)}` +
      `?base=${encodeURIComponent(base)}&fallback=${encodeURIComponent(fallback)}`,
  }
}
