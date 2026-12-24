import type {
  DocxAlign,
  DocxBlock,
  DocxCodeColor,
  DocxImageBlock,
  DocxImageData,
  DocxInline,
  DocxListItem,
  DocxModel,
  DocxParagraphStyle,
  DocxSnapshotData,
  DocxSnapshotKind,
  DocxTableRow,
  DocxTextRun,
} from '../../../shared/docx'
import { EXPORT_CSS } from './standaloneHtml'

type InlineStyle = {
  bold?: boolean
  italic?: boolean
  underline?: boolean
  strike?: boolean
  code?: boolean
  highlight?: boolean
  sup?: boolean
  sub?: boolean
  link?: string
  color?: string
}

type ConvertOptions = {
  paragraphStyle?: DocxParagraphStyle
  inlineStyle?: InlineStyle
}

const RASTER_DATA_URL = /^data:image\/(png|jpeg|gif);base64,/i
const ANY_IMAGE_DATA_URL = /^data:image\//i
const SAFE_LINK = /^(https?:\/\/|mailto:)/i

const BLOCK_TAGS = new Set([
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'p',
  'blockquote',
  'ul',
  'ol',
  'pre',
  'table',
  'hr',
  'details',
])

const HLJS_COLORS: Record<string, string> = {
  comment: '#6E7781',
  quote: '#6E7781',
  keyword: '#CF222E',
  'selector-tag': '#CF222E',
  literal: '#CF222E',
  section: '#CF222E',
  doctag: '#CF222E',
  type: '#CF222E',
  name: '#CF222E',
  strong: '#CF222E',
  string: '#0A3069',
  regexp: '#0A3069',
  attr: '#0A3069',
  attribute: '#0A3069',
  code: '#0A3069',
  'selector-class': '#0A3069',
  'selector-id': '#0A3069',
  'template-tag': '#0A3069',
  'template-variable': '#0A3069',
  number: '#8250DF',
  variable: '#8250DF',
  symbol: '#8250DF',
  bullet: '#8250DF',
  built_in: '#8250DF',
  title: '#8250DF',
}

const SNAPSHOT_STYLE =
  'html,body{margin:0;background:#fff}.markdown-body{max-width:none;margin:0;padding:0}' +
  '#docx-snapshot{display:inline-block;padding:8px;background:#fff}'

function snapshotHtml(outerHtml: string): string {
  return (
    '<!doctype html><html><head><meta charset="utf-8">' +
    `<style>${EXPORT_CSS}</style><style>${SNAPSHOT_STYLE}</style></head>` +
    `<body><article class="markdown-body"><div id="docx-snapshot">${outerHtml}</div></article></body></html>`
  )
}

function snapshotData(kind: DocxSnapshotKind, outerHtml: string, alt: string): DocxSnapshotData {
  return { type: 'snapshot', kind, html: snapshotHtml(outerHtml), alt }
}

function runKey(run: DocxTextRun): string {
  return JSON.stringify([
    run.bold ?? false,
    run.italic ?? false,
    run.underline ?? false,
    run.strike ?? false,
    run.code ?? false,
    run.highlight ?? false,
    run.sup ?? false,
    run.sub ?? false,
    run.link ?? '',
    run.color ?? '',
  ])
}

function appendInline(list: DocxInline[], inline: DocxTextRun): void {
  if (inline.text.length === 0) return
  const last = list[list.length - 1]
  if (last && last.type === 'text' && runKey(last) === runKey(inline)) {
    last.text += inline.text
    return
  }
  list.push({ ...inline })
}

function makeRun(text: string, style: InlineStyle): DocxTextRun {
  const run: DocxTextRun = { type: 'text', text }
  if (style.bold) run.bold = true
  if (style.italic) run.italic = true
  if (style.underline) run.underline = true
  if (style.strike) run.strike = true
  if (style.code) run.code = true
  if (style.highlight) run.highlight = true
  if (style.sup) run.sup = true
  if (style.sub) run.sub = true
  if (style.link) run.link = style.link
  if (style.color) run.color = style.color
  return run
}

function isFootnoteSection(el: Element): boolean {
  return (
    el.hasAttribute('data-footnotes') ||
    el.classList.contains('footnotes') ||
    (el.tagName.toLowerCase() === 'section' && el.classList.contains('footnotes'))
  )
}

function isBlockElement(el: Element): boolean {
  const tag = el.tagName.toLowerCase()
  if (BLOCK_TAGS.has(tag)) return true
  if (
    el.classList.contains('math-block') ||
    el.classList.contains('mermaid-diagram') ||
    el.classList.contains('plantuml-diagram')
  ) {
    return true
  }
  if (tag === 'section' && isFootnoteSection(el)) return true
  if (el.classList.contains('footnotes')) return true
  if (tag === 'math' && el.getAttribute('display') === 'block') return true
  if (tag === 'div' || tag === 'section') {
    if (Array.from(el.children).some((child) => isBlockElement(child))) return true
    const significant = significantChildren(el)
    if (
      significant.length === 1 &&
      significant[0].nodeType === 1 &&
      (significant[0] as Element).tagName.toLowerCase() === 'img'
    ) {
      return true
    }
  }
  return false
}

function collectInlines(node: Node, style: InlineStyle, out: DocxInline[]): void {
  if (node.nodeType === 3) {
    appendInline(out, makeRun(node.nodeValue ?? '', style))
    return
  }
  if (node.nodeType !== 1) return
  const el = node as Element
  const tag = el.tagName.toLowerCase()
  if (tag === 'script' || tag === 'style' || tag === 'input') return
  if (el.classList.contains('sr-only')) return
  if (el.hasAttribute('data-footnote-backref') || el.classList.contains('data-footnote-backref')) {
    return
  }
  if (el.classList.contains('footnotes') || isFootnoteSection(el)) return
  if (tag === 'br') {
    appendInline(out, makeRun('\n', style))
    return
  }
  if (tag === 'img') {
    const src = el.getAttribute('src') ?? ''
    const alt = el.getAttribute('alt') ?? ''
    if (RASTER_DATA_URL.test(src)) {
      const image: DocxImageData = { type: 'image', dataUrl: src }
      if (alt !== '') image.alt = alt
      out.push(image)
    } else if (ANY_IMAGE_DATA_URL.test(src)) {
      out.push(snapshotData('raster', el.outerHTML, alt || '图片'))
    } else {
      appendInline(out, makeRun(alt || src || '图片', style))
    }
    return
  }
  if (tag === 'math') {
    const kind: DocxSnapshotKind =
      el.getAttribute('display') === 'block' ? 'mathBlock' : 'math'
    out.push(snapshotData(kind, el.outerHTML, '公式'))
    return
  }
  if (el.classList.contains('math-inline')) {
    out.push(snapshotData('math', el.outerHTML, '公式'))
    return
  }
  if (el.classList.contains('math-block')) {
    out.push(snapshotData('mathBlock', el.outerHTML, '公式'))
    return
  }
  if (el.classList.contains('mermaid-diagram')) {
    out.push(snapshotData('mermaid', el.outerHTML, 'Mermaid 图表'))
    return
  }
  if (el.classList.contains('plantuml-diagram')) {
    out.push(snapshotData('plantuml', el.outerHTML, 'PlantUML 图表'))
    return
  }
  let next: InlineStyle = style
  if (tag === 'strong' || tag === 'b') next = { ...next, bold: true }
  else if (tag === 'em' || tag === 'i') next = { ...next, italic: true }
  else if (tag === 'del' || tag === 's' || tag === 'strike') next = { ...next, strike: true }
  else if (tag === 'u') next = { ...next, underline: true }
  else if (tag === 'code' || tag === 'kbd') next = { ...next, code: true }
  else if (tag === 'mark') next = { ...next, highlight: true }
  else if (tag === 'sub') next = { ...next, sub: true }
  else if (tag === 'sup') next = { ...next, sup: true }
  else if (tag === 'a') {
    const href = el.getAttribute('href') ?? ''
    if (SAFE_LINK.test(href)) next = { ...next, link: href }
  }
  for (const child of Array.from(el.childNodes)) collectInlines(child, next, out)
}

function collectInline(el: Element, base: InlineStyle = {}): DocxInline[] {
  const out: DocxInline[] = []
  for (const child of Array.from(el.childNodes)) collectInlines(child, base, out)
  return out
}

function trimInlines(inlines: DocxInline[]): void {
  while (inlines.length > 0) {
    const first = inlines[0]
    if (first.type !== 'text') break
    const trimmed = first.text.replace(/^\s+/, '')
    if (trimmed === '') {
      inlines.shift()
      continue
    }
    first.text = trimmed
    break
  }
  while (inlines.length > 0) {
    const last = inlines[inlines.length - 1]
    if (last.type !== 'text') break
    const trimmed = last.text.replace(/\s+$/, '')
    if (trimmed === '') {
      inlines.pop()
      continue
    }
    last.text = trimmed
    break
  }
}

function blockImageFromImg(el: Element): DocxImageBlock | DocxSnapshotData | null {
  const src = el.getAttribute('src') ?? ''
  const alt = el.getAttribute('alt') ?? ''
  if (RASTER_DATA_URL.test(src)) {
    const block: DocxImageBlock = { type: 'image', dataUrl: src }
    if (alt !== '') block.alt = alt
    return block
  }
  if (ANY_IMAGE_DATA_URL.test(src)) return snapshotData('raster', el.outerHTML, alt || '图片')
  return null
}

function significantChildren(el: Element): Node[] {
  return Array.from(el.childNodes).filter(
    (node) => node.nodeType === 1 || (node.nodeType === 3 && (node.nodeValue ?? '').trim() !== ''),
  )
}

function convertParagraph(el: Element, blocks: DocxBlock[], options: ConvertOptions): void {
  const significant = significantChildren(el)
  if (significant.length === 1 && significant[0].nodeType === 1) {
    const child = significant[0] as Element
    if (child.tagName.toLowerCase() === 'img') {
      const block = blockImageFromImg(child)
      if (block) {
        blocks.push(block)
        return
      }
    }
  }
  const inlines = collectInline(el, options.inlineStyle ?? {})
  if (inlines.length === 0) return
  const paragraph: Extract<DocxBlock, { type: 'paragraph' }> = { type: 'paragraph', inlines }
  if (options.paragraphStyle) paragraph.style = options.paragraphStyle
  blocks.push(paragraph)
}

function directInputCheckbox(li: Element): Element | null {
  for (const child of Array.from(li.children)) {
    if (child.tagName.toLowerCase() === 'input') {
      const type = (child.getAttribute('type') ?? '').toLowerCase()
      if (type === 'checkbox') return child
    }
  }
  return null
}

const MAX_LIST_START = 2_147_483_647

function listStart(listEl: Element): number | undefined {
  if (listEl.tagName.toLowerCase() !== 'ol') return undefined
  const attr = listEl.getAttribute('start')
  if (attr === null) return undefined
  const parsed = Number.parseInt(attr, 10)
  return Number.isFinite(parsed) && parsed >= 1 && parsed <= MAX_LIST_START ? parsed : undefined
}

function convertList(el: Element, blocks: DocxBlock[]): void {
  const ordered = el.tagName.toLowerCase() === 'ol'
  const items: DocxListItem[] = []
  const walkList = (listEl: Element, level: number): void => {
    const listOrdered = listEl.tagName.toLowerCase() === 'ol'
    const start = listStart(listEl)
    for (const li of Array.from(listEl.children)) {
      if (li.tagName.toLowerCase() !== 'li') continue
      const checkbox = directInputCheckbox(li)
      const inlines: DocxInline[] = []
      for (const child of Array.from(li.childNodes)) {
        if (child.nodeType === 1) {
          const childTag = (child as Element).tagName.toLowerCase()
          if (childTag === 'ul' || childTag === 'ol') continue
          if (childTag === 'input') continue
          if (childTag === 'p') {
            for (const grand of Array.from(child.childNodes)) collectInlines(grand, {}, inlines)
          } else {
            collectInlines(child, {}, inlines)
          }
        } else {
          collectInlines(child, {}, inlines)
        }
      }
      trimInlines(inlines)
      const item: DocxListItem = { inlines }
      if (checkbox) item.checked = checkbox.hasAttribute('checked')
      if (level > 0) {
        item.level = level
        item.ordered = listOrdered
        if (start !== undefined) item.start = start
      }
      items.push(item)
      for (const child of Array.from(li.children)) {
        const childTag = child.tagName.toLowerCase()
        if (childTag === 'ul' || childTag === 'ol') walkList(child, level + 1)
      }
    }
  }
  walkList(el, 0)
  const list: Extract<DocxBlock, { type: 'list' }> = { type: 'list', ordered, items }
  const start = listStart(el)
  if (start !== undefined) list.start = start
  blocks.push(list)
}

function tableAlign(cell: Element): DocxAlign | null {
  const attr = (cell.getAttribute('align') ?? '').toLowerCase()
  if (attr === 'left' || attr === 'center' || attr === 'right') return attr
  const style = (cell.getAttribute('style') ?? '').toLowerCase()
  const match = /text-align\s*:\s*(left|center|right)/.exec(style)
  return (match?.[1] as DocxAlign | undefined) ?? null
}

function directTableRows(table: Element): Element[] {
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

function convertTable(el: Element, blocks: DocxBlock[]): void {
  const rowsEl = directTableRows(el)
  const rows: DocxTableRow[] = []
  const aligns: (DocxAlign | null)[] = []
  let maxColumns = 0
  let alignInitialized = false
  for (const tr of rowsEl) {
    const cellsEl = Array.from(tr.children).filter((cell) => {
      const tag = cell.tagName.toLowerCase()
      return tag === 'td' || tag === 'th'
    })
    if (cellsEl.length === 0) continue
    const inThead = tr.parentElement?.tagName.toLowerCase() === 'thead'
    const allTh = cellsEl.every((cell) => cell.tagName.toLowerCase() === 'th')
    const header = inThead || allTh
    const cells = cellsEl.map((cell) => collectInline(cell))
    rows.push({ header, cells })
    if (!alignInitialized) {
      for (let index = 0; index < cellsEl.length; index += 1) {
        aligns[index] = tableAlign(cellsEl[index])
      }
      alignInitialized = true
    }
    maxColumns = Math.max(maxColumns, cells.length)
  }
  if (rows.length === 0) return
  const table: Extract<DocxBlock, { type: 'table' }> = { type: 'table', rows }
  if (aligns.slice(0, maxColumns).some((align) => align !== null)) {
    table.align = Array.from({ length: maxColumns }, (_, index) => aligns[index] ?? null)
  }
  blocks.push(table)
}

function codeColors(codeEl: Element): DocxCodeColor[] {
  const colors: DocxCodeColor[] = []
  let offset = 0
  const visit = (node: Node, inherited?: string): void => {
    if (node.nodeType === 3) {
      const value = node.nodeValue ?? ''
      const start = offset
      offset += value.length
      if (inherited && value.length > 0) {
        colors.push({ start, end: offset, color: inherited })
      }
      return
    }
    if (node.nodeType !== 1) return
    const el = node as Element
    let color = inherited
    for (const cls of Array.from(el.classList)) {
      if (cls.startsWith('hljs-')) {
        const mapped = HLJS_COLORS[cls.slice(5)]
        if (mapped) color = mapped
        break
      }
    }
    for (const child of Array.from(el.childNodes)) visit(child, color)
  }
  for (const child of Array.from(codeEl.childNodes)) visit(child, undefined)
  return colors
}

function convertPre(el: Element, blocks: DocxBlock[]): void {
  if (el.classList.contains('mermaid-error') || el.classList.contains('plantuml-error')) {
    const text = el.textContent ?? ''
    if (text !== '') {
      blocks.push({ type: 'paragraph', inlines: [{ type: 'text', text }] })
    }
    return
  }
  const codeEl = el.querySelector('code') ?? el
  const text = codeEl.textContent ?? ''
  const colors = codeColors(codeEl)
  const code: Extract<DocxBlock, { type: 'code' }> = { type: 'code', text }
  if (colors.length > 0) code.colors = colors
  blocks.push(code)
}

function convertFootnotes(el: Element, blocks: DocxBlock[]): void {
  const list = el.querySelector('ol') ?? el
  const items = Array.from(list.children).filter(
    (child) => child.tagName.toLowerCase() === 'li',
  )
  items.forEach((li, index) => {
    const inner: DocxBlock[] = []
    convertNodes(Array.from(li.childNodes), inner, { paragraphStyle: 'footnote' })
    let prefixed = false
    for (const block of inner) {
      if (block.type === 'paragraph') {
        block.style = 'footnote'
        trimInlines(block.inlines)
        if (!prefixed) {
          block.inlines.unshift({ type: 'text', text: `[${index + 1}] ` })
          prefixed = true
        }
      }
      blocks.push(block)
    }
  })
}

function convertDetails(el: Element, blocks: DocxBlock[], options: ConvertOptions): void {
  const rest: Node[] = []
  for (const child of Array.from(el.childNodes)) {
    if (child.nodeType === 1 && (child as Element).tagName.toLowerCase() === 'summary') {
      const inlines = collectInline(child as Element, { bold: true })
      if (inlines.length > 0) blocks.push({ type: 'paragraph', inlines })
    } else {
      rest.push(child)
    }
  }
  convertNodes(rest, blocks, options)
}

function convertBlockElement(el: Element, blocks: DocxBlock[], options: ConvertOptions): void {
  const tag = el.tagName.toLowerCase()
  if (/^h[1-6]$/.test(tag)) {
    const level = Number(tag.slice(1)) as 1 | 2 | 3 | 4 | 5 | 6
    blocks.push({ type: 'heading', level, inlines: collectInline(el) })
    return
  }
  if (tag === 'p') {
    convertParagraph(el, blocks, options)
    return
  }
  if (tag === 'blockquote') {
    convertNodes(Array.from(el.childNodes), blocks, { ...options, paragraphStyle: 'quote' })
    return
  }
  if (tag === 'ul' || tag === 'ol') {
    convertList(el, blocks)
    return
  }
  if (tag === 'pre') {
    convertPre(el, blocks)
    return
  }
  if (tag === 'table') {
    convertTable(el, blocks)
    return
  }
  if (tag === 'hr') {
    blocks.push({ type: 'hr' })
    return
  }
  if (tag === 'details') {
    convertDetails(el, blocks, options)
    return
  }
  if (tag === 'math' && el.getAttribute('display') === 'block') {
    blocks.push(snapshotData('mathBlock', el.outerHTML, '公式'))
    return
  }
  if (el.classList.contains('math-block')) {
    blocks.push(snapshotData('mathBlock', el.outerHTML, '公式'))
    return
  }
  if (el.classList.contains('mermaid-diagram')) {
    blocks.push(snapshotData('mermaid', el.outerHTML, 'Mermaid 图表'))
    return
  }
  if (el.classList.contains('plantuml-diagram')) {
    blocks.push(snapshotData('plantuml', el.outerHTML, 'PlantUML 图表'))
    return
  }
  if (isFootnoteSection(el)) {
    convertFootnotes(el, blocks)
    return
  }
  if (tag === 'div' || tag === 'section') {
    const hasBlockChild = Array.from(el.children).some((child) => isBlockElement(child))
    if (hasBlockChild) {
      convertNodes(Array.from(el.childNodes), blocks, options)
      return
    }
    const significant = significantChildren(el)
    if (
      significant.length === 1 &&
      significant[0].nodeType === 1 &&
      (significant[0] as Element).tagName.toLowerCase() === 'img'
    ) {
      const block = blockImageFromImg(significant[0] as Element)
      if (block) {
        blocks.push(block)
        return
      }
    }
  }
  const inlines = collectInline(el, options.inlineStyle ?? {})
  trimInlines(inlines)
  if (inlines.length > 0) {
    const paragraph: Extract<DocxBlock, { type: 'paragraph' }> = { type: 'paragraph', inlines }
    if (options.paragraphStyle) paragraph.style = options.paragraphStyle
    blocks.push(paragraph)
  }
}

function convertNodes(nodes: Node[], blocks: DocxBlock[], options: ConvertOptions): void {
  let pending: Node[] = []
  const flush = (): void => {
    if (pending.length === 0) return
    const inlines: DocxInline[] = []
    for (const node of pending) collectInlines(node, options.inlineStyle ?? {}, inlines)
    pending = []
    trimInlines(inlines)
    if (inlines.length > 0) {
      const paragraph: Extract<DocxBlock, { type: 'paragraph' }> = { type: 'paragraph', inlines }
      if (options.paragraphStyle) paragraph.style = options.paragraphStyle
      blocks.push(paragraph)
    }
  }
  for (const node of nodes) {
    if (node.nodeType === 1) {
      const el = node as Element
      if (isBlockElement(el)) {
        flush()
        convertBlockElement(el, blocks, options)
      } else if (el.tagName.toLowerCase() !== 'script' && el.tagName.toLowerCase() !== 'style') {
        pending.push(node)
      }
    } else if (node.nodeType === 3) {
      if ((node.nodeValue ?? '').trim() !== '') pending.push(node)
      else if (pending.length > 0) pending.push(node)
    }
  }
  flush()
}

export function htmlToDocxModel(bodyHtml: string): DocxModel {
  const doc = new DOMParser().parseFromString(bodyHtml, 'text/html')
  const blocks: DocxBlock[] = []
  convertNodes(Array.from(doc.body.childNodes), blocks, {})
  return { blocks }
}
