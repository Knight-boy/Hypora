export type TextEncoding = 'utf8' | 'utf8-bom'
export type LineEnding = 'lf' | 'crlf'

export type ReadDocumentResult =
  | { ok: true; content: string; encoding: TextEncoding; lineEnding: LineEnding }
  | { ok: false; code: 'not-found' | 'not-utf8' | 'io'; message: string }

export type WriteDocumentResult = { ok: true } | { ok: false; code: 'io'; message: string }

export const IPC = {
  readDocument: 'document:read',
  writeDocument: 'document:write',
} as const
