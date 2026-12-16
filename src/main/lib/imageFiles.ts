import path from 'node:path'

function pad(value: number, length = 2): string {
  return String(value).padStart(length, '0')
}

export function imageFileName(extension: string, now: Date, random: string): string {
  const stamp =
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-` +
    `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  const safeExtension = extension
    .replace(/^\.+/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
  const safeRandom = random.replace(/[^a-zA-Z0-9_-]/g, '')
  return `${stamp}-${safeRandom}.${safeExtension}`
}

export function resolveRelativeImagePath(docDir: string, src: string): string | null {
  if (src.trim() === '') return null
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(src)) return null
  if (path.isAbsolute(src)) return null
  if (src.startsWith('/') || src.startsWith('\\')) return null
  return path.resolve(docDir, src)
}
