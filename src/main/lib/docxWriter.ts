import { createHash } from 'node:crypto'
import {
  DOCX_SNAPSHOT_SCALE,
  type DocxAlign,
  type DocxBlock,
  type DocxCodeColor,
  type DocxImageBlock,
  type DocxImageData,
  type DocxInline,
  type DocxModel,
  type DocxSnapshotNode,
  type DocxTableRow,
  type DocxTextRun,
} from '../../shared/docx'
import { decodeImageDataUrl, parseImageSize } from './imageSize'
import type { ZipEntry } from './zip'

export type DocxBuildAssets = { snapshotPngs: Map<DocxSnapshotNode, Buffer> }

type Relationship = { id: string; type: string; target: string; external?: boolean }

type LevelFormat = { ordered: boolean; start?: number }

type NumberingEntry = { numId: number; levels: LevelFormat[] }

type BuildContext = {
  media: ZipEntry[]
  rels: Relationship[]
  nextRelId: number
  imageCount: number
  snapshotCount: number
  docPrCount: number
  hyperlinks: Map<string, string>
  snapshotPngs: Map<DocxSnapshotNode, Buffer>
  numbering: NumberingEntry[]
  imageMedia: Map<string, { rId: string; name: string }>
  snapshotMedia: Map<string, { rId: string; name: string }>
}

const REL_STYLES = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles'
const REL_NUMBERING = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering'
const REL_IMAGE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image'
const REL_HYPERLINK = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink'
const REL_OFFICE_DOCUMENT =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument'
const NS_W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const NS_WP = 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing'
const NS_A = 'http://schemas.openxmlformats.org/drawingml/2006/main'
const NS_PIC = 'http://schemas.openxmlformats.org/drawingml/2006/picture'
const NS_PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships'
const XML_HEADER = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'

const EMU_PER_PX = 9525
// A4 宽 11906 twips，左右页边距各 1440 twips，版心 9026 twips ≈ 6.27in。
const MAX_WIDTH_EMU = 9026 * 635
const MAX_HEIGHT_EMU = 8500000
const MAX_MEDIA_ENTRIES = 60000
const MAX_LIST_START = 2_147_483_647

function validListStart(value: number | undefined): value is number {
  return (
    value !== undefined && Number.isSafeInteger(value) && value >= 1 && value <= MAX_LIST_START
  )
}

function stripInvalidXmlChars(value: string): string {
  let out = ''
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1)
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += value[index] + value[index + 1]
        index += 1
      }
      continue
    }
    if (code >= 0xdc00 && code <= 0xdfff) continue
    if (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) continue
    if (code === 0xfffe || code === 0xffff) continue
    out += value[index]
  }
  return out
}

export function escapeXml(value: string): string {
  return stripInvalidXmlChars(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function addRel(ctx: BuildContext, type: string, target: string, external = false): string {
  const id = `rId${ctx.nextRelId}`
  ctx.nextRelId += 1
  ctx.rels.push({ id, type, target, external })
  return id
}

function hyperlinkRel(ctx: BuildContext, url: string): string {
  const existing = ctx.hyperlinks.get(url)
  if (existing) return existing
  const id = addRel(ctx, REL_HYPERLINK, url, true)
  ctx.hyperlinks.set(url, id)
  return id
}

function mediaKey(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex')
}

function addImageMedia(ctx: BuildContext, ext: string, data: Buffer): { rId: string; name: string } {
  const key = `${ext}:${mediaKey(data)}`
  const existing = ctx.imageMedia.get(key)
  if (existing) return existing
  if (ctx.media.length >= MAX_MEDIA_ENTRIES) throw new Error('图片数量过多')
  ctx.imageCount += 1
  const name = `image${ctx.imageCount}.${ext}`
  ctx.media.push({ name: `word/media/${name}`, data })
  const entry = { rId: addRel(ctx, REL_IMAGE, `media/${name}`), name }
  ctx.imageMedia.set(key, entry)
  return entry
}

function addSnapshotMedia(ctx: BuildContext, png: Buffer): { rId: string; name: string } {
  const key = mediaKey(png)
  const existing = ctx.snapshotMedia.get(key)
  if (existing) return existing
  if (ctx.media.length >= MAX_MEDIA_ENTRIES) throw new Error('图片数量过多')
  ctx.snapshotCount += 1
  const name = `snapshot${ctx.snapshotCount}.png`
  ctx.media.push({ name: `word/media/${name}`, data: png })
  const entry = { rId: addRel(ctx, REL_IMAGE, `media/${name}`), name }
  ctx.snapshotMedia.set(key, entry)
  return entry
}

function displaySize(widthPx: number, heightPx: number): { cx: number; cy: number } {
  const width = Math.max(1, Math.round(widthPx))
  const height = Math.max(1, Math.round(heightPx))
  let cx = width * EMU_PER_PX
  let cy = height * EMU_PER_PX
  const scale = Math.min(1, MAX_WIDTH_EMU / cx, MAX_HEIGHT_EMU / cy)
  if (scale < 1) {
    cx = Math.max(1, Math.round(cx * scale))
    cy = Math.max(1, Math.round(cy * scale))
  }
  return { cx, cy }
}

function drawingXml(
  ctx: BuildContext,
  rId: string,
  name: string,
  cx: number,
  cy: number,
): string {
  ctx.docPrCount += 1
  const id = ctx.docPrCount
  return (
    `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">` +
    `<wp:extent cx="${cx}" cy="${cy}"/>` +
    `<wp:docPr id="${id}" name="Picture ${id}"/>` +
    `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
    `<pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="${escapeXml(name)}"/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill><a:blip r:embed="${rId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>` +
    `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>` +
    `</a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
  )
}

function imageDrawing(ctx: BuildContext, image: DocxImageBlock | DocxImageData): string {
  const decoded = decodeImageDataUrl(image.dataUrl)
  if (!decoded) throw new Error('无效的图片数据')
  const media = addImageMedia(ctx, decoded.mime, decoded.data)
  const { cx, cy } = displaySize(decoded.width, decoded.height)
  return drawingXml(ctx, media.rId, media.name, cx, cy)
}

function snapshotDrawing(ctx: BuildContext, node: DocxSnapshotNode): string {
  const png = ctx.snapshotPngs.get(node)
  if (!png || png.length === 0) throw new Error('快照渲染结果缺失')
  const size = parseImageSize(png, 'png')
  if (!size) throw new Error('快照图片无效')
  const media = addSnapshotMedia(ctx, png)
  const { cx, cy } = displaySize(size.width / DOCX_SNAPSHOT_SCALE, size.height / DOCX_SNAPSHOT_SCALE)
  return drawingXml(ctx, media.rId, media.name, cx, cy)
}

function textElements(text: string): string {
  return text
    .replace(/\t/g, '    ')
    .split('\n')
    .map((part) => (part.length > 0 ? `<w:t xml:space="preserve">${escapeXml(part)}</w:t>` : ''))
    .join('<w:br/>')
}

function runProps(run: DocxTextRun, options: { bold?: boolean }): string {
  // 顺序遵循 CT_RPr schema：rFonts, b, i, strike, color, sz/szCs, highlight, u, shd, vertAlign。
  const props: string[] = []
  const isCode = run.code === true
  if (isCode) {
    props.push(
      '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:eastAsia="Microsoft YaHei" w:cs="Consolas"/>',
    )
  }
  if (run.bold || options.bold) props.push('<w:b/>')
  if (run.italic) props.push('<w:i/>')
  if (run.strike) props.push('<w:strike/>')
  const color = run.link ? '0969DA' : run.color ? run.color.replace('#', '').toUpperCase() : undefined
  if (color) props.push(`<w:color w:val="${color}"/>`)
  if (isCode) props.push('<w:sz w:val="20"/><w:szCs w:val="20"/>')
  if (run.highlight) props.push('<w:highlight w:val="yellow"/>')
  if (run.underline || run.link) props.push('<w:u w:val="single"/>')
  if (run.highlight) {
    props.push('<w:shd w:val="clear" w:color="auto" w:fill="FFF3A3"/>')
  } else if (isCode) {
    props.push('<w:shd w:val="clear" w:color="auto" w:fill="F6F8FA"/>')
  }
  if (run.sup) props.push('<w:vertAlign w:val="superscript"/>')
  else if (run.sub) props.push('<w:vertAlign w:val="subscript"/>')
  return props.length > 0 ? `<w:rPr>${props.join('')}</w:rPr>` : ''
}

function renderInline(ctx: BuildContext, inline: DocxInline, options: { bold?: boolean }): string {
  if (inline.type === 'text') {
    if (inline.text.length === 0) return ''
    const body = `<w:r>${runProps(inline, options)}${textElements(inline.text)}</w:r>`
    if (inline.link) {
      const rId = hyperlinkRel(ctx, inline.link)
      return `<w:hyperlink r:id="${rId}" w:history="1">${body}</w:hyperlink>`
    }
    return body
  }
  if (inline.type === 'image') return imageDrawing(ctx, inline)
  return snapshotDrawing(ctx, inline)
}

function paragraphXml(
  ctx: BuildContext,
  inlines: DocxInline[],
  options: {
    style?: string
    align?: DocxAlign | null
    bold?: boolean
    prefixRun?: string
    numPr?: string
    extraPPr?: string
  } = {},
): string {
  const pPr: string[] = []
  if (options.style) pPr.push(`<w:pStyle w:val="${options.style}"/>`)
  if (options.numPr) pPr.push(options.numPr)
  if (options.extraPPr) pPr.push(options.extraPPr)
  if (options.align) pPr.push(`<w:jc w:val="${options.align}"/>`)
  const pPrXml = pPr.length > 0 ? `<w:pPr>${pPr.join('')}</w:pPr>` : ''
  const runs = inlines.map((inline) => renderInline(ctx, inline, { bold: options.bold })).join('')
  return `<w:p>${pPrXml}${options.prefixRun ?? ''}${runs}</w:p>`
}

function codeColorAt(colors: DocxCodeColor[], position: number): string | undefined {
  const match = colors.find((entry) => entry.start <= position && position < entry.end)
  return match?.color.replace('#', '').toUpperCase()
}

function renderCodeBlock(block: Extract<DocxBlock, { type: 'code' }>): string {
  const text = block.text
  const colors = block.colors ?? []
  const boundaries = new Set<number>([0, text.length])
  for (const color of colors) {
    boundaries.add(Math.max(0, Math.min(text.length, color.start)))
    boundaries.add(Math.max(0, Math.min(text.length, color.end)))
  }
  const points = [...boundaries].sort((a, b) => a - b)
  const runs: string[] = []
  for (let index = 0; index < points.length - 1; index += 1) {
    const start = points[index]
    const end = points[index + 1]
    if (end <= start) continue
    const segment = text.slice(start, end)
    const color = codeColorAt(colors, start)
    const rPr = color ? `<w:rPr><w:color w:val="${color}"/></w:rPr>` : ''
    runs.push(`<w:r>${rPr}${textElements(segment)}</w:r>`)
  }
  return `<w:p><w:pPr><w:pStyle w:val="CodeBlock"/></w:pPr>${runs.join('')}</w:p>`
}

function renderList(ctx: BuildContext, block: Extract<DocxBlock, { type: 'list' }>): string[] {
  const numId = ctx.numbering.length + 1
  const levels: LevelFormat[] = Array.from({ length: 9 }, () => ({ ordered: block.ordered }))
  if (validListStart(block.start)) levels[0].start = block.start
  for (const item of block.items) {
    const level = Math.min(8, Math.max(0, item.level ?? 0))
    if (item.ordered !== undefined) levels[level].ordered = item.ordered
    if (validListStart(item.start)) levels[level].start = item.start
  }
  ctx.numbering.push({ numId, levels })
  return block.items.map((item) => {
    const level = item.level ?? 0
    const numPr = `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${numId}"/></w:numPr>`
    const prefix =
      item.checked === true ? '☒ ' : item.checked === false ? '☐ ' : ''
    const prefixRun =
      prefix.length > 0
        ? `<w:r><w:t xml:space="preserve">${prefix}</w:t></w:r>`
        : undefined
    return paragraphXml(ctx, item.inlines, {
      style: 'ListParagraph',
      numPr,
      prefixRun,
    })
  })
}

function renderTable(ctx: BuildContext, block: Extract<DocxBlock, { type: 'table' }>): string {
  const rows: DocxTableRow[] = block.rows
  const columnCount = rows.reduce((max, row) => Math.max(max, row.cells.length), 0)
  const columnWidth = Math.floor(9000 / Math.max(1, columnCount))
  const grid = Array.from(
    { length: columnCount },
    () => `<w:gridCol w:w="${columnWidth}"/>`,
  ).join('')
  const borders = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']
    .map((side) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="CFD6DE"/>`)
    .join('')
  const tblPr =
    `<w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>${borders}</w:tblBorders>` +
    `<w:tblCellMar><w:top w:w="60" w:type="dxa"/><w:left w:w="100" w:type="dxa"/>` +
    `<w:bottom w:w="60" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr>`
  const rowsXml = rows
    .map((row) => {
      const cells = row.cells
        .map((cell, columnIndex) => {
          const align = block.align?.[columnIndex] ?? null
          const paragraphs =
            cell.length === 0
              ? '<w:p/>'
              : paragraphXml(ctx, cell, { align, bold: row.header })
          const shade = row.header
            ? '<w:shd w:val="clear" w:color="auto" w:fill="F2F4F7"/>'
            : ''
          return `<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/>${shade}</w:tcPr>${paragraphs}</w:tc>`
        })
        .join('')
      const trPr = row.header ? '<w:trPr><w:tblHeader/></w:trPr>' : ''
      return `<w:tr>${trPr}${cells}</w:tr>`
    })
    .join('')
  return `<w:tbl>${tblPr}<w:tblGrid>${grid}</w:tblGrid>${rowsXml}</w:tbl>`
}

function renderBlock(ctx: BuildContext, block: DocxBlock, output: string[]): void {
  switch (block.type) {
    case 'paragraph':
      output.push(
        paragraphXml(ctx, block.inlines, {
          style:
            block.style === 'quote' ? 'Quote' : block.style === 'footnote' ? 'Footnote' : undefined,
        }),
      )
      break
    case 'heading':
      output.push(paragraphXml(ctx, block.inlines, { style: `Heading${block.level}` }))
      break
    case 'code':
      output.push(renderCodeBlock(block))
      break
    case 'list':
      output.push(...renderList(ctx, block))
      break
    case 'table':
      output.push(renderTable(ctx, block), '<w:p/>')
      break
    case 'image':
      output.push(
        `<w:p><w:pPr><w:jc w:val="center"/></w:pPr>${imageDrawing(ctx, block)}</w:p>`,
      )
      break
    case 'snapshot':
      output.push(
        `<w:p><w:pPr><w:jc w:val="center"/></w:pPr>${snapshotDrawing(ctx, block)}</w:p>`,
      )
      break
    case 'hr':
      output.push(
        '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="D0D7DE"/></w:pBdr></w:pPr></w:p>',
      )
      break
  }
}

function buildStylesXml(): string {
  const heading = (level: number, size: number, before: number, after: number): string =>
    `<w:style w:type="paragraph" w:styleId="Heading${level}"><w:name w:val="heading ${level}"/>` +
    `<w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>` +
    `<w:pPr><w:keepNext/><w:spacing w:before="${before}" w:after="${after}"/></w:pPr>` +
    `<w:rPr><w:b/><w:color w:val="1F2328"/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr></w:style>`
  const headings = [
    heading(1, 32, 240, 120),
    heading(2, 28, 200, 100),
    heading(3, 24, 160, 80),
    heading(4, 22, 140, 60),
    heading(5, 20, 120, 60),
    heading(6, 18, 100, 60),
  ].join('')
  return (
    XML_HEADER +
    `<w:styles xmlns:w="${NS_W}">` +
    `<w:docDefaults><w:rPrDefault><w:rPr>` +
    `<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Microsoft YaHei" w:cs="Calibri"/>` +
    `<w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults>` +
    `<w:style w:type="paragraph" w:styleId="Normal" w:default="1"><w:name w:val="Normal"/><w:qFormat/>` +
    `<w:pPr><w:spacing w:after="120" w:line="336" w:lineRule="auto"/></w:pPr>` +
    `<w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Microsoft YaHei" w:cs="Calibri"/>` +
    `<w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:style>` +
    headings +
    `<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/>` +
    `<w:pPr><w:pBdr><w:left w:val="single" w:sz="18" w:space="12" w:color="D0D7DE"/></w:pBdr>` +
    `<w:ind w:left="360"/></w:pPr><w:rPr><w:color w:val="57606A"/></w:rPr></w:style>` +
    `<w:style w:type="paragraph" w:styleId="CodeBlock"><w:name w:val="Code Block"/><w:basedOn w:val="Normal"/>` +
    `<w:pPr><w:shd w:val="clear" w:color="auto" w:fill="F6F8FA"/>` +
    `<w:spacing w:after="120" w:line="240" w:lineRule="auto"/></w:pPr>` +
    `<w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:eastAsia="Microsoft YaHei" w:cs="Consolas"/>` +
    `<w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr></w:style>` +
    `<w:style w:type="paragraph" w:styleId="Footnote"><w:name w:val="Footnote Text"/><w:basedOn w:val="Normal"/>` +
    `<w:pPr><w:spacing w:after="60" w:line="240" w:lineRule="auto"/></w:pPr>` +
    `<w:rPr><w:color w:val="57606A"/><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr></w:style>` +
    `<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/>` +
    `<w:pPr><w:spacing w:after="60"/></w:pPr></w:style>` +
    `<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/>` +
    `<w:rPr><w:color w:val="0969DA"/><w:u w:val="single"/></w:rPr></w:style>` +
    `</w:styles>`
  )
}

function levelsXml(levels: LevelFormat[]): string {
  return levels.map((entry, level) => {
    const indent = 720 + level * 360
    const formatTag = entry.ordered
      ? `<w:numFmt w:val="decimal"/><w:lvlText w:val="%${level + 1}."/>`
      : `<w:numFmt w:val="bullet"/><w:lvlText w:val="•"/>`
    return (
      `<w:lvl w:ilvl="${level}"><w:start w:val="1"/>${formatTag}<w:lvlJc w:val="left"/>` +
      `<w:pPr><w:ind w:left="${indent}" w:hanging="360"/></w:pPr>` +
      `<w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:hint="default"/></w:rPr></w:lvl>`
    )
  }).join('')
}

function buildNumberingXml(ctx: BuildContext): string {
  const abstracts: string[] = []
  const abstractIds = new Map<string, number>()
  const nums: string[] = []
  for (const entry of ctx.numbering) {
    const signature = entry.levels.map((level) => (level.ordered ? '1' : '0')).join('')
    let abstractId = abstractIds.get(signature)
    if (abstractId === undefined) {
      abstractId = abstracts.length
      abstractIds.set(signature, abstractId)
      abstracts.push(
        `<w:abstractNum w:abstractNumId="${abstractId}">` +
          `<w:multiLevelType w:val="hybridMultilevel"/>${levelsXml(entry.levels)}</w:abstractNum>`,
      )
    }
    const overrides = entry.levels
      .map((level, index) =>
        level.ordered && level.start !== undefined && level.start !== 1
          ? `<w:lvlOverride w:ilvl="${index}"><w:startOverride w:val="${level.start}"/></w:lvlOverride>`
          : '',
      )
      .join('')
    nums.push(
      `<w:num w:numId="${entry.numId}"><w:abstractNumId w:val="${abstractId}"/>${overrides}</w:num>`,
    )
  }
  return (
    XML_HEADER +
    `<w:numbering xmlns:w="${NS_W}">` +
    abstracts.join('') +
    nums.join('') +
    `</w:numbering>`
  )
}

function buildContentTypesXml(): string {
  return (
    XML_HEADER +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Default Extension="png" ContentType="image/png"/>` +
    `<Default Extension="jpeg" ContentType="image/jpeg"/>` +
    `<Default Extension="gif" ContentType="image/gif"/>` +
    `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>` +
    `<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>` +
    `<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>` +
    `</Types>`
  )
}

function buildRootRelsXml(): string {
  return (
    XML_HEADER +
    `<Relationships xmlns="${NS_PKG_REL}">` +
    `<Relationship Id="rId1" Type="${REL_OFFICE_DOCUMENT}" Target="word/document.xml"/>` +
    `</Relationships>`
  )
}

function buildDocumentRelsXml(ctx: BuildContext): string {
  const relationships = ctx.rels
    .map(
      (rel) =>
        `<Relationship Id="${rel.id}" Type="${rel.type}" Target="${escapeXml(rel.target)}"` +
        `${rel.external ? ' TargetMode="External"' : ''}/>`,
    )
    .join('')
  return XML_HEADER + `<Relationships xmlns="${NS_PKG_REL}">${relationships}</Relationships>`
}

function buildDocumentXml(bodyXml: string): string {
  return (
    XML_HEADER +
    `<w:document xmlns:w="${NS_W}" xmlns:r="${NS_R}" xmlns:wp="${NS_WP}" xmlns:a="${NS_A}" xmlns:pic="${NS_PIC}">` +
    `<w:body>${bodyXml}` +
    `<w:sectPr><w:pgSz w:w="11906" w:h="16838"/>` +
    `<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/>` +
    `</w:sectPr></w:body></w:document>`
  )
}

export function buildDocxEntries(model: DocxModel, assets: DocxBuildAssets): ZipEntry[] {
  const ctx: BuildContext = {
    media: [],
    rels: [
      { id: 'rId1', type: REL_STYLES, target: 'styles.xml' },
      { id: 'rId2', type: REL_NUMBERING, target: 'numbering.xml' },
    ],
    nextRelId: 3,
    imageCount: 0,
    snapshotCount: 0,
    docPrCount: 0,
    hyperlinks: new Map(),
    snapshotPngs: assets.snapshotPngs,
    numbering: [],
    imageMedia: new Map(),
    snapshotMedia: new Map(),
  }
  const blockXml: string[] = []
  for (const block of model.blocks) renderBlock(ctx, block, blockXml)
  return [
    { name: '[Content_Types].xml', data: Buffer.from(buildContentTypesXml(), 'utf8') },
    { name: '_rels/.rels', data: Buffer.from(buildRootRelsXml(), 'utf8') },
    { name: 'word/document.xml', data: Buffer.from(buildDocumentXml(blockXml.join('')), 'utf8') },
    { name: 'word/styles.xml', data: Buffer.from(buildStylesXml(), 'utf8') },
    { name: 'word/numbering.xml', data: Buffer.from(buildNumberingXml(ctx), 'utf8') },
    {
      name: 'word/_rels/document.xml.rels',
      data: Buffer.from(buildDocumentRelsXml(ctx), 'utf8'),
    },
    ...ctx.media,
  ]
}
