import { createHash } from 'node:crypto'
import type {
  LineEnding,
  RecoveryEntry,
  RecoveryKind,
  RecoveryWritePayload,
  TextEncoding,
} from '../../shared/ipc'

export const RECOVERY_FILE_ID = /^file-[0-9a-f]{16}$/
export const RECOVERY_UNTITLED_ID = /^untitled-[A-Za-z0-9-]+$/
export const RECOVERY_OWNER_MAX_LENGTH = 128

export function normalizeRecoveryFilePath(filePath: string): string {
  return filePath.replace(/\\/g, '/').toLowerCase()
}

export function recoveryIdForFile(filePath: string, owner?: string): string {
  const normalized = normalizeRecoveryFilePath(filePath)
  const input = owner !== undefined && owner.length > 0 ? `${owner}\0${normalized}` : normalized
  return `file-${createHash('sha1').update(input).digest('hex').slice(0, 16)}`
}

export function isValidRecoveryOwner(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= RECOVERY_OWNER_MAX_LENGTH &&
    !/[\u0000-\u001f\u007f-\u009f]/.test(value)
  )
}

export function isRecoveryId(value: unknown): value is string {
  return typeof value === 'string' && (RECOVERY_FILE_ID.test(value) || RECOVERY_UNTITLED_ID.test(value))
}

export function shouldOfferRecovery(updatedAt: number, diskMtimeMs: number | null): boolean {
  if (diskMtimeMs === null) return true
  return updatedAt > diskMtimeMs
}

function isEncoding(value: unknown): value is TextEncoding {
  return value === 'utf8' || value === 'utf8-bom'
}

function isLineEnding(value: unknown): value is LineEnding {
  return value === 'lf' || value === 'crlf'
}

function isRecoveryKind(value: unknown): value is RecoveryKind {
  return value === 'file' || value === 'untitled'
}

export function parseRecoveryWritePayload(value: unknown): RecoveryWritePayload | null {
  if (typeof value !== 'object' || value === null) return null
  const record = value as Record<string, unknown>
  const { kind, filePath, untitledId, title, markdown, encoding, lineEnding } = record
  if (!isRecoveryKind(kind)) return null
  if (typeof title !== 'string') return null
  if (typeof markdown !== 'string') return null
  if (!isEncoding(encoding)) return null
  if (!isLineEnding(lineEnding)) return null
  if (kind === 'file') {
    if (typeof filePath !== 'string' || filePath.length === 0) return null
    return { kind, filePath, title, markdown, encoding, lineEnding }
  }
  if (typeof untitledId !== 'string' || !RECOVERY_UNTITLED_ID.test(untitledId)) return null
  return { kind, filePath: null, untitledId, title, markdown, encoding, lineEnding }
}

export type RecoveryMeta = Omit<RecoveryEntry, 'updatedAt'>

export function parseRecoveryMeta(value: unknown): RecoveryMeta | null {
  if (typeof value !== 'object' || value === null) return null
  const record = value as Record<string, unknown>
  const { id, kind, filePath, title, encoding, lineEnding, owner } = record
  if (!isRecoveryKind(kind)) return null
  if (typeof id !== 'string' || !isRecoveryId(id)) return null
  if (kind === 'file') {
    if (!RECOVERY_FILE_ID.test(id)) return null
    if (typeof filePath !== 'string' || filePath.length === 0) return null
  } else {
    if (!RECOVERY_UNTITLED_ID.test(id)) return null
    if (filePath !== null) return null
  }
  if (typeof title !== 'string') return null
  if (!isEncoding(encoding)) return null
  if (!isLineEnding(lineEnding)) return null
  if (owner !== undefined && !isValidRecoveryOwner(owner)) return null
  return {
    id,
    kind,
    filePath: filePath as string | null,
    title,
    encoding,
    lineEnding,
    ...(owner === undefined ? {} : { owner }),
  }
}

export function sameRecoveryMeta(a: RecoveryMeta, b: RecoveryMeta): boolean {
  return (
    a.id === b.id &&
    a.kind === b.kind &&
    a.filePath === b.filePath &&
    a.title === b.title &&
    a.encoding === b.encoding &&
    a.lineEnding === b.lineEnding &&
    a.owner === b.owner
  )
}

export function metaOfEntry(entry: RecoveryEntry): RecoveryMeta {
  return {
    id: entry.id,
    kind: entry.kind,
    filePath: entry.filePath,
    title: entry.title,
    encoding: entry.encoding,
    lineEnding: entry.lineEnding,
    ...(entry.owner === undefined ? {} : { owner: entry.owner }),
  }
}

function parseEntry(value: unknown): RecoveryEntry | null {
  if (typeof value !== 'object' || value === null) return null
  const record = value as Record<string, unknown>
  const { id, kind, filePath, title, encoding, lineEnding, updatedAt, owner } = record
  if (!isRecoveryKind(kind)) return null
  if (typeof id !== 'string') return null
  if (kind === 'file') {
    if (!RECOVERY_FILE_ID.test(id)) return null
    if (typeof filePath !== 'string' || filePath.length === 0) return null
  } else {
    if (!RECOVERY_UNTITLED_ID.test(id)) return null
    if (filePath !== null) return null
  }
  if (typeof title !== 'string') return null
  if (!isEncoding(encoding)) return null
  if (!isLineEnding(lineEnding)) return null
  if (typeof updatedAt !== 'number' || !Number.isFinite(updatedAt)) return null
  if (owner !== undefined && !isValidRecoveryOwner(owner)) return null
  return {
    id,
    kind,
    filePath: filePath as string | null,
    title,
    encoding,
    lineEnding,
    updatedAt,
    ...(owner === undefined ? {} : { owner }),
  }
}

export function parseRecoveryIndex(raw: unknown): RecoveryEntry[] {
  if (typeof raw !== 'object' || raw === null) return []
  const { entries } = raw as Record<string, unknown>
  if (!Array.isArray(entries)) return []
  const result: RecoveryEntry[] = []
  for (const item of entries) {
    const entry = parseEntry(item)
    if (entry !== null) result.push(entry)
  }
  return result
}

export function upsertRecoveryEntry(entries: RecoveryEntry[], entry: RecoveryEntry): RecoveryEntry[] {
  const index = entries.findIndex((item) => item.id === entry.id)
  if (index < 0) return [...entries, entry]
  return [...entries.slice(0, index), entry, ...entries.slice(index + 1)]
}

export function removeRecoveryEntry(entries: RecoveryEntry[], id: string): RecoveryEntry[] {
  return entries.filter((item) => item.id !== id)
}
