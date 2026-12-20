import { $prose } from '@milkdown/kit/utils'
import { Plugin, PluginKey } from '@milkdown/kit/prose/state'
import type { Node as ProseNode } from '@milkdown/kit/prose/model'
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view'
import type { EditorView } from '@milkdown/kit/prose/view'
import { findAdjacentIndex, findMatches, type FindMatch, type FindSegment } from './match'

export type FindStatus = { total: number; current: number }

export const EMPTY_FIND_STATUS: FindStatus = { total: 0, current: -1 }

type FindPluginState = {
  active: boolean
  query: string
  caseSensitive: boolean
  matches: FindMatch[]
  current: number
}

type FindMeta =
  | { type: 'query'; query: string; caseSensitive: boolean }
  | { type: 'step'; direction: 'next' | 'prev' }
  | { type: 'clear' }
  | { type: 'replaced'; preferredFrom: number }

const EMPTY_STATE: FindPluginState = {
  active: false,
  query: '',
  caseSensitive: false,
  matches: [],
  current: -1,
}

const MAX_FIND_DECORATIONS = 1000

export const findPluginKey = new PluginKey<FindPluginState>('hypora-find')

// 每个文本块拆成连续的纯文本段；非文本行内节点（图片、行内数学等）会切断文本段，跨块不匹配。
function collectSegments(doc: ProseNode): FindSegment[] {
  const segments: FindSegment[] = []
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true
    const contentStart = pos + 1
    let text = ''
    let startPos = contentStart
    let childOffset = 0
    node.forEach((child) => {
      if (child.isText && typeof child.text === 'string' && child.text.length > 0) {
        if (text.length === 0) startPos = contentStart + childOffset
        text += child.text
      } else if (text.length > 0) {
        segments.push({ text, startPos })
        text = ''
      }
      childOffset += child.nodeSize
    })
    if (text.length > 0) segments.push({ text, startPos })
    return false
  })
  return segments
}

function recompute(state: FindPluginState, doc: ProseNode, preferredFrom: number): FindPluginState {
  if (!state.active || state.query.length === 0) {
    return { ...state, matches: [], current: -1 }
  }
  const matches = findMatches(collectSegments(doc), state.query, state.caseSensitive)
  return {
    ...state,
    matches,
    current: matches.length === 0 ? -1 : findAdjacentIndex(matches, preferredFrom),
  }
}

export function createFindPlugin(onStatusChange?: (status: FindStatus) => void) {
  return $prose(
    () =>
      new Plugin<FindPluginState>({
        key: findPluginKey,
        state: {
          init: () => EMPTY_STATE,
          apply(tr, prev, _oldState, newState) {
            const meta = tr.getMeta(findPluginKey) as FindMeta | undefined
            if (meta?.type === 'clear') return EMPTY_STATE
            if (meta?.type === 'query') {
              const next: FindPluginState = {
                ...prev,
                active: meta.query.length > 0,
                query: meta.query,
                caseSensitive: meta.caseSensitive,
              }
              const previous = prev.current >= 0 ? prev.matches[prev.current] : undefined
              const preferredFrom = previous ? previous.from : newState.selection.from
              return recompute(next, newState.doc, preferredFrom)
            }
            if (meta?.type === 'step') {
              if (prev.matches.length === 0) return { ...prev, current: -1 }
              const delta = meta.direction === 'next' ? 1 : -1
              const current = (prev.current + delta + prev.matches.length) % prev.matches.length
              return { ...prev, current }
            }
            if (meta?.type === 'replaced') {
              return recompute(prev, newState.doc, meta.preferredFrom)
            }
            if (tr.docChanged) {
              const previous = prev.current >= 0 ? prev.matches[prev.current] : undefined
              const preferredFrom = previous ? previous.from : newState.selection.from
              return recompute(prev, newState.doc, preferredFrom)
            }
            return prev
          },
        },
        view() {
          return {
            update(view, prevState) {
              const prev = findPluginKey.getState(prevState)
              const next = findPluginKey.getState(view.state)
              const previousTotal = prev?.matches.length ?? 0
              const previousCurrent = prev?.current ?? -1
              const nextTotal = next?.matches.length ?? 0
              const nextCurrent = next?.current ?? -1
              if (previousTotal !== nextTotal || previousCurrent !== nextCurrent) {
                onStatusChange?.({ total: nextTotal, current: nextCurrent })
              }
            },
          }
        },
        props: {
          decorations(state) {
            const pluginState = findPluginKey.getState(state)
            if (!pluginState || !pluginState.active || pluginState.matches.length === 0) return null
            const decorations: Decoration[] = []
            for (let index = 0; index < pluginState.matches.length; index += 1) {
              if (index >= MAX_FIND_DECORATIONS && index !== pluginState.current) continue
              const match = pluginState.matches[index]
              decorations.push(
                Decoration.inline(match.from, match.to, {
                  class:
                    index === pluginState.current
                      ? 'hypora-find-match hypora-find-current'
                      : 'hypora-find-match',
                }),
              )
            }
            return DecorationSet.create(state.doc, decorations)
          },
        },
      }),
  )
}

function currentStatus(view: EditorView): FindStatus {
  const pluginState = findPluginKey.getState(view.state)
  if (!pluginState) return EMPTY_FIND_STATUS
  return { total: pluginState.matches.length, current: pluginState.current }
}

function scrollToCurrentMatch(view: EditorView): void {
  const current = view.dom.querySelector('.hypora-find-current')
  if (current instanceof HTMLElement) current.scrollIntoView({ block: 'center' })
}

function dispatchMeta(view: EditorView, meta: FindMeta): void {
  const tr = view.state.tr.setMeta(findPluginKey, meta)
  tr.setMeta('addToHistory', false)
  view.dispatch(tr)
}

export function setFindQuery(view: EditorView, query: string, caseSensitive: boolean): FindStatus {
  dispatchMeta(view, { type: 'query', query, caseSensitive })
  scrollToCurrentMatch(view)
  return currentStatus(view)
}

export function stepFind(view: EditorView, direction: 'next' | 'prev'): FindStatus {
  const pluginState = findPluginKey.getState(view.state)
  if (!pluginState || pluginState.matches.length === 0) return currentStatus(view)
  dispatchMeta(view, { type: 'step', direction })
  scrollToCurrentMatch(view)
  return currentStatus(view)
}

export function clearFind(view: EditorView): void {
  const pluginState = findPluginKey.getState(view.state)
  if (!pluginState || (!pluginState.active && pluginState.matches.length === 0)) return
  dispatchMeta(view, { type: 'clear' })
}

export function replaceCurrentMatch(view: EditorView, replacement: string): FindStatus {
  const pluginState = findPluginKey.getState(view.state)
  if (!pluginState || pluginState.matches.length === 0 || pluginState.current < 0) {
    return currentStatus(view)
  }
  const match = pluginState.matches[pluginState.current]
  const tr = view.state.tr
  if (replacement.length === 0) {
    tr.delete(match.from, match.to)
  } else {
    tr.replaceWith(match.from, match.to, view.state.schema.text(replacement))
  }
  tr.setMeta(findPluginKey, { type: 'replaced', preferredFrom: match.from + replacement.length } satisfies FindMeta)
  view.dispatch(tr)
  scrollToCurrentMatch(view)
  return currentStatus(view)
}

export function replaceAllMatches(view: EditorView, replacement: string): FindStatus {
  const pluginState = findPluginKey.getState(view.state)
  if (!pluginState || pluginState.matches.length === 0) return currentStatus(view)
  const tr = view.state.tr
  for (let index = pluginState.matches.length - 1; index >= 0; index -= 1) {
    const match = pluginState.matches[index]
    if (replacement.length === 0) {
      tr.delete(match.from, match.to)
    } else {
      tr.replaceWith(match.from, match.to, view.state.schema.text(replacement))
    }
  }
  tr.setMeta(findPluginKey, { type: 'replaced', preferredFrom: 0 } satisfies FindMeta)
  view.dispatch(tr)
  scrollToCurrentMatch(view)
  return currentStatus(view)
}
