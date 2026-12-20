const INVALID_NAME_CHARS = /[<>:"/\\|?*\u0000-\u001f]/
const RESERVED_NAME = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i

export function normalizeNoteName(input: string): string {
  const trimmed = input.trim()
  if (trimmed.length === 0) return ''
  return /\.md$/i.test(trimmed) ? trimmed : `${trimmed}.md`
}

export function validateEntryName(name: string): string | null {
  if (name.length === 0) return '名称不能为空'
  if (name === '.' || name === '..') return '名称不能是 . 或 ..'
  if (name.startsWith('.')) return '名称不能以点开头'
  if (INVALID_NAME_CHARS.test(name)) return '名称不能包含 < > : " / \\ | ? * 或控制字符'
  if (/[. ]$/.test(name)) return '名称不能以点或空格结尾'
  if (RESERVED_NAME.test(name)) return '这是 Windows 保留名称'
  return null
}

function normalizeSlashes(value: string): string {
  return value.replace(/\\/g, '/').replace(/\/+/g, '/')
}

// 折叠 . 与 .. 段，统一为“盘符 + /路径”或“/路径”，用于不依赖 node:path 的比较。
function foldPath(value: string): string {
  const normalized = normalizeSlashes(value)
  const drive = /^([a-zA-Z]:)(\/|$)/.exec(normalized)
  const rest = drive ? normalized.slice(drive[0].length) : normalized
  const parts: string[] = []
  for (const part of rest.split('/')) {
    if (part === '' || part === '.') continue
    if (part === '..') {
      parts.pop()
      continue
    }
    parts.push(part)
  }
  const joined = parts.join('/')
  return drive ? `${drive[1]}/${joined}` : `/${joined}`
}

export function isPathInside(parent: string, child: string): boolean {
  const base = foldPath(parent).toLowerCase().replace(/\/+$/, '')
  const target = foldPath(child).toLowerCase().replace(/\/+$/, '')
  if (base.length === 0) return target.length > 0
  return target !== base && target.startsWith(`${base}/`)
}

export function sameVaultPath(a: string, b: string): boolean {
  return foldPath(a).toLowerCase() === foldPath(b).toLowerCase()
}
