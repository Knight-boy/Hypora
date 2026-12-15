export type TextEncoding = 'utf8' | 'utf8-bom'
export type LineEnding = 'lf' | 'crlf'

export type ReadDocumentResult =
  | { ok: true; content: string; encoding: TextEncoding; lineEnding: LineEnding }
  | { ok: false; code: 'not-found' | 'not-utf8' | 'io'; message: string }

export type WriteDocumentResult = { ok: true } | { ok: false; code: 'io'; message: string }

export type MenuAction = 'new' | 'open' | 'save' | 'insertTable'
export type PickDocumentResult = { canceled: true } | { canceled: false; filePath: string }
export type PickSavePathResult = { canceled: true } | { canceled: false; filePath: string }

export const IPC = {
  readDocument: 'document:read',
  writeDocument: 'document:write',
  pickDocument: 'dialog:pick-document',
  pickSavePath: 'dialog:pick-save-path',
  menu: 'app:menu',
  getSettings: 'settings:get',
  updateSettings: 'settings:update',
} as const
