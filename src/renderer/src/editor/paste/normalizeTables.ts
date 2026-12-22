// 把粘贴进来的 HTML 表格规范成 GFM 能表达的形状：
// - 展开 colspan/rowspan（内容保留在左上角单元格，被覆盖的格子留空）
// - 单元格内的块级内容压平成带 <br> 的行内内容
// - 补齐参差的行，嵌套表格的文本并入单元格
// 表格以外的 HTML 原样返回。

const MAX_ROWS = 5000
const MAX_COLUMNS = 200
const MAX_CELLS = 200_000

const INLINE_KEEP = new Set([
  'a',
  'b',
  'strong',
  'i',
  'em',
  'u',
  's',
  'del',
  'strike',
  'code',
  'kbd',
  'mark',
  'sub',
  'sup',
  'span',
  'small',
  'big',
  'q',
  'cite',
  'abbr',
  'var',
  'samp',
  'tt',
])

const SKIP = new Set([
  'script',
  'style',
  'meta',
  'link',
  'input',
  'textarea',
  'select',
  'option',
  'button',
  'noscript',
  'template',
  'iframe',
  'object',
  'embed',
])

const BLOCK = new Set([
  'p',
  'div',
  'li',
  'ul',
  'ol',
  'blockquote',
  'pre',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'section',
  'article',
  'header',
  'footer',
  'figure',
  'figcaption',
  'dl',
  'dt',
  'dd',
  'address',
  'center',
  'main',
  'aside',
  'nav',
  'details',
  'summary',
])

type PlacedCell = { source: Element | null; header: boolean }

type FlatState = { afterBreak: boolean }

function clampSpan(value: string | null): number {
  if (value === null) return 1
  const parsed = Number.parseInt(value, 10)
  if (!Number.isFinite(parsed) || parsed < 1) return 1
  return Math.min(parsed, MAX_COLUMNS)
}

function directRows(table: Element): Element[] {
  const rows: Element[] = []
  for (const child of Array.from(table.children)) {
    const tag = child.tagName.toLowerCase()
    if (tag === 'tr') rows.push(child)
    else if (tag === 'thead' || tag === 'tbody' || tag === 'tfoot') {
      for (const row of Array.from(child.children)) {
        if (row.tagName.toLowerCase() === 'tr') rows.push(row)
      }
    }
  }
  return rows
}

function appendBreak(target: Node, doc: Document, state: FlatState): void {
  if (state.afterBreak) return
  target.appendChild(doc.createElement('br'))
  state.afterBreak = true
}

function flattenInto(source: Node, target: Node, doc: Document, state: FlatState): void {
  if (source.nodeType === Node.TEXT_NODE) {
    const text = (source.nodeValue ?? '').replace(/\s+/g, ' ')
    if (text.trim() === '') {
      if (!state.afterBreak && text.length > 0) target.appendChild(doc.createTextNode(' '))
      return
    }
    target.appendChild(doc.createTextNode(text))
    state.afterBreak = false
    return
  }
  if (source.nodeType !== Node.ELEMENT_NODE) return
  const el = source as Element
  const tag = el.tagName.toLowerCase()
  if (SKIP.has(tag)) return
  if (tag === 'br') {
    appendBreak(target, doc, state)
    return
  }
  if (tag === 'img') {
    const src = el.getAttribute('src')
    if (src === null) return
    const img = doc.createElement('img')
    img.setAttribute('src', src)
    for (const name of ['alt', 'title']) {
      const value = el.getAttribute(name)
      if (value !== null) img.setAttribute(name, value)
    }
    target.appendChild(img)
    state.afterBreak = false
    return
  }
  if (tag === 'table') {
    appendBreak(target, doc, state)
    const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim()
    if (text !== '') {
      target.appendChild(doc.createTextNode(text))
      state.afterBreak = false
    }
    appendBreak(target, doc, state)
    return
  }
  if (BLOCK.has(tag)) {
    appendBreak(target, doc, state)
    for (const child of Array.from(el.childNodes)) flattenInto(child, target, doc, state)
    appendBreak(target, doc, state)
    return
  }
  if (INLINE_KEEP.has(tag)) {
    const clone = doc.createElement(tag)
    if (tag === 'a') {
      const href = el.getAttribute('href')
      if (href !== null) clone.setAttribute('href', href)
    }
    for (const child of Array.from(el.childNodes)) flattenInto(child, clone, doc, state)
    if (clone.childNodes.length > 0) target.appendChild(clone)
    return
  }
  for (const child of Array.from(el.childNodes)) flattenInto(child, target, doc, state)
}

function isTrimmable(node: Node | null): boolean {
  if (node === null) return false
  if (node.nodeType === Node.ELEMENT_NODE) {
    return (node as Element).tagName.toLowerCase() === 'br'
  }
  return node.nodeType === Node.TEXT_NODE && (node.nodeValue ?? '').trim() === ''
}

function flattenCellContent(cell: Element, doc: Document): DocumentFragment {
  const fragment = doc.createDocumentFragment()
  const state: FlatState = { afterBreak: true }
  for (const child of Array.from(cell.childNodes)) flattenInto(child, fragment, doc, state)
  while (fragment.firstChild && isTrimmable(fragment.firstChild)) fragment.firstChild.remove()
  while (fragment.lastChild && isTrimmable(fragment.lastChild)) fragment.lastChild.remove()
  return fragment
}

function normalizeTable(table: Element): void {
  const doc = table.ownerDocument
  const rows = directRows(table)
  if (rows.length === 0 || rows.length > MAX_ROWS) return
  const grid: (PlacedCell | undefined)[][] = []
  for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
    const row = rows[rowIndex]
    const inHeader = row.parentElement?.tagName.toLowerCase() === 'thead'
    let column = 0
    for (const cell of Array.from(row.children)) {
      const tag = cell.tagName.toLowerCase()
      if (tag !== 'td' && tag !== 'th') continue
      while (grid[rowIndex]?.[column] !== undefined) column += 1
      if (column >= MAX_COLUMNS) break
      const colspan = Math.min(clampSpan(cell.getAttribute('colspan')), MAX_COLUMNS - column)
      const rowspan = Math.min(clampSpan(cell.getAttribute('rowspan')), rows.length - rowIndex)
      const header = inHeader || tag === 'th'
      for (let r = rowIndex; r < rowIndex + rowspan; r += 1) {
        const target = (grid[r] ??= [])
        for (let c = column; c < column + colspan; c += 1) {
          target[c] = r === rowIndex && c === column ? { source: cell, header } : { source: null, header }
        }
      }
      column += colspan
    }
  }
  const width = grid.reduce((max, row) => Math.max(max, row.length), 0)
  if (width === 0) return
  if (rows.length * width > MAX_CELLS) return

  const replacement = doc.createElement('table')
  const body = doc.createElement('tbody')
  for (let r = 0; r < rows.length; r += 1) {
    const tr = doc.createElement('tr')
    for (let c = 0; c < width; c += 1) {
      const placed = grid[r]?.[c]
      const source = placed?.source ?? null
      // GFM 只有首行是表头；后续行出现 th 会让 ProseMirror 把表格拆开。
      const cell = doc.createElement(r === 0 && placed?.header === true ? 'th' : 'td')
      if (source !== null) {
        cell.appendChild(flattenCellContent(source, doc))
        const align = (source.getAttribute('align') ?? '').toLowerCase()
        if (align === 'left' || align === 'center' || align === 'right') {
          cell.setAttribute('align', align)
        }
      }
      tr.appendChild(cell)
    }
    body.appendChild(tr)
  }
  replacement.appendChild(body)

  const caption = table.querySelector(':scope > caption')
  const captionText = caption?.textContent?.replace(/\s+/g, ' ').trim() ?? ''
  if (captionText !== '') {
    const paragraph = doc.createElement('p')
    paragraph.textContent = captionText
    table.parentNode?.insertBefore(paragraph, table)
  }
  table.replaceWith(replacement)
}

export function normalizePastedTableHtml(html: string): string {
  if (!/<table[\s>]/i.test(html)) return html
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const tables = Array.from(doc.body.querySelectorAll('table'))
  if (tables.length === 0) return html
  const depth = (table: Element): number => {
    let value = 0
    let parent = table.parentElement
    while (parent !== null) {
      if (parent.tagName.toLowerCase() === 'table') value += 1
      parent = parent.parentElement
    }
    return value
  }
  // 先处理内层表格，外层压平时就能拿到已规范化的文本。
  tables.sort((a, b) => depth(b) - depth(a))
  for (const table of tables) {
    if (table.isConnected) normalizeTable(table)
  }
  return doc.body.innerHTML
}
