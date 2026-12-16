import type { MilkdownPlugin } from '@milkdown/kit/ctx'
import { codeBlockSchema } from '@milkdown/kit/preset/commonmark'
import type { Node as ProseNode } from '@milkdown/kit/prose/model'
import { Plugin, PluginKey, TextSelection } from '@milkdown/kit/prose/state'
import { Decoration, DecorationSet, type EditorView } from '@milkdown/kit/prose/view'
import { $prose, $view } from '@milkdown/kit/utils'
import { highlightCode } from '../highlightLoader'
import type { HighlightSpan } from '../highlightTokens'
import { renderMermaid } from '../mermaidLoader'

export type CodeBlockContext = { refreshers: Set<() => void> }

const codeHighlightKey = new PluginKey<DecorationSet>('hypora-code-highlight')
const codeRefreshKey = new PluginKey('hypora-code-refresh')

const spansCache = new Map<string, HighlightSpan[]>()
const pending = new Set<string>()
const views = new Set<EditorView>()
let renderSeq = 0

function cacheKey(language: string, code: string): string {
  return `${language}\u0000${code}`
}

function buildCodeDecorations(doc: ProseNode): DecorationSet {
  const decorations: Decoration[] = []
  doc.descendants((node, pos) => {
    if (node.type.name !== 'code_block') return true
    const code = node.textContent
    if (code === '') return true
    const language = typeof node.attrs.language === 'string' ? node.attrs.language : ''
    const key = cacheKey(language, code)
    const spans = spansCache.get(key)
    if (spans) {
      for (const span of spans) {
        if (span.end <= span.start) continue
        decorations.push(
          Decoration.inline(pos + 1 + span.start, pos + 1 + span.end, { class: span.className }),
        )
      }
    } else if (!pending.has(key)) {
      pending.add(key)
      void highlightCode(language, code).then((result) => {
        pending.delete(key)
        spansCache.set(key, result)
        for (const view of views) {
          try {
            view.dispatch(view.state.tr.setMeta(codeHighlightKey, 'refresh'))
          } catch {
            // 视图已销毁
          }
        }
      })
    }
    return true
  })
  return DecorationSet.create(doc, decorations)
}

export function createCodeBlockPlugins(context: CodeBlockContext): MilkdownPlugin[] {
  const nodeViewPlugin = $view(codeBlockSchema.node, () => (node, view, getPos) => {
    let currentNode = node
    let destroyed = false
    let renderToken = 0
    let lastSource: string | null = null
    let isMermaid = false

    const dom = document.createElement('div')
    dom.className = 'hypora-code-block'
    const pre = document.createElement('pre')
    pre.className = 'hypora-code-source'
    const code = document.createElement('code')
    pre.appendChild(code)
    const display = document.createElement('div')
    display.className = 'hypora-code-display'
    display.contentEditable = 'false'
    dom.appendChild(pre)
    dom.appendChild(display)

    const applyLanguage = (value: unknown): void => {
      dom.dataset.language = typeof value === 'string' ? value : ''
      isMermaid = typeof value === 'string' && value.trim().toLowerCase() === 'mermaid'
      dom.classList.toggle('is-mermaid', isMermaid)
    }
    applyLanguage(currentNode.attrs.language)

    const scheduleMermaid = (source: string): void => {
      if (!isMermaid) {
        renderToken += 1
        display.classList.remove('hypora-mermaid-error')
        display.replaceChildren()
        return
      }
      const token = ++renderToken
      const id = `hypora-mermaid-${++renderSeq}`
      void renderMermaid(source, id).then((result) => {
        if (destroyed || token !== renderToken) return
        if (result.ok) {
          display.classList.remove('hypora-mermaid-error')
          display.innerHTML = result.svg
        } else {
          display.classList.add('hypora-mermaid-error')
          display.textContent = `Mermaid 渲染失败：${result.message}`
        }
      })
    }

    const refresh = (): void => {
      const pos = typeof getPos === 'function' ? getPos() : undefined
      if (typeof pos !== 'number') return
      const nodeAt = view.state.doc.nodeAt(pos)
      if (!nodeAt || nodeAt.type.name !== 'code_block') return
      currentNode = nodeAt
      applyLanguage(nodeAt.attrs.language)
      const selection = view.state.selection
      const focused = selection.empty
        ? selection.from > pos && selection.from < pos + nodeAt.nodeSize
        : selection.from < pos + nodeAt.nodeSize && selection.to > pos
      dom.classList.toggle('hypora-code-focused', focused)
      const text = nodeAt.textContent
      if (isMermaid) {
        if (!focused && text !== lastSource) {
          lastSource = text
          scheduleMermaid(text)
        }
      } else if (lastSource !== null) {
        lastSource = null
        scheduleMermaid('')
      }
    }
    context.refreshers.add(refresh)
    refresh()

    const handleDisplayMouseDown = (event: MouseEvent): void => {
      if (!isMermaid) return
      event.preventDefault()
      event.stopPropagation()
      const pos = typeof getPos === 'function' ? getPos() : undefined
      if (typeof pos !== 'number') return
      const tr = view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(pos + 1))).scrollIntoView()
      view.dispatch(tr)
      view.focus()
    }
    display.addEventListener('mousedown', handleDisplayMouseDown)

    return {
      dom,
      contentDOM: code,
      update: (updatedNode) => {
        if (updatedNode.type !== currentNode.type) return false
        currentNode = updatedNode
        applyLanguage(updatedNode.attrs.language)
        return true
      },
      ignoreMutation: () => true,
      destroy: () => {
        destroyed = true
        display.removeEventListener('mousedown', handleDisplayMouseDown)
        context.refreshers.delete(refresh)
      },
    }
  })

  const highlightPlugin = $prose(
    () =>
      new Plugin<DecorationSet>({
        key: codeHighlightKey,
        state: {
          init: (_config, state) => buildCodeDecorations(state.doc),
          apply: (tr, prev, _old, newState) => {
            if (!tr.docChanged && !tr.getMeta(codeHighlightKey)) return prev
            return buildCodeDecorations(newState.doc)
          },
        },
        props: {
          decorations: (state) => codeHighlightKey.getState(state),
        },
        view: (editorView) => {
          views.add(editorView)
          return {
            destroy: () => {
              views.delete(editorView)
            },
          }
        },
      }),
  )

  const refreshPlugin = $prose(
    () =>
      new Plugin({
        key: codeRefreshKey,
        view: () => ({
          update: () => {
            for (const refresh of context.refreshers) refresh()
          },
        }),
      }),
  )

  return [nodeViewPlugin, highlightPlugin, refreshPlugin] as unknown as MilkdownPlugin[]
}
