export const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'ico', 'avif'] as const

const IMAGE_EXTENSION_SET = new Set<string>(IMAGE_EXTENSIONS)

export function normalizeImageExtension(extension: string): string | null {
  const value = extension.trim().replace(/^\.+/, '').toLowerCase()
  return IMAGE_EXTENSION_SET.has(value) ? value : null
}

export function imageExtensionFromMime(mime: string): string | null {
  const subtype = mime.toLowerCase().split('/')[1]
  if (!subtype) return null
  if (subtype === 'jpeg') return 'jpg'
  if (subtype === 'svg+xml') return 'svg'
  if (subtype === 'x-icon' || subtype === 'vnd.microsoft.icon') return 'ico'
  return normalizeImageExtension(subtype)
}

export function imageMimeType(extension: string): string {
  switch (normalizeImageExtension(extension)) {
    case 'png':
      return 'image/png'
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg'
    case 'gif':
      return 'image/gif'
    case 'webp':
      return 'image/webp'
    case 'bmp':
      return 'image/bmp'
    case 'svg':
      return 'image/svg+xml'
    case 'ico':
      return 'image/x-icon'
    case 'avif':
      return 'image/avif'
    default:
      return 'application/octet-stream'
  }
}

export const PENDING_ASSETS_PREFIX = 'pending-assets/'
export const ASSETS_PREFIX = 'assets/'

// 根相对路径（以 / 或 \ 开头）规范化为不含开头分隔符的相对路径；越出根目录时返回 null。
export function normalizeRootRelativeImagePath(src: string): string | null {
  const segments: string[] = []
  for (const segment of src.replace(/\\/g, '/').split('/')) {
    if (segment === '' || segment === '.') continue
    if (segment === '..') {
      if (segments.length === 0) return null
      segments.pop()
      continue
    }
    segments.push(segment)
  }
  return segments.length === 0 ? null : segments.join('/')
}

const SAFE_PENDING_NAME = /^[A-Za-z0-9._-]+$/
const PENDING_IMAGE_REF = /(!\[[^\]]*\]\(\s*)pending-assets\/([A-Za-z0-9._-]+)(?=[\s)])/g

export function rewritePendingImageSrc(src: string, onlyFiles?: ReadonlySet<string>): string {
  if (!src.startsWith(PENDING_ASSETS_PREFIX)) return src
  const fileName = src.slice(PENDING_ASSETS_PREFIX.length)
  if (!SAFE_PENDING_NAME.test(fileName)) return src
  if (onlyFiles !== undefined && !onlyFiles.has(fileName)) return src
  return `${ASSETS_PREFIX}${fileName}`
}

export function rewritePendingImageRefs(
  markdown: string,
  onlyFiles?: ReadonlySet<string>,
): { markdown: string; files: string[] } {
  const files: string[] = []
  const seen = new Set<string>()
  const next = markdown.replace(PENDING_IMAGE_REF, (match, prefix: string, fileName: string) => {
    if (!SAFE_PENDING_NAME.test(fileName)) return match
    if (onlyFiles !== undefined && !onlyFiles.has(fileName)) return match
    if (!seen.has(fileName)) {
      seen.add(fileName)
      files.push(fileName)
    }
    return `${prefix}${ASSETS_PREFIX}${fileName}`
  })
  return { markdown: next, files }
}
