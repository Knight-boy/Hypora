export const DOCX_SNAPSHOT_SCALE = 2

export type DocxSnapshotKind = 'math' | 'mathBlock' | 'mermaid' | 'plantuml' | 'raster'

export type DocxTextRun = {
  type: 'text'
  text: string
  bold?: boolean
  italic?: boolean
  underline?: boolean
  strike?: boolean
  code?: boolean
  highlight?: boolean
  sup?: boolean
  sub?: boolean
  link?: string
  color?: string
}

export type DocxImageData = { type: 'image'; dataUrl: string; alt?: string }

export type DocxSnapshot = { kind: DocxSnapshotKind; html: string; alt: string }

export type DocxSnapshotData = DocxSnapshot & { type: 'snapshot' }

export type DocxInline = DocxTextRun | DocxImageData | DocxSnapshotData

export type DocxAlign = 'left' | 'center' | 'right'
export type DocxParagraphStyle = 'normal' | 'quote' | 'footnote'

export type DocxListItem = {
  inlines: DocxInline[]
  checked?: boolean
  level?: number
  ordered?: boolean
  start?: number
}

export type DocxTableRow = { header: boolean; cells: DocxInline[][] }

export type DocxCodeColor = { start: number; end: number; color: string }

export type DocxImageBlock = { type: 'image'; dataUrl: string; alt?: string }

export type DocxSnapshotBlock = DocxSnapshot & { type: 'snapshot' }

export type DocxSnapshotNode = DocxSnapshotData | DocxSnapshotBlock

export type DocxBlock =
  | { type: 'paragraph'; style?: DocxParagraphStyle; inlines: DocxInline[] }
  | { type: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; inlines: DocxInline[] }
  | { type: 'code'; text: string; colors?: DocxCodeColor[] }
  | { type: 'list'; ordered: boolean; start?: number; items: DocxListItem[] }
  | { type: 'table'; align?: (DocxAlign | null)[]; rows: DocxTableRow[] }
  | DocxImageBlock
  | DocxSnapshotBlock
  | { type: 'hr' }

export type DocxModel = { blocks: DocxBlock[] }

export function collectSnapshots(model: DocxModel): DocxSnapshotNode[] {
  const result: DocxSnapshotNode[] = []
  const visitInlines = (inlines: DocxInline[]): void => {
    for (const inline of inlines) {
      if (inline.type === 'snapshot') result.push(inline)
    }
  }
  for (const block of model.blocks) {
    if (block.type === 'paragraph' || block.type === 'heading') {
      visitInlines(block.inlines)
    } else if (block.type === 'list') {
      for (const item of block.items) visitInlines(item.inlines)
    } else if (block.type === 'table') {
      for (const row of block.rows) {
        for (const cell of row.cells) visitInlines(cell)
      }
    } else if (block.type === 'snapshot') {
      result.push(block)
    }
  }
  return result
}
