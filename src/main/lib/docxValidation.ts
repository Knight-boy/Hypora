import type {
  DocxAlign,
  DocxBlock,
  DocxInline,
  DocxModel,
  DocxParagraphStyle,
  DocxSnapshotKind,
  DocxTableRow,
} from '../../shared/docx'
import { isSafeSnapshotHtml } from './snapshotHtml'

export type DocxExportRequest = { model: DocxModel; defaultName: string; directory?: string }

const MAX_BLOCKS = 20000
const MAX_NODES = 200000
const MAX_TEXT_CHARS = 2_000_000
const MAX_SNAPSHOTS = 500
// PlantUML SVG 以 base64 嵌入快照 HTML：PLANTUML_MAX_STDOUT_BYTES（8 MiB）经 base64 约 11.2M 字符，
// 加上快照包装 HTML/CSS 仍应能导出 Word；16M 总量也保持对 21×1M 超限快照的拒绝。
const MAX_SNAPSHOT_HTML_CHARS = 12_000_000
const MAX_SNAPSHOT_HTML_TOTAL_CHARS = 16_000_000
const MAX_IMAGES = 2000
const MAX_IMAGE_DATA_URL_CHARS = 30_000_000
const MAX_IMAGE_TOTAL_CHARS = 60_000_000
const MAX_LINKS_CHARS = 2048
const MAX_COLORS = 10000
const MAX_NAME_CHARS = 512
const MAX_DIRECTORY_CHARS = 4096
const MAX_LIST_START = 2_147_483_647

const SNAPSHOT_KINDS = new Set<DocxSnapshotKind>([
  'math',
  'mathBlock',
  'mermaid',
  'plantuml',
  'raster',
])
const ALIGNS = new Set<DocxAlign>(['left', 'center', 'right'])
const PARAGRAPH_STYLES = new Set<DocxParagraphStyle>(['normal', 'quote', 'footnote'])
const IMAGE_DATA_URL = /^data:image\/(png|jpeg|gif);base64,[A-Za-z0-9+/]+=*$/
const LINK_URL = /^(https?:\/\/|mailto:)/i
const COLOR = /^#[0-9a-fA-F]{6}$/
const BOOLEAN_RUN_FIELDS = [
  'bold',
  'italic',
  'underline',
  'strike',
  'code',
  'highlight',
  'sup',
  'sub',
] as const

type Counters = {
  nodes: number
  textChars: number
  snapshots: number
  snapshotHtmlChars: number
  images: number
  imageChars: number
  colors: number
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isOptionalBoolean(record: Record<string, unknown>, key: string): boolean {
  const value = record[key]
  return value === undefined || typeof value === 'boolean'
}

function validColor(value: unknown): value is string {
  return typeof value === 'string' && COLOR.test(value)
}

function validSnapshotBase(record: Record<string, unknown>, counters: Counters): boolean {
  if (
    typeof record.kind !== 'string' ||
    !SNAPSHOT_KINDS.has(record.kind as DocxSnapshotKind) ||
    typeof record.html !== 'string' ||
    record.html.length > MAX_SNAPSHOT_HTML_CHARS ||
    typeof record.alt !== 'string'
  ) {
    return false
  }
  // 先计入总量再扫描，保证校验工作受配额约束。
  counters.snapshots += 1
  counters.snapshotHtmlChars += record.html.length
  if (
    counters.snapshots > MAX_SNAPSHOTS ||
    counters.snapshotHtmlChars > MAX_SNAPSHOT_HTML_TOTAL_CHARS
  ) {
    return false
  }
  return isSafeSnapshotHtml(record.html)
}

function validImageDataUrl(value: unknown, counters: Counters): value is string {
  if (typeof value !== 'string' || value.length > MAX_IMAGE_DATA_URL_CHARS) return false
  counters.images += 1
  counters.imageChars += value.length
  if (counters.images > MAX_IMAGES || counters.imageChars > MAX_IMAGE_TOTAL_CHARS) return false
  return IMAGE_DATA_URL.test(value)
}

function validTextRun(record: Record<string, unknown>, counters: Counters): boolean {
  if (typeof record.text !== 'string') return false
  counters.textChars += record.text.length
  if (counters.textChars > MAX_TEXT_CHARS) return false
  for (const key of BOOLEAN_RUN_FIELDS) {
    if (!isOptionalBoolean(record, key)) return false
  }
  if (record.sup === true && record.sub === true) return false
  if (record.link !== undefined) {
    if (
      typeof record.link !== 'string' ||
      record.link.length > MAX_LINKS_CHARS ||
      !LINK_URL.test(record.link)
    ) {
      return false
    }
  }
  if (record.color !== undefined && !validColor(record.color)) return false
  return true
}

function validInline(value: unknown, counters: Counters): boolean {
  if (!isRecord(value)) return false
  counters.nodes += 1
  if (counters.nodes > MAX_NODES) return false
  if (value.type === 'text') return validTextRun(value, counters)
  if (value.type === 'image') {
    if (value.alt !== undefined && typeof value.alt !== 'string') return false
    return validImageDataUrl(value.dataUrl, counters)
  }
  if (value.type === 'snapshot') return validSnapshotBase(value, counters)
  return false
}

function validInlines(value: unknown, counters: Counters): value is DocxInline[] {
  if (!Array.isArray(value)) return false
  for (const inline of value) {
    if (!validInline(inline, counters)) return false
  }
  return true
}

function validTableRow(value: unknown, counters: Counters): value is DocxTableRow {
  if (!isRecord(value) || typeof value.header !== 'boolean' || !Array.isArray(value.cells)) return false
  counters.nodes += 1
  if (counters.nodes > MAX_NODES) return false
  for (const cell of value.cells) {
    counters.nodes += 1
    if (counters.nodes > MAX_NODES) return false
    if (!validInlines(cell, counters)) return false
  }
  return true
}

function validBlock(value: unknown, counters: Counters): value is DocxBlock {
  if (!isRecord(value)) return false
  counters.nodes += 1
  if (counters.nodes > MAX_NODES) return false
  switch (value.type) {
    case 'paragraph': {
      if (value.style !== undefined) {
        if (typeof value.style !== 'string' || !PARAGRAPH_STYLES.has(value.style as DocxParagraphStyle)) {
          return false
        }
      }
      return validInlines(value.inlines, counters)
    }
    case 'heading': {
      if (
        typeof value.level !== 'number' ||
        !Number.isInteger(value.level) ||
        value.level < 1 ||
        value.level > 6
      ) {
        return false
      }
      return validInlines(value.inlines, counters)
    }
    case 'code': {
      if (typeof value.text !== 'string') return false
      counters.textChars += value.text.length
      if (counters.textChars > MAX_TEXT_CHARS) return false
      if (value.colors === undefined) return true
      if (!Array.isArray(value.colors)) return false
      counters.colors += value.colors.length
      if (counters.colors > MAX_COLORS) return false
      for (const color of value.colors) {
        if (!isRecord(color)) return false
        if (
          typeof color.start !== 'number' ||
          typeof color.end !== 'number' ||
          !Number.isInteger(color.start) ||
          !Number.isInteger(color.end) ||
          color.start < 0 ||
          color.end <= color.start ||
          color.end > value.text.length ||
          !validColor(color.color)
        ) {
          return false
        }
      }
      return true
    }
    case 'list': {
      if (typeof value.ordered !== 'boolean' || !Array.isArray(value.items)) return false
      if (
        value.start !== undefined &&
        (typeof value.start !== 'number' ||
          !Number.isSafeInteger(value.start) ||
          value.start < 1 ||
          value.start > MAX_LIST_START)
      ) {
        return false
      }
      for (const item of value.items) {
        counters.nodes += 1
        if (counters.nodes > MAX_NODES) return false
        if (!isRecord(item)) return false
        if (!validInlines(item.inlines, counters)) return false
        if (!isOptionalBoolean(item, 'checked')) return false
        if (item.ordered !== undefined && typeof item.ordered !== 'boolean') return false
        if (
          item.start !== undefined &&
          (typeof item.start !== 'number' ||
            !Number.isSafeInteger(item.start) ||
            item.start < 1 ||
            item.start > MAX_LIST_START)
        ) {
          return false
        }
        if (
          item.level !== undefined &&
          (typeof item.level !== 'number' ||
            !Number.isInteger(item.level) ||
            item.level < 0 ||
            item.level > 8)
        ) {
          return false
        }
      }
      return true
    }
    case 'table': {
      if (value.align !== undefined) {
        if (!Array.isArray(value.align)) return false
        counters.nodes += value.align.length
        if (counters.nodes > MAX_NODES) return false
        for (const align of value.align) {
          if (align !== null && (typeof align !== 'string' || !ALIGNS.has(align as DocxAlign))) {
            return false
          }
        }
      }
      if (!Array.isArray(value.rows)) return false
      for (const row of value.rows) {
        if (!validTableRow(row, counters)) return false
      }
      return true
    }
    case 'image': {
      if (value.alt !== undefined && typeof value.alt !== 'string') return false
      return validImageDataUrl(value.dataUrl, counters)
    }
    case 'snapshot':
      return validSnapshotBase(value, counters)
    case 'hr':
      return true
    default:
      return false
  }
}

export function parseDocxExportRequest(value: unknown): DocxExportRequest | null {
  if (!isRecord(value)) return null
  const { model, defaultName, directory } = value
  if (typeof defaultName !== 'string' || defaultName.length === 0 || defaultName.length > MAX_NAME_CHARS) {
    return null
  }
  if (
    directory !== undefined &&
    (typeof directory !== 'string' || directory.length > MAX_DIRECTORY_CHARS)
  ) {
    return null
  }
  if (!isRecord(model) || !Array.isArray(model.blocks)) return null
  if (model.blocks.length > MAX_BLOCKS) return null
  const counters: Counters = {
    nodes: 0,
    textChars: 0,
    snapshots: 0,
    snapshotHtmlChars: 0,
    images: 0,
    imageChars: 0,
    colors: 0,
  }
  for (const block of model.blocks) {
    if (!validBlock(block, counters)) return null
  }
  return value as unknown as DocxExportRequest
}
