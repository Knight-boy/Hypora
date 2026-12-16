import type { Processor } from 'unified'

type MdastNode = {
  type: string
  value?: string
  children?: MdastNode[]
  open?: unknown
  close?: unknown
}

export const VOID_HTML_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
])

const BLOCK_HTML_TAGS = new Set([
  'address',
  'article',
  'aside',
  'audio',
  'blockquote',
  'canvas',
  'center',
  'details',
  'dialog',
  'div',
  'dl',
  'fieldset',
  'figcaption',
  'figure',
  'footer',
  'form',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hgroup',
  'hr',
  'iframe',
  'link',
  'main',
  'menu',
  'meta',
  'nav',
  'noscript',
  'ol',
  'p',
  'pre',
  'script',
  'section',
  'style',
  'summary',
  'table',
  'tbody',
  'td',
  'template',
  'tfoot',
  'th',
  'thead',
  'tr',
  'ul',
  'video',
])

const BLOCK_CONTAINER_TYPES = new Set([
  'root',
  'blockquote',
  'list',
  'listItem',
  'footnoteDefinition',
  'table',
  'tableRow',
  'html_details',
])

export type ParsedHtmlTag = { name: string; kind: 'open' | 'close'; selfClosing: boolean }

export function parseHtmlTag(value: string): ParsedHtmlTag | null {
  const trimmed = value.trim()
  if (!trimmed.startsWith('<') || !trimmed.endsWith('>')) return null
  const closeMatch = /^<\/([A-Za-z][A-Za-z0-9-]*)\s*>$/.exec(trimmed)
  if (closeMatch) return { name: closeMatch[1], kind: 'close', selfClosing: false }
  if (/^<[!?]/.test(trimmed)) return null
  const nameMatch = /^<([A-Za-z][A-Za-z0-9-]*)/.exec(trimmed)
  if (!nameMatch) return null
  if (trimmed.length <= nameMatch[0].length) return null
  let quote: string | null = null
  for (let i = 1; i < trimmed.length - 1; i += 1) {
    const ch = trimmed[i]
    if (quote !== null) {
      if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (ch === '<' || ch === '>') return null
  }
  if (quote !== null) return null
  const inner = trimmed.slice(nameMatch[0].length, -1).trimEnd()
  return { name: nameMatch[1], kind: 'open', selfClosing: inner.endsWith('/') }
}

function isBlockHtmlValue(value: string): boolean {
  const trimmed = value.trim()
  if (trimmed === '') return false
  if (trimmed.includes('\n')) return true
  const match = /^<([A-Za-z][A-Za-z0-9-]*)/.exec(trimmed)
  if (!match) return false
  return BLOCK_HTML_TAGS.has(match[1].toLowerCase())
}

function isBlockHtmlParagraph(node: MdastNode): boolean {
  if (node.children?.length !== 1) return false
  const only = node.children[0]
  return only.type === 'html' && typeof only.value === 'string' && isBlockHtmlValue(only.value)
}

function findMatchingClose(children: MdastNode[], start: number, tagName: string): number {
  let depth = 0
  for (let index = start + 1; index < children.length; index += 1) {
    const node = children[index]
    if (node.type !== 'html' || typeof node.value !== 'string') continue
    const tag = parseHtmlTag(node.value)
    if (tag === null || tag.name.toLowerCase() !== tagName) continue
    if (tag.kind === 'close') {
      if (depth === 0) return index
      depth -= 1
    } else if (!tag.selfClosing && !VOID_HTML_TAGS.has(tagName)) {
      depth += 1
    }
  }
  return -1
}

function transformInlineChildren(children: MdastNode[]): MdastNode[] {
  const result: MdastNode[] = []
  let index = 0
  while (index < children.length) {
    const child = children[index]
    if (child.type === 'html' && typeof child.value === 'string') {
      const tag = parseHtmlTag(child.value)
      const tagName = tag?.name.toLowerCase() ?? ''
      if (
        tag !== null &&
        tag.kind === 'open' &&
        !tag.selfClosing &&
        !VOID_HTML_TAGS.has(tagName)
      ) {
        const closeIndex = findMatchingClose(children, index, tagName)
        if (closeIndex !== -1) {
          result.push({
            type: 'html_inline_element',
            open: child.value,
            close: children[closeIndex].value,
            children: transformInlineChildren(children.slice(index + 1, closeIndex)),
          })
          index = closeIndex + 1
          continue
        }
      }
      result.push(child)
      index += 1
      continue
    }
    if (Array.isArray(child.children)) {
      child.children = transformInlineChildren(child.children)
    }
    result.push(child)
    index += 1
  }
  return result
}

function transformInlineNode(node: MdastNode): void {
  if (!Array.isArray(node.children)) return
  node.children = transformInlineChildren(node.children)
}

function transformBlockNode(node: MdastNode): void {
  if (!Array.isArray(node.children)) return
  const result: MdastNode[] = []
  for (const child of node.children) {
    if (child.type === 'html' && typeof child.value === 'string') {
      result.push({ type: 'html_block', value: child.value })
      continue
    }
    if (child.type === 'paragraph') {
      if (isBlockHtmlParagraph(child)) {
        result.push({ type: 'html_block', value: child.children?.[0]?.value ?? '' })
      } else {
        transformInlineNode(child)
        result.push(child)
      }
      continue
    }
    if (BLOCK_CONTAINER_TYPES.has(child.type)) {
      transformBlockNode(child)
      result.push(child)
      continue
    }
    if (Array.isArray(child.children)) {
      transformInlineNode(child)
    }
    result.push(child)
  }
  node.children = result
}

export function transformRawHtml(tree: MdastNode): void {
  transformBlockNode(tree)
}

type ToMarkdownTracker = {
  move(value: string): string
  current(): Record<string, unknown>
}

type ToMarkdownState = {
  createTracker(info: unknown): ToMarkdownTracker
  enter(name: string): () => void
  containerPhrasing(node: unknown, info: unknown): string
}

function handleInlineElement(node: MdastNode, _parent: unknown, state: ToMarkdownState, info: unknown): string {
  const tracker = state.createTracker(info)
  const exit = state.enter('html_inline_element')
  const open = typeof node.open === 'string' ? node.open : ''
  const close = typeof node.close === 'string' ? node.close : ''
  const safeNode = Array.isArray(node.children) ? node : { ...node, children: [] }
  let value = tracker.move(open)
  value += state.containerPhrasing(safeNode, { ...tracker.current(), before: value, after: close })
  value += tracker.move(close)
  exit()
  return value
}

export function remarkRawHtml(this: Processor): (tree: MdastNode) => void {
  const data = this.data() as { toMarkdownExtensions?: unknown[] }
  data.toMarkdownExtensions ??= []
  data.toMarkdownExtensions.push({
    handlers: {
      html_block: (node: MdastNode): string => (typeof node.value === 'string' ? node.value : ''),
      html_inline_element: handleInlineElement,
    },
  })
  return transformRawHtml
}
