import type { LineEnding, TextEncoding } from '../../../shared/ipc'

export type DocumentState =
  | { kind: 'empty' }
  | {
      kind: 'doc'
      filePath: string | null // null 表示未命名文档
      dirty: boolean
      encoding: TextEncoding
      lineEnding: LineEnding
      saveError: string | null
    }

export type DocumentAction =
  | { type: 'create' }
  | { type: 'loaded'; filePath: string; encoding: TextEncoding; lineEnding: LineEnding }
  | { type: 'recovered'; filePath: string | null; encoding: TextEncoding; lineEnding: LineEnding }
  | { type: 'edited' }
  | { type: 'saveSucceeded'; filePath: string; encoding: TextEncoding; lineEnding: LineEnding }
  | { type: 'saveFailed'; message: string }
  | { type: 'closed' }

export function documentReducer(state: DocumentState, action: DocumentAction): DocumentState {
  switch (action.type) {
    case 'create':
      return {
        kind: 'doc',
        filePath: null,
        dirty: false,
        encoding: 'utf8',
        lineEnding: 'lf',
        saveError: null,
      }
    case 'loaded':
      return {
        kind: 'doc',
        filePath: action.filePath,
        dirty: false,
        encoding: action.encoding,
        lineEnding: action.lineEnding,
        saveError: null,
      }
    case 'recovered':
      return {
        kind: 'doc',
        filePath: action.filePath,
        dirty: true,
        encoding: action.encoding,
        lineEnding: action.lineEnding,
        saveError: null,
      }
    case 'edited':
      if (state.kind !== 'doc') return { kind: 'empty' }
      return { ...state, dirty: true }
    case 'saveSucceeded':
      if (state.kind !== 'doc') return { kind: 'empty' }
      return {
        kind: 'doc',
        filePath: action.filePath,
        dirty: false,
        encoding: action.encoding,
        lineEnding: action.lineEnding,
        saveError: null,
      }
    case 'saveFailed':
      if (state.kind !== 'doc') return { kind: 'empty' }
      return { ...state, saveError: action.message }
    case 'closed':
      return { kind: 'empty' }
  }
}

export function shouldSave(state: DocumentState): boolean {
  return state.kind === 'doc' && state.dirty
}

export function shouldConfirmClose(state: DocumentState): boolean {
  return state.kind === 'doc' && state.dirty
}

export function documentTitle(state: DocumentState): string {
  if (state.kind === 'empty') return 'Hypora'
  let baseName = '未命名'
  if (state.filePath !== null) {
    const lastSeparator = Math.max(state.filePath.lastIndexOf('\\'), state.filePath.lastIndexOf('/'))
    baseName = state.filePath.slice(lastSeparator + 1)
    if (baseName.length > 3 && baseName.slice(-3).toLowerCase() === '.md') {
      baseName = baseName.slice(0, -3)
    }
  }
  return `${baseName}${state.dirty ? ' *' : ''} - Hypora`
}
