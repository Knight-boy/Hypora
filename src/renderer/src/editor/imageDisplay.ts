export type ImageDisplay = { kind: 'image'; url: string } | { kind: 'placeholder'; text: string }

const RELATIVE_DISALLOWED_PREFIX = /^(?:[A-Za-z]:|[A-Za-z][A-Za-z0-9+.-]*:|\/|\\)/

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

export function resolveRelativeImagePath(documentPath: string, src: string): string | null {
  const lastSeparator = Math.max(documentPath.lastIndexOf('\\'), documentPath.lastIndexOf('/'))
  if (lastSeparator <= 0) return null
  const directory = documentPath.slice(0, lastSeparator)
  return normalizeAbsolutePath(`${directory}/${src}`)
}

export function imageDisplayFor(
  src: string,
  documentPath: string | null,
  pendingAssetsDir: string | null,
): ImageDisplay {
  if (src.trim() === '' || RELATIVE_DISALLOWED_PREFIX.test(src)) {
    return { kind: 'placeholder', text: src }
  }
  if (documentPath === null) {
    if (src.startsWith('pending-assets/') && pendingAssetsDir !== null) {
      const fileName = src.slice('pending-assets/'.length)
      if (/^[A-Za-z0-9._-]+$/.test(fileName)) {
        const absolutePath = normalizeAbsolutePath(`${pendingAssetsDir}/${fileName}`)
        return { kind: 'image', url: `hypora-file://local/${encodeURIComponent(absolutePath)}` }
      }
    }
    return { kind: 'placeholder', text: src }
  }
  const absolutePath = resolveRelativeImagePath(documentPath, src)
  if (absolutePath === null) return { kind: 'placeholder', text: src }
  return { kind: 'image', url: `hypora-file://local/${encodeURIComponent(absolutePath)}` }
}
