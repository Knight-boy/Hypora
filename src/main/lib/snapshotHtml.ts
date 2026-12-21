const FORBIDDEN_TAGS = new Set([
  'script',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'applet',
  'link',
  'base',
  'form',
  'input',
  'textarea',
  'select',
  'option',
  'button',
  'video',
  'audio',
  'source',
  'track',
  'portal',
  'template',
  'noscript',
  'plaintext',
  'xmp',
  'listing',
])

const FORBIDDEN_ATTRS = new Set([
  'srcdoc',
  'srcset',
  'poster',
  'background',
  'action',
  'formaction',
  'ping',
  'dynsrc',
  'lowsrc',
  'codebase',
  'archive',
  'manifest',
  'profile',
  'http-equiv',
  'data',
])

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  colon: ':',
  tab: '\t',
  newline: '\n',
}

function decodeEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]{1,6});?/gi, (_, hex: string) => {
      const code = Number.parseInt(hex, 16)
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
    })
    .replace(/&#(\d{1,7});?/g, (_, decimal: string) => {
      const code = Number.parseInt(decimal, 10)
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
    })
    .replace(/&([a-z]+);/gi, (entity, name: string) => {
      const decoded = NAMED_ENTITIES[name.toLowerCase()]
      return decoded ?? entity
    })
}

function compactUrl(value: string): string {
  return decodeEntities(value)
    .replace(/[\u0000-\u0020\u007f]+/g, '')
    .toLowerCase()
}

function isSafeDataImage(value: string): boolean {
  return /^data:image\/(png|jpeg|gif|svg\+xml);base64,[a-z0-9+/]+=*$/.test(compactUrl(value))
}

function isSafeImageSource(tag: string, value: string): boolean {
  return tag === 'img' && isSafeDataImage(value)
}

function isSafeLink(value: string): boolean {
  const url = compactUrl(value)
  return (
    url.startsWith('#') ||
    url.startsWith('http://') ||
    url.startsWith('https://') ||
    url.startsWith('mailto:')
  )
}

function isSafeFragmentOrDataImage(value: string): boolean {
  const url = compactUrl(value)
  return url.startsWith('#') || isSafeDataImage(value)
}

function isSafeHref(tag: string, value: string): boolean {
  if (tag === 'a') return isSafeLink(value)
  return isSafeFragmentOrDataImage(value)
}

function isSafeCssUrl(value: string): boolean {
  return isSafeFragmentOrDataImage(value)
}

function isSafeCss(css: string): boolean {
  const decoded = decodeEntities(css)
  if (
    /@import/i.test(decoded) ||
    /expression\s*\(/i.test(decoded) ||
    /-moz-binding/i.test(decoded) ||
    /behavior\s*:/i.test(decoded) ||
    /(?:javascript|vbscript)\s*:/i.test(decoded)
  ) {
    return false
  }
  let urls = 0
  const pattern = /url\s*\(\s*(['"]?)([^)'"]*)\1\s*\)/gi
  let match: RegExpExecArray | null
  while ((match = pattern.exec(decoded)) !== null) {
    urls += 1
    if (!isSafeCssUrl(match[2])) return false
  }
  const occurrences = decoded.match(/url\s*\(/gi)?.length ?? 0
  return occurrences === urls
}

type Attribute = { name: string; value: string }

type ParsedTag = { end: number; attrs: Attribute[] }

function parseAttributes(html: string, start: number): ParsedTag | null {
  const attrs: Attribute[] = []
  const length = html.length
  let index = start
  while (index < length) {
    while (index < length && (/\s/.test(html[index]) || html[index] === '/')) index += 1
    if (index >= length) return null
    if (html[index] === '>') return { end: index + 1, attrs }
    const nameStart = index
    while (index < length && !/[\s=/>]/.test(html[index])) index += 1
    if (index === nameStart) return null
    const name = html.slice(nameStart, index).toLowerCase()
    while (index < length && /\s/.test(html[index])) index += 1
    let value = ''
    if (index < length && html[index] === '=') {
      index += 1
      while (index < length && /\s/.test(html[index])) index += 1
      if (index >= length) return null
      const quote = html[index]
      if (quote === '"' || quote === "'") {
        index += 1
        const close = html.indexOf(quote, index)
        if (close === -1) return null
        value = html.slice(index, close)
        index = close + 1
      } else {
        const valueStart = index
        while (index < length && !/[\s>]/.test(html[index])) index += 1
        value = html.slice(valueStart, index)
      }
    }
    attrs.push({ name, value })
  }
  return null
}

function validateAttributes(tag: string, attrs: Attribute[]): boolean {
  if (tag === 'meta') {
    return (
      attrs.length === 1 &&
      attrs[0].name === 'charset' &&
      /^[a-z0-9._-]+$/i.test(attrs[0].value.trim())
    )
  }
  for (const attr of attrs) {
    const name = attr.name
    if (!name) return false
    const local = name.includes(':') ? name.slice(name.lastIndexOf(':') + 1) : name
    if (name.startsWith('on') || local.startsWith('on')) return false
    if (FORBIDDEN_ATTRS.has(name) || FORBIDDEN_ATTRS.has(local)) return false
    if (local === 'style') {
      if (!isSafeCss(attr.value)) return false
      continue
    }
    if (local === 'href') {
      if (!isSafeHref(tag, attr.value)) return false
      continue
    }
    if (local === 'src') {
      if (!isSafeImageSource(tag, attr.value)) return false
      continue
    }
    const decoded = decodeEntities(attr.value)
    if (/url\s*\(/i.test(decoded) && !isSafeCss(`x{background:${decoded}}`)) return false
  }
  return true
}

export function isSafeSnapshotHtml(html: string): boolean {
  if (typeof html !== 'string') return false
  const length = html.length
  let index = 0
  while (index < length) {
    const lt = html.indexOf('<', index)
    if (lt === -1) return true
    if (lt + 1 >= length) return true
    const next = html[lt + 1]
    if (next === '!') {
      if (html.startsWith('<!--', lt)) {
        const end = html.indexOf('-->', lt + 4)
        if (end === -1) return false
        index = end + 3
        continue
      }
      if (/^<!doctype\b/i.test(html.slice(lt))) {
        const end = html.indexOf('>', lt)
        if (end === -1) return false
        index = end + 1
        continue
      }
      return false
    }
    if (next === '?') return false
    if (next === '/') {
      const end = html.indexOf('>', lt + 2)
      if (end === -1) return false
      index = end + 1
      continue
    }
    if (!/[a-zA-Z]/.test(next)) {
      index = lt + 1
      continue
    }
    let cursor = lt + 1
    while (cursor < length && /[a-zA-Z0-9:_-]/.test(html[cursor])) cursor += 1
    const rawName = html.slice(lt + 1, cursor).toLowerCase()
    const local = rawName.includes(':') ? rawName.slice(rawName.lastIndexOf(':') + 1) : rawName
    if (FORBIDDEN_TAGS.has(local)) return false
    const parsed = parseAttributes(html, cursor)
    if (!parsed) return false
    if (!validateAttributes(local, parsed.attrs)) return false
    index = parsed.end
    if (local === 'style') {
      const rest = html.slice(index)
      const close = /<\/style\s*>/i.exec(rest)
      if (!close) return false
      if (!isSafeCss(rest.slice(0, close.index))) return false
      index += close.index + close[0].length
    }
  }
  return true
}

export const SNAPSHOT_CSP =
  "default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"

export const SNAPSHOT_CSP_META = `<meta http-equiv="Content-Security-Policy" content="${SNAPSHOT_CSP}">`

export function injectSnapshotCsp(html: string): string {
  if (/<head\b[^>]*>/i.test(html)) {
    return html.replace(/<head\b[^>]*>/i, (head) => `${head}${SNAPSHOT_CSP_META}`)
  }
  if (/<html\b[^>]*>/i.test(html)) {
    return html.replace(/<html\b[^>]*>/i, (root) => `${root}<head>${SNAPSHOT_CSP_META}</head>`)
  }
  return `<!doctype html><html><head>${SNAPSHOT_CSP_META}</head><body>${html}</body></html>`
}
