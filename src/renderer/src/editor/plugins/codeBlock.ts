import type { MilkdownPlugin } from '@milkdown/kit/ctx'
import { codeBlockSchema } from '@milkdown/kit/preset/commonmark'
import type { Node as ProseNode } from '@milkdown/kit/prose/model'
import { Plugin, PluginKey, TextSelection } from '@milkdown/kit/prose/state'
import { Decoration, DecorationSet, type EditorView } from '@milkdown/kit/prose/view'
import { $prose, $view } from '@milkdown/kit/utils'
import {
  beginDiagramRender,
  clearDiagramRender,
  createDiagramRenderState,
  finishDiagramRender,
  handleDiagramFocusChange,
  shouldScheduleDiagram,
} from '../diagramRenderState'
import { highlightCode } from '../highlightLoader'
import type { HighlightSpan } from '../highlightTokens'
import { renderMermaid } from '../mermaidLoader'
import { plantUmlSvgDataUrl, renderPlantUml } from '../plantumlLoader'

type DiagramKind = 'mermaid' | 'plantuml'

function diagramKindFor(language: unknown): DiagramKind | null {
  if (typeof language !== 'string') return null
  const normalized = language.trim().toLowerCase()
  if (normalized === 'mermaid') return 'mermaid'
  if (normalized === 'plantuml') return 'plantuml'
  return null
}

function diagramKey(kind: DiagramKind, source: string): string {
  return `${kind}\u0000${source}`
}

export type CodeBlockContext = {
  refreshers: Set<() => void>
  diagramResetters: Set<() => void>
}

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
    let diagramKind: DiagramKind | null = null
    let appliedKind: DiagramKind | null = null
    const renderState = createDiagramRenderState()
    let wasFocused = false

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

    const clearDisplay = (): void => {
      renderToken += 1
      display.classList.remove(
        'hypora-mermaid-error',
        'hypora-plantuml-error',
        'hypora-diagram-loading',
      )
      display.replaceChildren()
      renderState.inFlightKey = null
    }

    const resetDiagramState = (): void => {
      clearDiagramRender(renderState)
      clearDisplay()
    }

    // 切换标签重新挂载编辑器实例时调用：仅清除临时运行时失败键，成功/语法错误仍保持缓存。
    const resetTransientFailure = (): void => {
      handleDiagramFocusChange(renderState)
    }

    const applyLanguage = (value: unknown): boolean => {
      dom.dataset.language = typeof value === 'string' ? value : ''
      const nextKind = diagramKindFor(value)
      const changed = nextKind !== appliedKind
      appliedKind = nextKind
      diagramKind = nextKind
      dom.classList.toggle('is-mermaid', nextKind === 'mermaid')
      dom.classList.toggle('is-plantuml', nextKind === 'plantuml')
      return changed
    }
    applyLanguage(currentNode.attrs.language)

    const scheduleDiagram = (kind: DiagramKind, source: string, key: string): void => {
      const token = ++renderToken
      beginDiagramRender(renderState, key)
      if (kind === 'mermaid') {
        display.classList.remove('hypora-plantuml-error', 'hypora-diagram-loading')
        const id = `hypora-mermaid-${++renderSeq}`
        void renderMermaid(source, id).then((result) => {
          if (destroyed || token !== renderToken) return
          finishDiagramRender(renderState, key, result.ok ? 'success' : 'syntax')
          if (result.ok) {
            display.classList.remove('hypora-mermaid-error')
            display.innerHTML = result.svg
          } else {
            display.classList.add('hypora-mermaid-error')
            display.textContent = `Mermaid 渲染失败：${result.message}`
          }
        })
        return
      }
      display.classList.remove('hypora-mermaid-error', 'hypora-plantuml-error')
      display.classList.add('hypora-diagram-loading')
      display.textContent = 'PlantUML 渲染中…'
      void renderPlantUml(source).then((result) => {
        if (destroyed || token !== renderToken) return
        display.classList.remove('hypora-diagram-loading')
        if (result.ok) {
          display.classList.remove('hypora-plantuml-error')
          const img = document.createElement('img')
          img.src = plantUmlSvgDataUrl(result.svg)
          img.alt = 'PlantUML 图表'
          img.draggable = false
          display.replaceChildren(img)
          finishDiagramRender(renderState, key, 'success')
        } else {
          display.classList.add('hypora-plantuml-error')
          display.textContent = `PlantUML 渲染失败：${result.message}`
          finishDiagramRender(renderState, key, result.kind === 'syntax' ? 'syntax' : 'runtime')
        }
      })
    }

    const refresh = (): void => {
      const pos = typeof getPos === 'function' ? getPos() : undefined
      if (typeof pos !== 'number') return
      const nodeAt = view.state.doc.nodeAt(pos)
      if (!nodeAt || nodeAt.type.name !== 'code_block') return
      currentNode = nodeAt
      if (applyLanguage(nodeAt.attrs.language)) resetDiagramState()
      const selection = view.state.selection
      const focused = selection.empty
        ? selection.from > pos && selection.from < pos + nodeAt.nodeSize
        : selection.from < pos + nodeAt.nodeSize && selection.to > pos
      dom.classList.toggle('hypora-code-focused', focused)
      if (focused !== wasFocused) {
        wasFocused = focused
        handleDiagramFocusChange(renderState)
      }
      if (diagramKind === null) {
        clearDiagramRender(renderState)
        return
      }
      if (focused) return
      const text = nodeAt.textContent
      const key = diagramKey(diagramKind, text)
      if (!shouldScheduleDiagram(renderState, key)) return
      scheduleDiagram(diagramKind, text, key)
    }
    context.refreshers.add(refresh)
    context.diagramResetters.add(resetTransientFailure)
    refresh()

    const handleDisplayMouseDown = (event: MouseEvent): void => {
      if (diagramKind === null) return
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
        if (applyLanguage(updatedNode.attrs.language)) resetDiagramState()
        return true
      },
      ignoreMutation: () => true,
      destroy: () => {
        destroyed = true
        display.removeEventListener('mousedown', handleDisplayMouseDown)
        context.refreshers.delete(refresh)
        context.diagramResetters.delete(resetTransientFailure)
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
