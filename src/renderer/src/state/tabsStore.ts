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
    }
  | { type: 'keepLocal'; id: string; diskBaseline: string }
  | { type: 'relocate'; id: string; filePath: string }
  | { type: 'setExternal'; id: string; change: ExternalChange | null }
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
      }))
    case 'keepLocal':
      return updateTab(state, action.id, (tab) => ({
        ...tab,
        diskBaseline: action.diskBaseline,
        externalChange: null,
      }))
    case 'relocate':
      return updateTab(state, action.id, (tab) => ({ ...tab, filePath: action.filePath }))
    case 'setExternal':
      return updateTab(state, action.id, (tab) => ({ ...tab, externalChange: action.change }))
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

export function sessionFromState(state: TabsState): { files: string[]; activeFile: string | null } | null {
  if (state.kind === 'empty') return null
  const files: string[] = []
  for (const tab of state.tabs) {
    if (tab.filePath !== null) files.push(tab.filePath)
  }
  if (files.length === 0) return null
  const active = activeTabOf(state)
  return { files, activeFile: active?.filePath ?? null }
}
