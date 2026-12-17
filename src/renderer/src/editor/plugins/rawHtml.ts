import type { MilkdownPlugin } from '@milkdown/kit/ctx'
import { htmlSchema } from '@milkdown/kit/preset/commonmark'
import { $nodeSchema, $remark, $view } from '@milkdown/kit/utils'
import { imageDisplayFor } from '../imageDisplay'
import { parseHtmlTag, remarkRawHtml, VOID_HTML_TAGS } from '../remark/rawHtml'
import { parseSanitizedElement, sanitizeHtmlFragment } from '../../sanitizeHtml'

export const htmlBlockSchema = $nodeSchema('html_block', () => ({
  group: 'block',
  atom: true,
  attrs: {
    value: { default: '', validate: 'string' as const },
  },
  parseDOM: [
    {
      tag: 'div[data-type="html_block"]',
      getAttrs: (dom) => ({ value: (dom as HTMLElement).dataset.value ?? '' }),
    },
  ],
  toDOM: (node) => ['div', { 'data-type': 'html_block', 'data-value': node.attrs.value }],
  parseMarkdown: {
    match: ({ type }) => type === 'html_block',
    runner: (state, node, type) => {
      state.addNode(type, { value: typeof node.value === 'string' ? node.value : '' })
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === 'html_block',
    runner: (state, node) => {
      state.addNode('html_block', void 0, node.attrs.value)
    },
  },
}))

export const htmlInlineElementSchema = $nodeSchema('html_inline_element', () => ({
  inline: true,
  group: 'inline',
  content: 'inline*',
  attrs: {
    open: { default: '', validate: 'string' as const },
    close: { default: '', validate: 'string' as const },
  },
  parseDOM: [
    {
      tag: 'span[data-type="html_inline_element"]',
      getAttrs: (dom) => {
        const element = dom as HTMLElement
        return {
          open: element.dataset.open ?? '',
          close: element.dataset.close ?? '',
        }
      },
    },
  ],
  toDOM: (node) => [
    'span',
    {
      'data-type': 'html_inline_element',
      'data-open': node.attrs.open,
      'data-close': node.attrs.close,
    },
    0,
  ],
  parseMarkdown: {
    match: ({ type }) => type === 'html_inline_element',
    runner: (state, node, type) => {
      state
        .openNode(type, {
          open: typeof node.open === 'string' ? node.open : '',
          close: typeof node.close === 'string' ? node.close : '',
        })
        .next(node.children)
        .closeNode()
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === 'html_inline_element',
    runner: (state, node) => {
      state
        .openNode('html_inline_element', void 0, { open: node.attrs.open, close: node.attrs.close })
        .next(node.content)
        .closeNode()
    },
  },
}))

export const remarkRawHtmlPlugin = $remark('remarkRawHtml', () => remarkRawHtml)

export type RawHtmlViewContext = {
  getDocumentPath: () => string | null
  getPendingAssetsDir: () => string | null
  refreshers: Set<() => void>
}

function rewriteRawHtmlMedia(root: ParentNode, context: RawHtmlViewContext): void {
  for (const img of Array.from(root.querySelectorAll('img'))) {
    const src = img.getAttribute('src') ?? ''
    if (src.trim() === '' || src.startsWith('data:')) continue
    const display = imageDisplayFor(src, context.getDocumentPath(), context.getPendingAssetsDir())
    if (display.kind === 'image') {
      img.setAttribute('src', display.url)
      continue
    }
    const placeholder = document.createElement('span')
    placeholder.className = 'hypora-image-placeholder'
    placeholder.textContent = display.text
    placeholder.title = display.text
    img.replaceWith(placeholder)
  }
  for (const element of Array.from(root.querySelectorAll('video, audio, source, track'))) {
    const src = element.getAttribute('src')
    if (src === null || src.trim() === '' || src.startsWith('data:')) continue
    const display = imageDisplayFor(src, context.getDocumentPath(), context.getPendingAssetsDir())
    if (display.kind === 'image') element.setAttribute('src', display.url)
  }
  for (const video of Array.from(root.querySelectorAll('video'))) {
    const poster = video.getAttribute('poster')
    if (poster !== null && poster.trim() !== '' && !poster.startsWith('data:')) {
      const display = imageDisplayFor(poster, context.getDocumentPath(), context.getPendingAssetsDir())
      if (display.kind === 'image') video.setAttribute('poster', display.url)
      continue
    }
    if (poster === null) {
      const fallbackSrc = video.querySelector('img')?.getAttribute('src') ?? ''
      if (fallbackSrc.startsWith('hypora-file://') || fallbackSrc.startsWith('data:')) {
        video.setAttribute('poster', fallbackSrc)
      }
    }
  }
}

function renderHtmlBlock(dom: HTMLElement, raw: string, context: RawHtmlViewContext): void {
  const fragment = sanitizeHtmlFragment(raw)
  if (fragment.childNodes.length === 0) {
    dom.classList.add('hypora-html-source')
    dom.textContent = raw
    return
  }
  dom.classList.remove('hypora-html-source')
  dom.replaceChildren(fragment)
  rewriteRawHtmlMedia(dom, context)
}

function createRawInlineView(context: RawHtmlViewContext) {
  return $view(htmlSchema.node, () => (node) => {
    let currentNode = node
    const dom = document.createElement('span')
    dom.className = 'hypora-html-inline'

    const render = (raw: string): void => {
      dom.replaceChildren()
      const tag = parseHtmlTag(raw)
      const renderable =
        tag !== null &&
        (tag.selfClosing || (tag.kind === 'open' && VOID_HTML_TAGS.has(tag.name.toLowerCase())))
      if (renderable) {
        const fragment = sanitizeHtmlFragment(raw)
        if (fragment.childNodes.length > 0) {
          dom.classList.remove('hypora-html-source')
          dom.appendChild(fragment)
          rewriteRawHtmlMedia(dom, context)
          return
        }
      }
      dom.classList.add('hypora-html-source')
      dom.textContent = raw
    }

    const currentValue = (): string =>
      typeof currentNode.attrs.value === 'string' ? currentNode.attrs.value : ''
    render(currentValue())
    const refresh = (): void => render(currentValue())
    context.refreshers.add(refresh)

    return {
      dom,
      update: (updatedNode) => {
        if (updatedNode.type !== currentNode.type) return false
        const nextValue = typeof updatedNode.attrs.value === 'string' ? updatedNode.attrs.value : ''
        const changed = nextValue !== currentValue()
        currentNode = updatedNode
        if (changed) render(nextValue)
        return true
      },
      ignoreMutation: () => true,
      destroy: () => {
        context.refreshers.delete(refresh)
      },
    }
  })
}

function createHtmlBlockView(context: RawHtmlViewContext) {
  return $view(htmlBlockSchema.node, () => (node) => {
    let currentNode = node
    const dom = document.createElement('div')
    dom.className = 'hypora-html-block'
    dom.contentEditable = 'false'

    const currentValue = (): string =>
      typeof currentNode.attrs.value === 'string' ? currentNode.attrs.value : ''
    renderHtmlBlock(dom, currentValue(), context)
    const refresh = (): void => renderHtmlBlock(dom, currentValue(), context)
    context.refreshers.add(refresh)

    return {
      dom,
      update: (updatedNode) => {
        if (updatedNode.type !== currentNode.type) return false
        const nextValue = typeof updatedNode.attrs.value === 'string' ? updatedNode.attrs.value : ''
        const changed = nextValue !== currentValue()
        currentNode = updatedNode
        if (changed) renderHtmlBlock(dom, nextValue, context)
        return true
      },
      ignoreMutation: () => true,
      destroy: () => {
        context.refreshers.delete(refresh)
      },
    }
  })
}

function createHtmlInlineElementView() {
  return $view(htmlInlineElementSchema.node, () => (node) => {
    let currentNode = node
    const open = typeof node.attrs.open === 'string' ? node.attrs.open : ''
    const close = typeof node.attrs.close === 'string' ? node.attrs.close : ''
    const tag = parseHtmlTag(open)
    let element: HTMLElement | null = null
    if (tag !== null && tag.kind === 'open' && !VOID_HTML_TAGS.has(tag.name.toLowerCase())) {
      const parsed = parseSanitizedElement(open)
      if (parsed !== null && parsed.tagName.toLowerCase() === tag.name.toLowerCase()) {
        element = parsed
      }
    }

    let dom: HTMLElement
    let contentDOM: HTMLElement
    if (element !== null) {
      dom = element
      contentDOM = element
    } else {
      dom = document.createElement('span')
      dom.className = 'hypora-html-inline hypora-html-fallback'
      const before = document.createElement('span')
      before.className = 'hypora-html-source'
      before.contentEditable = 'false'
      before.textContent = open
      const inner = document.createElement('span')
      const after = document.createElement('span')
      after.className = 'hypora-html-source'
      after.contentEditable = 'false'
      after.textContent = close
      dom.append(before, inner, after)
      contentDOM = inner
    }

    return {
      dom,
      contentDOM,
      update: (updatedNode) => {
        if (updatedNode.type !== currentNode.type) return false
        if (updatedNode.attrs.open !== currentNode.attrs.open || updatedNode.attrs.close !== currentNode.attrs.close) {
          return false
        }
        currentNode = updatedNode
        return true
      },
    }
  })
}

export function createRawHtmlNodeViews(context: RawHtmlViewContext): MilkdownPlugin[] {
  return [
    createRawInlineView(context),
    createHtmlBlockView(context),
    createHtmlInlineElementView(),
  ] as unknown as MilkdownPlugin[]
}
