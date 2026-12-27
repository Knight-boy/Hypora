import type { Editor } from '@milkdown/kit/core'
import type { SelectionStats } from '../stats'
import type { FindStatus } from './find/plugin'
import { createEditorPool } from './editorPool'

// 与编辑器实例同寿命的运行状态：插件闭包持有一份，组件挂载时只更新字段。
export type EditorRuntime = {
  documentPathRef: { current: string | null }
  typewriterMode: boolean
  callbacks: {
    onChange: () => void
    onFindStatusChange?: (status: FindStatus) => void
    onSelectionStatsChange?: (stats: SelectionStats) => void
  }
  imageRefreshers: Set<() => void>
  footnoteRefreshers: Set<() => void>
  codeBlockRefreshers: Set<() => void>
  diagramResetters: Set<() => void>
}

export type StashedEditor = {
  editor: Editor
  nodes: ChildNode[]
  runtime: EditorRuntime
  editorKey: number
  bodyMarkdown: string
}

export function createEditorRuntime(documentPath: string | null): EditorRuntime {
  return {
    documentPathRef: { current: documentPath },
    typewriterMode: false,
    callbacks: { onChange: () => undefined },
    imageRefreshers: new Set(),
    footnoteRefreshers: new Set(),
    codeBlockRefreshers: new Set(),
    diagramResetters: new Set(),
  }
}

// 后台标签保留的编辑器实例上限：超过后按最久未使用淘汰并销毁。
const EDITOR_INSTANCE_LIMIT = 8

const editorPool = createEditorPool<StashedEditor>({
  limit: EDITOR_INSTANCE_LIMIT,
  dispose: (item) => {
    void item.editor.destroy().catch((error: unknown) => {
      console.error('[Hypora] 销毁编辑器实例失败', error)
    })
  },
})

export function takeEditorInstance(
  tabId: string,
  accept: (item: StashedEditor) => boolean,
): StashedEditor | undefined {
  return editorPool.take(tabId, accept)
}

export function stashEditorInstance(tabId: string, item: StashedEditor): void {
  editorPool.put(tabId, item)
}

export function dropEditorInstance(tabId: string): void {
  editorPool.drop(tabId)
}

export function retainEditorInstances(tabIds: ReadonlySet<string>): void {
  editorPool.retain(tabIds)
}

export function setEditorInstanceLimit(limit: number): void {
  editorPool.setLimit(limit)
}
