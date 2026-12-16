import type { MilkdownPlugin } from '@milkdown/kit/ctx'
import { footnoteReferenceSchema } from '@milkdown/kit/preset/gfm'
import type { Node as ProseNode } from '@milkdown/kit/prose/model'
import { Plugin, PluginKey } from '@milkdown/kit/prose/state'
import { $prose, $view } from '@milkdown/kit/utils'
import { numberFootnotes } from './footnoteNumbering'

export type FootnoteContext = { refreshers: Set<() => void> }

export type FootnoteIndex = {
  numbers: Map<string, number>
  titles: Map<string, string>
}

export function buildFootnoteIndex(doc: ProseNode): FootnoteIndex {
  const labels: string[] = []
  const titles = new Map<string, string>()
  doc.descendants((node) => {
    if (node.type.name === 'footnote_reference') {
      const label = node.attrs.label
      if (typeof label === 'string') labels.push(label)
    } else if (node.type.name === 'footnote_definition') {
      const label = node.attrs.label
      if (typeof label === 'string') {
        titles.set(label, node.textContent.replace(/\s+/g, ' ').trim())
      }
    }
  })
  return { numbers: numberFootnotes(labels), titles }
}

const refreshKey = new PluginKey('hypora-footnote-refresh')

export function createFootnotePlugins(context: FootnoteContext): MilkdownPlugin[] {
  const viewPlugin = $view(
    footnoteReferenceSchema.node,
    () => (node, view) => {
      let currentNode = node
      const dom = document.createElement('sup')
      dom.className = 'hypora-footnote-ref'
      dom.contentEditable = 'false'

      const render = (): void => {
        const label = typeof currentNode.attrs.label === 'string' ? currentNode.attrs.label : ''
        const index = buildFootnoteIndex(view.state.doc)
        dom.textContent = String(index.numbers.get(label) ?? '?')
        dom.title = index.titles.get(label) ?? ''
        dom.dataset.label = label
      }

      render()
      context.refreshers.add(render)

      return {
        dom,
        update: (updatedNode) => {
          if (updatedNode.type !== currentNode.type) return false
          currentNode = updatedNode
          render()
          return true
        },
        ignoreMutation: () => true,
        destroy: () => {
          context.refreshers.delete(render)
        },
      }
    },
  )

  const refreshPlugin = $prose(
    () =>
      new Plugin({
        key: refreshKey,
        view: () => ({
          update: (editorView, prevState) => {
            if (!prevState.doc.eq(editorView.state.doc)) {
              for (const refresh of context.refreshers) refresh()
            }
          },
        }),
      }),
  )

  return [viewPlugin, refreshPlugin] as unknown as MilkdownPlugin[]
}
