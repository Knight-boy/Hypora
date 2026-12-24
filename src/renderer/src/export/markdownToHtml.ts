import { sanitizeLinkHref } from '@milkdown/kit/preset/commonmark'
import rehypeStringify from 'rehype-stringify'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import remarkParse from 'remark-parse'
import remarkRehype from 'remark-rehype'
import { unified } from 'unified'
import { highlightCode } from '../editor/highlightLoader'
import type { HighlightSpan } from '../editor/highlightTokens'
import type { MermaidRenderResult } from '../editor/mermaidLoader'
import { plantUmlImageHtml } from '../editor/plantumlLoader'
import { remarkCjkFriendly } from '../editor/remark/cjkFriendly'
import { remarkDetails } from '../editor/remark/details'
import { remarkHighlight } from '../editor/remark/highlight'
import { remarkInlineHtml } from '../editor/remark/htmlTags'
import { parseHtmlTag, remarkRawHtml, VOID_HTML_TAGS } from '../editor/remark/rawHtml'
import { sanitizeHtmlString, sanitizeInlineTagPair } from '../sanitizeHtml'
import type { PlantUmlRenderResult } from '../../../shared/ipc'
import { escapeHtml } from './standaloneHtml'

export type ExportAssets = {
  resolveImage(src: string, alt: string): Promise<string | null>
  renderMermaid(source: string, id: string): Promise<MermaidRenderResult>
  renderPlantUml(source: string): Promise<PlantUmlRenderResult>
}

type MdastNode = {
  type: string
  value?: string
  lang?: string | null
  url?: string
  identifier?: string
  alt?: string | null
  title?: string | null
  children?: MdastNode[]
  [key: string]: unknown
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Handler = (state: any, node: any) => unknown



function safeClassNames(className: string): string {
  return className
    .split(/\s+/)
    .filter((part) => /^[A-Za-z0-9_-]+$/.test(part))
    .join(' ')
}

function codeToHtml(code: string, lang: string, spans: HighlightSpan[]): string {
  const sorted = [...spans]
    .filter((span) => span.start >= 0 && span.end <= code.length && span.end > span.start)
    .sort((a, b) => a.start - b.start || b.end - a.end)
  let html = ''
  let cursor = 0
  for (const span of sorted) {
    if (span.start < cursor) continue
    html += escapeHtml(code.slice(cursor, span.start))
    const content = escapeHtml(code.slice(span.start, span.end))
    const className = safeClassNames(span.className)
    html += className === '' ? content : `<span class="${className}">${content}</span>`
    cursor = span.end
  }
  html += escapeHtml(code.slice(cursor))
  const safeLang = lang.replace(/[^A-Za-z0-9_+-]/g, '')
  const languageClass = safeLang === '' ? '' : ` language-${safeLang}`
  return `<pre><code class="hljs${languageClass}">${html}</code></pre>`
}

function elementHandler(tagName: string, properties: Record<string, unknown> = {}): Handler {
  return (state, node) => ({
    type: 'element',
    tagName,
    properties,
    children: state.all(node),
  })
}

export async function renderExportBody(markdown: string, assets: ExportAssets): Promise<string> {
  const processor = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkCjkFriendly)
    .use(remarkMath)
    .use(remarkHighlight)
    .use(remarkInlineHtml)
    .use(remarkDetails)
    .use(remarkRawHtml)
  const tree = (await processor.run(processor.parse(markdown))) as MdastNode

  let katexPromise: Promise<typeof import('katex').default> | null = null
  const loadKatex = (): Promise<typeof import('katex').default> => {
    if (katexPromise === null) {
      katexPromise = import('katex').then((mod) => mod.default)
    }
    return katexPromise
  }

  let mermaidSeq = 0

  const definitions = new Map<string, string>()
  const collectDefinitions = (node: MdastNode): void => {
    if (
      node.type === 'definition' &&
      typeof node.identifier === 'string' &&
      typeof node.url === 'string'
    ) {
      definitions.set(node.identifier, node.url)
    }
    if (Array.isArray(node.children)) {
      for (const child of node.children) collectDefinitions(child)
    }
  }
  collectDefinitions(tree)

  const processRawHtml = async (raw: string): Promise<string> => {
    const clean = sanitizeHtmlString(raw)
    if (typeof document === 'undefined' || !/<img\b/i.test(clean)) return clean
    const template = document.createElement('template')
    template.innerHTML = clean
    const images = Array.from(template.content.querySelectorAll('img'))
    for (const img of images) {
      const src = img.getAttribute('src') ?? ''
      if (src.trim() === '' || src.startsWith('data:')) continue
      const alt = img.getAttribute('alt') ?? ''
      const dataUrl = await assets.resolveImage(src, alt)
      if (dataUrl !== null) {
        img.setAttribute('src', dataUrl)
        continue
      }
      const placeholder = document.createElement('span')
      placeholder.className = 'image-placeholder'
      placeholder.textContent = alt ? `${alt}（${src}）` : src
      img.replaceWith(placeholder)
    }
    return template.innerHTML
  }

  const convertNode = async (node: MdastNode): Promise<MdastNode | null> => {
    if (node.type === 'html_block') {
      const raw = typeof node.value === 'string' ? node.value : ''
      return { type: 'export_raw_html', value: await processRawHtml(raw) }
    }
    if (node.type === 'html' && typeof node.value === 'string') {
      const tag = parseHtmlTag(node.value)
      const renderable =
        tag !== null &&
        (tag.selfClosing || (tag.kind === 'open' && VOID_HTML_TAGS.has(tag.name.toLowerCase())))
      if (renderable) {
        const clean = await processRawHtml(node.value)
        if (clean.trim() !== '') return { type: 'export_raw_html', value: clean }
      }
      return null
    }
    if (node.type === 'code') {
      const lang = (node.lang ?? '').trim().toLowerCase()
      const code = typeof node.value === 'string' ? node.value : ''
      if (lang === 'mermaid') {
        const result = await assets.renderMermaid(code, `hypora-export-mermaid-${++mermaidSeq}`)
        if (result.ok) {
          return { type: 'export_raw_html', value: `<div class="mermaid-diagram">${result.svg}</div>` }
        }
        const message = `Mermaid 渲染失败：${result.message}`
        return { type: 'export_raw_html', value: `<pre class="mermaid-error">${escapeHtml(message)}</pre>` }
      }
      if (lang === 'plantuml') {
        const result = await assets.renderPlantUml(code)
        if (result.ok) {
          return {
            type: 'export_raw_html',
            value: `<div class="plantuml-diagram">${plantUmlImageHtml(result.svg)}</div>`,
          }
        }
        const message = `PlantUML 渲染失败：${result.message}`
        return {
          type: 'export_raw_html',
          value: `<pre class="plantuml-error">${escapeHtml(message)}</pre>`,
        }
      }
      const spans = await highlightCode(lang, code)
      return { type: 'export_raw_html', value: codeToHtml(code, lang, spans) }
    }
    if (node.type === 'inlineMath' || node.type === 'math') {
      const katex = await loadKatex()
      const displayMode = node.type === 'math'
      const value = typeof node.value === 'string' ? node.value : ''
      const html = katex.renderToString(value, { displayMode, output: 'mathml', throwOnError: false })
      return {
        type: 'export_raw_html',
        value: displayMode ? `<div class="math-block">${html}</div>` : `<span class="math-inline">${html}</span>`,
      }
    }
    if (node.type === 'image' || node.type === 'imageReference') {
      const src =
        node.type === 'image'
          ? typeof node.url === 'string'
            ? node.url
            : ''
          : (definitions.get(typeof node.identifier === 'string' ? node.identifier : '') ?? '')
      const alt = typeof node.alt === 'string' ? node.alt : ''
      const title = typeof node.title === 'string' ? node.title : ''
      const dataUrl = src === '' ? null : await assets.resolveImage(src, alt)
      return {
        type: 'export_image',
        src: dataUrl,
        alt,
        title,
        placeholder: alt ? `${alt}（${src}）` : src,
      }
    }
    return null
  }

  const transformChildren = async (node: MdastNode): Promise<void> => {
    if (!Array.isArray(node.children)) return
    const next: MdastNode[] = []
    for (const child of node.children) {
      const replacement = await convertNode(child)
      if (replacement !== null) {
        next.push(replacement)
      } else {
        await transformChildren(child)
        next.push(child)
      }
    }
    node.children = next
  }
  await transformChildren(tree)

  const sanitizeLinks = (node: MdastNode): void => {
    if ((node.type === 'link' || node.type === 'definition') && typeof node.url === 'string') {
      node.url = sanitizeLinkHref(node.url)
    }
    if (Array.isArray(node.children)) {
      for (const child of node.children) sanitizeLinks(child)
    }
  }
  sanitizeLinks(tree)

  const handlers: Record<string, Handler> = {
    export_raw_html: (_state, node) => ({ type: 'raw', value: String(node.value ?? '') }),
    export_image: (_state, node) => {
      if (typeof node.src === 'string' && node.src !== '') {
        const properties: Record<string, unknown> = { src: node.src, alt: typeof node.alt === 'string' ? node.alt : '' }
        if (typeof node.title === 'string' && node.title !== '') properties.title = node.title
        return { type: 'element', tagName: 'img', properties, children: [] }
      }
      return {
        type: 'element',
        tagName: 'span',
        properties: { className: ['image-placeholder'] },
        children: [{ type: 'text', value: String(node.placeholder ?? '') }],
      }
    },
    highlight: (state, node) => ({
      type: 'element',
      tagName: 'mark',
      properties: { className: ['hypora-highlight'] },
      children: state.all(node),
    }),
    html_u: elementHandler('u'),
    html_sub: elementHandler('sub'),
    html_sup: elementHandler('sup'),
    html_kbd: elementHandler('kbd'),
    html_mark: elementHandler('mark', { className: ['hypora-html-mark'] }),
    html_br: () => ({ type: 'element', tagName: 'br', properties: {}, children: [] }),
    html_summary: elementHandler('summary'),
    html_details: elementHandler('details', { open: true }),
    html_block: (_state, node) => ({
      type: 'raw',
      value: typeof node.value === 'string' ? sanitizeHtmlString(node.value) : '',
    }),
    html_inline_element: (state, node) => {
      const open = typeof node.open === 'string' ? node.open : ''
      const close = typeof node.close === 'string' ? node.close : ''
      const pair = sanitizeInlineTagPair(open, close)
      const children = state.all(node)
      const result: unknown[] = []
      if (pair.open !== '') result.push({ type: 'raw', value: pair.open })
      result.push(...children)
      if (pair.close !== '') result.push({ type: 'raw', value: pair.close })
      return result
    },
    html: (_state, node) => {
      const value = typeof node.value === 'string' ? node.value : ''
      if (/^\s*<\s*\/?\s*(script|style)\b/i.test(value)) return { type: 'text', value: '' }
      return { type: 'text', value }
    },
  }

  const html = unified()
    .use(remarkRehype, { allowDangerousHtml: true, handlers: handlers as never })
    .use(rehypeStringify, { allowDangerousHtml: true })
  const hast = await html.run(tree as never)
  return html.stringify(hast as never)
}
