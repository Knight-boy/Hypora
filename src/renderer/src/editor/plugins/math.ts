import type { MilkdownPlugin } from '@milkdown/kit/ctx'
import { InputRule } from '@milkdown/kit/prose/inputrules'
import { Fragment, Slice, type Node as ProseNode } from '@milkdown/kit/prose/model'
import { NodeSelection, Plugin, TextSelection, type EditorState, type Transaction } from '@milkdown/kit/prose/state'
import { $inputRule, $nodeSchema, $prose, $remark, $view } from '@milkdown/kit/utils'
import remarkMath from 'remark-math'
import { renderMathHtml } from '../mathLoader'
import { parseMathPaste } from './mathDelimiters'

export const remarkMathPlugin = $remark('remarkMath', () => remarkMath)

const valueAttr = {
  value: { default: '', validate: 'string' as const },
}

export const mathInlineSchema = $nodeSchema('math_inline', () => ({
  inline: true,
  group: 'inline',
  atom: true,
  attrs: valueAttr,
  parseDOM: [
    {
      tag: 'span[data-type="math_inline"]',
      getAttrs: (dom) => ({ value: (dom as HTMLElement).dataset.value ?? '' }),
    },
  ],
  toDOM: (node) => ['span', { 'data-type': 'math_inline', 'data-value': node.attrs.value }],
  parseMarkdown: {
    match: ({ type }) => type === 'inlineMath',
    runner: (state, node, type) => {
      state.addNode(type, { value: node.value })
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === 'math_inline',
    runner: (state, node) => {
      state.addNode('inlineMath', void 0, node.attrs.value)
    },
  },
}))

export const mathBlockSchema = $nodeSchema('math_block', () => ({
  group: 'block',
  atom: true,
  attrs: valueAttr,
  parseDOM: [
    {
      tag: 'div[data-type="math_block"]',
      getAttrs: (dom) => ({ value: (dom as HTMLElement).dataset.value ?? '' }),
    },
  ],
  toDOM: (node) => ['div', { 'data-type': 'math_block', 'data-value': node.attrs.value }],
  parseMarkdown: {
    match: ({ type }) => type === 'math',
    runner: (state, node, type) => {
      state.addNode(type, { value: node.value })
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === 'math_block',
    runner: (state, node) => {
      state.addNode('math', void 0, node.attrs.value)
    },
  },
}))

export const mathInlineInputRule = $inputRule(
  (ctx) =>
    new InputRule(/(?<![\\$])\$(?!\$)([^$\n]+)\$$/, (state, match, start, end) => {
      const $start = state.doc.resolve(start)
      if ($start.parent.type.spec.code) return null
      const inlineCode = state.schema.marks.inlineCode
      if (inlineCode && state.doc.rangeHasMark(start, end, inlineCode)) return null
      const value = match[1].trim()
      if (!value) return null
      const node = mathInlineSchema.type(ctx).create({ value })
      return state.tr.replaceWith(start, end, node)
    }),
)

function selectAfterBlock(tr: Transaction, state: EditorState, blockEnd: number): void {
  if (blockEnd >= tr.doc.content.size) {
    const paragraphType = state.schema.nodes.paragraph
    if (paragraphType) {
      tr.insert(blockEnd, paragraphType.create())
      tr.setSelection(TextSelection.create(tr.doc, blockEnd + 1))
      return
    }
  }
  tr.setSelection(TextSelection.near(tr.doc.resolve(blockEnd)))
}

export const latexInlineInputRule = $inputRule(
  (ctx) =>
    new InputRule(/(?<!\\)\\\((.+?)\\\)$/, (state, match, start, end) => {
      const $start = state.doc.resolve(start)
      if ($start.parent.type.spec.code) return null
      const inlineCode = state.schema.marks.inlineCode
      if (inlineCode && state.doc.rangeHasMark(start, end, inlineCode)) return null
      const value = match[1].trim()
      if (!value) return null
      const node = mathInlineSchema.type(ctx).create({ value })
      return state.tr.replaceWith(start, end, node)
    }),
)

export const mathBlockInputRule = $inputRule(
  (ctx) =>
    new InputRule(/^\$\$([^$\n]+)\$\$$/, (state, match, start) => {
      const $start = state.doc.resolve(start)
      if ($start.parent.type.name !== 'paragraph' || $start.parentOffset !== 0) return null
      const value = match[1].trim()
      if (!value) return null
      const paragraphStart = $start.before()
      const paragraphEnd = $start.after()
      const node = mathBlockSchema.type(ctx).create({ value })
      const tr = state.tr.replaceWith(paragraphStart, paragraphEnd, node)
      selectAfterBlock(tr, state, paragraphStart + node.nodeSize)
      return tr
    }),
)

export const latexBlockInputRule = $inputRule(
  (ctx) =>
    new InputRule(/^\\\[(.+?)\\\]$/, (state, match, start) => {
      const $start = state.doc.resolve(start)
      if ($start.parent.type.name !== 'paragraph' || $start.parentOffset !== 0) return null
      const value = match[1].trim()
      if (!value) return null
      const paragraphStart = $start.before()
      const paragraphEnd = $start.after()
      const node = mathBlockSchema.type(ctx).create({ value })
      const tr = state.tr.replaceWith(paragraphStart, paragraphEnd, node)
      selectAfterBlock(tr, state, paragraphStart + node.nodeSize)
      return tr
    }),
)

function previousDelimitedBlockRange(
  doc: ProseNode,
  paragraphStart: number,
  opener: string,
  closer: string,
): { from: number; to: number; value: string } | null {
  let offset = 0
  let currentIndex = -1
  for (let i = 0; i < doc.childCount; i += 1) {
    if (offset === paragraphStart) {
      currentIndex = i
      break
    }
    offset += doc.child(i).nodeSize
  }
  if (currentIndex <= 0) return null
  const current = doc.child(currentIndex)
  if (current.type.name !== 'paragraph') return null
  const isPlainCurrent =
    current.childCount === 0 || (current.childCount === 1 && Boolean(current.firstChild?.isText))
  // 输入规则触发时，最后一个字符还不在文档里；当前段落只包含分隔符的前缀。
  if (!isPlainCurrent || !closer.startsWith(current.textContent) || current.textContent.length >= closer.length) {
    return null
  }

  const lines: string[] = []
  for (let j = currentIndex - 1; j >= 0; j -= 1) {
    const sibling = doc.child(j)
    if (sibling.type.name !== 'paragraph') return null
    const isPlainText = sibling.childCount === 0 || (sibling.childCount === 1 && Boolean(sibling.firstChild?.isText))
    if (!isPlainText) return null
    const text = sibling.textContent
    if (text === opener) {
      let from = 0
      for (let k = 0; k < j; k += 1) from += doc.child(k).nodeSize
      const value = lines.join('\n').trim()
      if (value === '') return null
      return { from, to: paragraphStart + current.nodeSize, value }
    }
    lines.unshift(text)
  }
  return null
}

export const mathBlockCloseInputRule = $inputRule(
  (ctx) =>
    new InputRule(/^\$\$$/, (state, _match, start) => {
      const $start = state.doc.resolve(start)
      if ($start.parent.type.name !== 'paragraph' || $start.parentOffset !== 0) return null
      const range = previousDelimitedBlockRange(state.doc, $start.before(), '$$', '$$')
      if (!range) return null
      const node = mathBlockSchema.type(ctx).create({ value: range.value })
      const tr = state.tr.replaceWith(range.from, range.to, node)
      selectAfterBlock(tr, state, range.from + node.nodeSize)
      return tr
    }),
)

export const latexBlockCloseInputRule = $inputRule(
  (ctx) =>
    new InputRule(/^\\\]$/, (state, _match, start) => {
      const $start = state.doc.resolve(start)
      if ($start.parent.type.name !== 'paragraph' || $start.parentOffset !== 0) return null
      const range = previousDelimitedBlockRange(state.doc, $start.before(), '\\[', '\\]')
      if (!range) return null
      const node = mathBlockSchema.type(ctx).create({ value: range.value })
      const tr = state.tr.replaceWith(range.from, range.to, node)
      selectAfterBlock(tr, state, range.from + node.nodeSize)
      return tr
    }),
)

export const mathPastePlugin = $prose(
  () =>
    new Plugin({
      props: {
        handlePaste(view, event) {
          const target = event.target as HTMLElement | null
          if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return false
          const text = event.clipboardData?.getData('text/plain') ?? ''
          if (!text) return false
          const { selection, schema } = view.state
          if (selection.$from.parent.type.spec.code) return false
          if (selection.$from.marks().some((mark) => mark.type.name === 'inlineCode')) return false
          const parsed = parseMathPaste(text)
          if (!parsed.hasMath) return false
          const inlineType = schema.nodes.math_inline
          const blockType = schema.nodes.math_block
          const paragraphType = schema.nodes.paragraph
          if (!inlineType || !blockType || !paragraphType) return false

          const nodes: ProseNode[] = []
          for (const block of parsed.blocks) {
            if (block.type === 'math_block') {
              nodes.push(blockType.create({ value: block.value }))
              continue
            }
            const children: ProseNode[] = []
            for (const token of block.tokens) {
              if (token.type === 'text') {
                if (token.value !== '') children.push(schema.text(token.value))
              } else {
                children.push(inlineType.create({ value: token.value }))
              }
            }
            nodes.push(paragraphType.create(null, children))
          }
          if (nodes.length === 0) return false
          const slice = Slice.maxOpen(Fragment.fromArray(nodes))
          const tr = view.state.tr.replaceSelection(slice).scrollIntoView()
          view.dispatch(tr)
          event.preventDefault()
          return true
        },
      },
    }),
)

function createInlineMathView() {
  return $view(mathInlineSchema.node, () => (node, view, getPos) => {
    let currentNode = node
    let destroyed = false
    let renderToken = 0
    let editing = false
    let finished = false
    let input: HTMLInputElement | null = null

    const dom = document.createElement('span')
    dom.className = 'hypora-math-inline'
    dom.contentEditable = 'false'
    const renderHost = document.createElement('span')
    renderHost.className = 'hypora-math-render'
    dom.appendChild(renderHost)

    const render = (value: string): void => {
      const token = ++renderToken
      void renderMathHtml(value, false).then((html) => {
        if (destroyed || token !== renderToken || editing) return
        renderHost.innerHTML = html
      })
    }

    const stop = (event: Event): void => event.stopPropagation()

    const cleanupInput = (): void => {
      if (input) {
        input.remove()
        input = null
      }
    }

    const finish = (): void => {
      if (!editing || finished) return
      finished = true
      const next = input ? input.value : currentNode.attrs.value
      const previousValue = currentNode.attrs.value
      cleanupInput()
      editing = false
      renderHost.style.display = ''
      if (next !== previousValue) {
        const pos = typeof getPos === 'function' ? getPos() : undefined
        if (typeof pos === 'number') {
          const tr = view.state.tr.setNodeMarkup(pos, undefined, { ...currentNode.attrs, value: next })
          tr.setSelection(TextSelection.near(tr.doc.resolve(pos + currentNode.nodeSize)))
          view.dispatch(tr)
        }
      } else {
        render(previousValue)
      }
      view.focus()
    }

    const cancel = (): void => {
      if (!editing || finished) return
      finished = true
      cleanupInput()
      editing = false
      renderHost.style.display = ''
      render(currentNode.attrs.value)
      view.focus()
    }

    const beginEditing = (): void => {
      if (editing) return
      editing = true
      finished = false
      renderToken += 1
      renderHost.style.display = 'none'
      const el = document.createElement('input')
      el.type = 'text'
      el.className = 'hypora-math-input'
      el.value = typeof currentNode.attrs.value === 'string' ? currentNode.attrs.value : ''
      input = el
      el.addEventListener('keydown', (event) => {
        event.stopPropagation()
        if (event.isComposing) return
        if (event.key === 'Enter') {
          event.preventDefault()
          finish()
        } else if (event.key === 'Escape') {
          event.preventDefault()
          cancel()
        }
      })
      el.addEventListener('mousedown', stop)
      el.addEventListener('click', stop)
      el.addEventListener('blur', () => {
        finish()
      })
      dom.appendChild(el)
      el.focus()
      el.select()
    }

    const activate = (event: MouseEvent): void => {
      if (editing) return
      event.preventDefault()
      event.stopPropagation()
      const pos = typeof getPos === 'function' ? getPos() : undefined
      if (typeof pos === 'number') {
        const tr = view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos))
        view.dispatch(tr)
      }
      beginEditing()
    }
    dom.addEventListener('mousedown', activate)

    render(typeof currentNode.attrs.value === 'string' ? currentNode.attrs.value : '')

    return {
      dom,
      deselectNode: () => {
        if (editing) finish()
      },
      update: (updatedNode) => {
        if (updatedNode.type !== currentNode.type) return false
        currentNode = updatedNode
        if (!editing) {
          render(typeof currentNode.attrs.value === 'string' ? currentNode.attrs.value : '')
        }
        return true
      },
      ignoreMutation: () => true,
      destroy: () => {
        destroyed = true
        dom.removeEventListener('mousedown', activate)
        cleanupInput()
      },
    }
  })
}

function createBlockMathView() {
  return $view(mathBlockSchema.node, () => (node, view, getPos) => {
    let currentNode = node
    let destroyed = false
    let renderToken = 0
    let editing = false
    let finished = false
    let textarea: HTMLTextAreaElement | null = null

    const dom = document.createElement('div')
    dom.className = 'hypora-math-block'
    dom.contentEditable = 'false'
    const renderHost = document.createElement('div')
    renderHost.className = 'hypora-math-render'
    dom.appendChild(renderHost)

    const render = (value: string): void => {
      const token = ++renderToken
      void renderMathHtml(value, true).then((html) => {
        if (destroyed || token !== renderToken || editing) return
        renderHost.innerHTML = html
      })
    }

    const stop = (event: Event): void => event.stopPropagation()

    const cleanupTextarea = (): void => {
      if (textarea) {
        textarea.remove()
        textarea = null
      }
    }

    const finish = (): void => {
      if (!editing || finished) return
      finished = true
      const next = textarea ? textarea.value : currentNode.attrs.value
      const previousValue = currentNode.attrs.value
      cleanupTextarea()
      editing = false
      renderHost.style.display = ''
      if (next !== previousValue) {
        const pos = typeof getPos === 'function' ? getPos() : undefined
        if (typeof pos === 'number') {
          const tr = view.state.tr.setNodeMarkup(pos, undefined, { ...currentNode.attrs, value: next })
          tr.setSelection(TextSelection.near(tr.doc.resolve(pos + currentNode.nodeSize)))
          view.dispatch(tr)
        }
      } else {
        render(previousValue)
      }
      view.focus()
    }

    const cancel = (): void => {
      if (!editing || finished) return
      finished = true
      cleanupTextarea()
      editing = false
      renderHost.style.display = ''
      render(currentNode.attrs.value)
      view.focus()
    }

    const beginEditing = (): void => {
      if (editing) return
      editing = true
      finished = false
      renderToken += 1
      renderHost.style.display = 'none'
      const el = document.createElement('textarea')
      el.className = 'hypora-math-textarea'
      el.value = typeof currentNode.attrs.value === 'string' ? currentNode.attrs.value : ''
      textarea = el
      el.addEventListener('keydown', (event) => {
        event.stopPropagation()
        if (event.isComposing) return
        if (event.key === 'Escape') {
          event.preventDefault()
          cancel()
        } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
          event.preventDefault()
          finish()
        }
      })
      el.addEventListener('mousedown', stop)
      el.addEventListener('click', stop)
      el.addEventListener('blur', () => {
        finish()
      })
      dom.appendChild(el)
      el.focus()
      el.select()
    }

    const activate = (event: MouseEvent): void => {
      if (editing) return
      event.preventDefault()
      event.stopPropagation()
      const pos = typeof getPos === 'function' ? getPos() : undefined
      if (typeof pos === 'number') {
        const tr = view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos))
        view.dispatch(tr)
      }
      beginEditing()
    }
    dom.addEventListener('mousedown', activate)

    render(typeof currentNode.attrs.value === 'string' ? currentNode.attrs.value : '')

    return {
      dom,
      deselectNode: () => {
        if (editing) finish()
      },
      update: (updatedNode) => {
        if (updatedNode.type !== currentNode.type) return false
        currentNode = updatedNode
        if (!editing) {
          render(typeof currentNode.attrs.value === 'string' ? currentNode.attrs.value : '')
        }
        return true
      },
      ignoreMutation: () => true,
      destroy: () => {
        destroyed = true
        dom.removeEventListener('mousedown', activate)
        cleanupTextarea()
      },
    }
  })
}

export function createMathNodeViews(): MilkdownPlugin[] {
  return [createInlineMathView(), createBlockMathView()] as unknown as MilkdownPlugin[]
}
