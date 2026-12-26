import type { ExternalChange, LineEnding, TextEncoding } from '../../../shared/ipc'
import type { EditorSelection } from '../editor/selection'

export type Tab = {
  id: string
  filePath: string | null
  encoding: TextEncoding
  lineEnding: LineEnding
  dirty: boolean
  saveError: string | null
  markdown: string
  savedMarkdown: string
  diskBaseline: string
  editorKey: number
  scrollTop: number
  selection: EditorSelection | null
  externalChange: ExternalChange | null
  untitledRecoveryId: string | null
  // 从恢复横幅载入的文件恢复副本 ID：保存/关闭/另存为/重命名/加载磁盘版本时按 ID 精确清理。
  fileRecoverySourceId: string | null
  // 每次恢复来源赋值/清空都递增，用于识别保存期间 A→B→A 这类来源变化。
  fileRecoverySourceRevision: number
  pinned: boolean
}

export type TabsState = { kind: 'empty' } | { kind: 'tabs'; tabs: Tab[]; activeId: string }

export type TabsAction =
  | { type: 'open'; tab: Tab }
  | { type: 'restore'; tabs: Tab[]; activeId: string }
  | { type: 'activate'; id: string }
  | { type: 'close'; id: string }
  | { type: 'edit' }
  | {
      type: 'saveSucceeded'
      id: string
      filePath: string
      encoding: TextEncoding
      lineEnding: LineEnding
      markdown: string
      keepContent?: boolean
      savedFileRecoverySourceId: string | null
      savedFileRecoverySourceRevision: number
    }
  | { type: 'saveFailed'; id: string; message: string }
  | {
      type: 'snapshot'
      id: string
      markdown: string
      scrollTop: number
      selection?: EditorSelection | null
    }
  | {
      type: 'replaceContent'
      id: string
      markdown: string
      encoding: TextEncoding
      lineEnding: LineEnding
      dirty: boolean
      editorKey: number
      savedMarkdown: string
      diskBaseline: string
      fileRecoverySourceId?: string | null
    }
  | { type: 'keepLocal'; id: string; diskBaseline: string }
  | { type: 'relocate'; id: string; filePath: string }
  | { type: 'setExternal'; id: string; change: ExternalChange | null }
  | { type: 'move'; id: string; toIndex: number }
  | { type: 'setPinned'; id: string; pinned: boolean }
  | { type: 'setUntitledRecoveryId'; id: string; untitledRecoveryId: string | null }
  | { type: 'setEditorKey'; id: string; editorKey: number }
  | { type: 'setSaveError'; id: string; message: string | null }

function hasTab(state: TabsState, id: string): state is { kind: 'tabs'; tabs: Tab[]; activeId: string } {
  return state.kind === 'tabs' && state.tabs.some((tab) => tab.id === id)
}

function updateTab(state: TabsState, id: string, update: (tab: Tab) => Tab): TabsState {
  if (!hasTab(state, id)) return state
  const tabs = state.tabs.map((tab) => (tab.id === id ? update(tab) : tab))
  return { ...state, tabs }
}

function sameOrder(a: Tab[], b: Tab[]): boolean {
  return a.length === b.length && a.every((tab, index) => tab === b[index])
}

// 不变量：固定标签始终排在未固定标签之前，两组内部各自保持相对顺序。
function normalizePinned(tabs: Tab[]): Tab[] {
  if (!tabs.some((tab) => tab.pinned)) return tabs
  const pinned = tabs.filter((tab) => tab.pinned)
  if (pinned.every((tab, index) => tab === tabs[index])) return tabs
  return [...pinned, ...tabs.filter((tab) => !tab.pinned)]
}

function replaceTabs(state: TabsState, tabs: Tab[]): TabsState {
  if (state.kind === 'empty' || sameOrder(tabs, state.tabs)) return state
  return { ...state, tabs }
}

export function tabsReducer(state: TabsState, action: TabsAction): TabsState {
  switch (action.type) {
    case 'open': {
      if (state.kind === 'empty') return { kind: 'tabs', tabs: [action.tab], activeId: action.tab.id }
      return { kind: 'tabs', tabs: [...state.tabs, action.tab], activeId: action.tab.id }
    }
    case 'restore': {
      if (action.tabs.length === 0) return { kind: 'empty' }
      const activeId = action.tabs.some((tab) => tab.id === action.activeId)
        ? action.activeId
        : action.tabs[0].id
      return { kind: 'tabs', tabs: action.tabs, activeId }
    }
    case 'activate': {
      if (!hasTab(state, action.id)) return state
      return { ...state, activeId: action.id }
    }
    case 'close': {
      if (!hasTab(state, action.id)) return state
      const index = state.tabs.findIndex((tab) => tab.id === action.id)
      const remaining = state.tabs.filter((tab) => tab.id !== action.id)
      if (remaining.length === 0) return { kind: 'empty' }
      let activeId = state.activeId
      if (state.activeId === action.id) {
        const neighbor = state.tabs[index + 1] ?? state.tabs[index - 1]
        activeId = neighbor.id
      }
      return { kind: 'tabs', tabs: remaining, activeId }
    }
    case 'edit': {
      if (state.kind === 'empty') return state
      return updateTab(state, state.activeId, (tab) => (tab.dirty ? tab : { ...tab, dirty: true }))
    }
    case 'saveSucceeded':
      return updateTab(state, action.id, (tab) => {
        const keepNewerContent = action.keepContent === true && tab.markdown !== action.markdown
        // 写入期间若标签已切换（含 A→B→A 后回到同一 ID）到新的恢复来源，旧保存完成不能清掉来源跟踪。
        const sourceUnchanged =
          tab.fileRecoverySourceId === action.savedFileRecoverySourceId &&
          tab.fileRecoverySourceRevision === action.savedFileRecoverySourceRevision
        return {
          ...tab,
          filePath: action.filePath,
          encoding: action.encoding,
          lineEnding: action.lineEnding,
          dirty: keepNewerContent,
          saveError: null,
          markdown: keepNewerContent ? tab.markdown : action.markdown,
          savedMarkdown: action.markdown,
          diskBaseline: action.markdown,
          fileRecoverySourceId: sourceUnchanged ? null : tab.fileRecoverySourceId,
          fileRecoverySourceRevision: sourceUnchanged
            ? tab.fileRecoverySourceRevision + 1
            : tab.fileRecoverySourceRevision,
        }
      })
    case 'saveFailed':
      return updateTab(state, action.id, (tab) => ({ ...tab, saveError: action.message }))
    case 'snapshot':
      return updateTab(state, action.id, (tab) => ({
        ...tab,
        markdown: action.markdown,
        scrollTop: action.scrollTop,
        ...(action.selection !== undefined ? { selection: action.selection } : {}),
      }))
    case 'replaceContent':
      return updateTab(state, action.id, (tab) => ({
        ...tab,
        markdown: action.markdown,
        encoding: action.encoding,
        lineEnding: action.lineEnding,
        dirty: action.dirty,
        editorKey: action.editorKey,
        selection: null,
        savedMarkdown: action.savedMarkdown,
        diskBaseline: action.diskBaseline,
        externalChange: null,
        saveError: null,
        ...(action.fileRecoverySourceId !== undefined
          ? {
              fileRecoverySourceId: action.fileRecoverySourceId,
              fileRecoverySourceRevision: tab.fileRecoverySourceRevision + 1,
            }
          : {}),
      }))
    case 'keepLocal':
      return updateTab(state, action.id, (tab) => ({
        ...tab,
        diskBaseline: action.diskBaseline,
        externalChange: null,
      }))
    case 'relocate':
      return updateTab(state, action.id, (tab) => ({
        ...tab,
        filePath: action.filePath,
        fileRecoverySourceId: null,
        fileRecoverySourceRevision: tab.fileRecoverySourceRevision + 1,
      }))
    case 'setExternal':
      return updateTab(state, action.id, (tab) => ({ ...tab, externalChange: action.change }))
    case 'move': {
      if (state.kind === 'empty') return state
      const from = state.tabs.findIndex((tab) => tab.id === action.id)
      if (from < 0) return state
      const moving = state.tabs[from]
      const rest = state.tabs.filter((tab) => tab.id !== action.id)
      const insertAt = action.toIndex > from ? action.toIndex - 1 : action.toIndex
      const bounded = Math.max(0, Math.min(rest.length, insertAt))
      return replaceTabs(state, normalizePinned([...rest.slice(0, bounded), moving, ...rest.slice(bounded)]))
    }
    case 'setPinned': {
      if (state.kind === 'empty') return state
      const current = state.tabs.find((tab) => tab.id === action.id)
      if (current === undefined || current.pinned === action.pinned) return state
      const updated = state.tabs.map((tab) =>
        tab.id === action.id ? { ...tab, pinned: action.pinned } : tab,
      )
      return replaceTabs(state, normalizePinned(updated))
    }
    case 'setUntitledRecoveryId':
      return updateTab(state, action.id, (tab) => ({
        ...tab,
        untitledRecoveryId: action.untitledRecoveryId,
      }))
    case 'setEditorKey':
      return updateTab(state, action.id, (tab) => ({ ...tab, editorKey: action.editorKey }))
    case 'setSaveError':
      return updateTab(state, action.id, (tab) => ({ ...tab, saveError: action.message }))
  }
}

export function activeTabOf(state: TabsState): Tab | null {
  if (state.kind === 'empty') return null
  return state.tabs.find((tab) => tab.id === state.activeId) ?? null
}

export function tabForPath(state: TabsState, filePath: string): Tab | null {
  if (state.kind === 'empty') return null
  const lower = filePath.toLowerCase()
  return state.tabs.find((tab) => tab.filePath !== null && tab.filePath.toLowerCase() === lower) ?? null
}

export function anyDirty(state: TabsState): boolean {
  return state.kind === 'tabs' && state.tabs.some((tab) => tab.dirty)
}

export function tabsTitle(state: TabsState): string {
  const active = activeTabOf(state)
  if (active === null) return 'Hypora'
  let baseName = '未命名'
  if (active.filePath !== null) {
    const lastSeparator = Math.max(active.filePath.lastIndexOf('\\'), active.filePath.lastIndexOf('/'))
    baseName = active.filePath.slice(lastSeparator + 1)
    if (baseName.length > 3 && baseName.slice(-3).toLowerCase() === '.md') {
      baseName = baseName.slice(0, -3)
    }
  }
  return `${baseName}${active.dirty ? ' *' : ''} - Hypora`
}

export function sessionFromState(
  state: TabsState,
): { files: string[]; activeFile: string | null; pinnedFiles: string[] } | null {
  if (state.kind === 'empty') return null
  const files: string[] = []
  const pinnedFiles: string[] = []
  for (const tab of state.tabs) {
    if (tab.filePath === null) continue
    files.push(tab.filePath)
    if (tab.pinned) pinnedFiles.push(tab.filePath)
  }
  if (files.length === 0) return null
  const active = activeTabOf(state)
  return { files, activeFile: active?.filePath ?? null, pinnedFiles }
}
