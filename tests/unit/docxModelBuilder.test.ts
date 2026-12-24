// @vitest-environment jsdom
import { expect, test } from 'vitest'
import { htmlToDocxModel } from '../../src/renderer/src/export/docxModel'
import { buildDocxModel } from '../../src/renderer/src/export/buildExportDocument'
import { renderExportBody, type ExportAssets } from '../../src/renderer/src/export/markdownToHtml'
import { parseDocxExportRequest } from '../../src/main/lib/docxValidation'
import type { DocxBlock, DocxInline } from '../../src/shared/docx'

const TINY_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
const SVG_DATA_URL = `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg"></svg>')}`

const stubAssets: ExportAssets = {
  resolveImage: async (src) => (src === 'assets/a.png' ? TINY_PNG : null),
  renderMermaid: async () => ({ ok: true, svg: '<svg id="m"></svg>' }),
  renderPlantUml: async (source) =>
    source.includes('bad')
      ? { ok: false, kind: 'syntax', message: 'Parse error' }
      : { ok: true, svg: '<svg id="p"><text>中文</text></svg>' },
}

const svgAssets: ExportAssets = {
  resolveImage: async (src) => {
    if (src === 'assets/a.png') return TINY_PNG
    if (src === 'assets/v.svg') return SVG_DATA_URL
    return null
  },
  renderMermaid: async () => ({ ok: true, svg: '<svg id="m"></svg>' }),
  renderPlantUml: async (source) =>
    source.includes('bad')
      ? { ok: false, kind: 'syntax', message: 'Parse error' }
      : { ok: true, svg: '<svg id="p"><text>中文</text></svg>' },
}

function textOf(inlines: DocxInline[]): string {
  return inlines.map((inline) => (inline.type === 'text' ? inline.text : '')).join('')
}

test('标题、段落格式、引用、列表/任务项、表格与对齐', async () => {
  const html = await renderExportBody(
    '# 标题\n\n正文**粗**~~删~~`c`[链](https://example.com)==亮==<u>下</u>H<sub>2</sub>O\n\n> 引用\n\n- 项\n- [x] 完成\n\n| 名称 | 数量 |\n| --- | ---: |\n| 苹果 | 3 |\n\n---\n',
    stubAssets,
  )
  const model = htmlToDocxModel(html)
  expect(model.blocks.map((block) => block.type)).toEqual([
    'heading',
    'paragraph',
    'paragraph',
    'list',
    'table',
    'hr',
  ])
  const heading = model.blocks[0] as Extract<DocxBlock, { type: 'heading' }>
  expect(heading.level).toBe(1)
  expect(textOf(heading.inlines)).toBe('标题')
  const p = model.blocks[1] as Extract<DocxBlock, { type: 'paragraph' }>
  expect(p.inlines.find((i) => i.type === 'text' && i.text.includes('粗'))).toMatchObject({
    bold: true,
  })
  expect(p.inlines.find((i) => i.type === 'text' && i.text.includes('删'))).toMatchObject({
    strike: true,
  })
  expect(p.inlines.find((i) => i.type === 'text' && i.text.includes('c'))).toMatchObject({
    code: true,
  })
  expect(p.inlines.find((i) => i.type === 'text' && i.text.includes('链'))).toMatchObject({
    link: 'https://example.com',
  })
  expect(p.inlines.find((i) => i.type === 'text' && i.text.includes('亮'))).toMatchObject({
    highlight: true,
  })
  expect(p.inlines.find((i) => i.type === 'text' && i.text.includes('下'))).toMatchObject({
    underline: true,
  })
  expect(textOf(p.inlines)).toBe('正文粗删c链亮下H2O')
  expect(p.inlines.some((i) => i.type === 'text' && i.sub === true && i.text.includes('2'))).toBe(
    true,
  )
  const quote = model.blocks[2] as Extract<DocxBlock, { type: 'paragraph' }>
  expect(quote.style).toBe('quote')
  expect(textOf(quote.inlines)).toBe('引用')
  const list = model.blocks[3] as Extract<DocxBlock, { type: 'list' }>
  expect(list.ordered).toBe(false)
  expect(list.items[0].checked).toBeUndefined()
  expect(textOf(list.items[0].inlines)).toBe('项')
  expect(list.items.some((item) => item.checked === true && textOf(item.inlines) === '完成')).toBe(
    true,
  )
  const table = model.blocks[4] as Extract<DocxBlock, { type: 'table' }>
  expect(table.rows[0].header).toBe(true)
  expect(table.align?.[1]).toBe('right')
  expect(table.rows[1].cells[0].map((i) => (i.type === 'text' ? i.text : ''))).toEqual(['苹果'])
  expect(table.rows[1].cells[1].some((i) => i.type === 'text' && i.text === '3')).toBe(true)
})

test('公式、Mermaid、图片与 SVG 映射为块级/行内快照或图片', async () => {
  const html = await renderExportBody(
    '行内 $a^2$ 文\n\n$$\nE\n$$\n\n```mermaid\ngraph TD\n A-->B\n```\n\n![点](assets/a.png)\n\n![矢量](assets/v.svg)\n',
    svgAssets,
  )
  const model = htmlToDocxModel(html)
  expect(model.blocks.map((block) => block.type)).toEqual([
    'paragraph',
    'snapshot',
    'snapshot',
    'image',
    'snapshot',
  ])
  const paragraph = model.blocks[0] as Extract<DocxBlock, { type: 'paragraph' }>
  const inlineSnap = paragraph.inlines.find((i) => i.type === 'snapshot')
  expect(inlineSnap).toMatchObject({ type: 'snapshot', kind: 'math', alt: '公式' })
  expect((inlineSnap as { html: string }).html).toContain('id="docx-snapshot"')
  expect((inlineSnap as { html: string }).html).toContain('<style>')
  expect((inlineSnap as { html: string }).html.startsWith('<!doctype html>')).toBe(true)
  expect(textOf(paragraph.inlines)).toContain('行内 ')
  expect(textOf(paragraph.inlines)).toContain(' 文')
  const mathBlock = model.blocks[1] as Extract<DocxBlock, { type: 'snapshot' }>
  expect(mathBlock).toMatchObject({ kind: 'mathBlock', alt: '公式' })
  expect(mathBlock.html).toContain('id="docx-snapshot"')
  const mermaid = model.blocks[2] as Extract<DocxBlock, { type: 'snapshot' }>
  expect(mermaid).toMatchObject({ kind: 'mermaid', alt: 'Mermaid 图表' })
  const image = model.blocks[3] as Extract<DocxBlock, { type: 'image' }>
  expect(image.dataUrl).toBe(TINY_PNG)
  const raster = model.blocks[4] as Extract<DocxBlock, { type: 'snapshot' }>
  expect(raster).toMatchObject({ kind: 'raster', alt: '矢量' })
  expect(raster.html).toContain('image/svg+xml')
})

test('PlantUML 映射为 plantuml 快照，语法错误转为文本段落', async () => {
  const html = await renderExportBody(
    '```plantuml\n@startuml\nAlice -> 张三 : 你好\n@enduml\n```\n\n```plantuml\nbad\n```\n',
    stubAssets,
  )
  const model = htmlToDocxModel(html)
  expect(model.blocks.map((block) => block.type)).toEqual(['snapshot', 'paragraph'])
  const snapshot = model.blocks[0] as Extract<DocxBlock, { type: 'snapshot' }>
  expect(snapshot).toMatchObject({ type: 'snapshot', kind: 'plantuml', alt: 'PlantUML 图表' })
  expect(snapshot.html).toContain('id="docx-snapshot"')
  expect(snapshot.html).toContain('<div class="plantuml-diagram">')
  expect(snapshot.html).toContain('data:image/svg+xml;base64,')
  const error = model.blocks[1] as Extract<DocxBlock, { type: 'paragraph' }>
  expect(textOf(error.inlines)).toBe('PlantUML 渲染失败：Parse error')
  expect(parseDocxExportRequest({ model, defaultName: 'note.docx' })).not.toBeNull()
})

test('超过 1M 字符的大型 PlantUML 快照可被 Word 导出请求接受', () => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg">${'x'.repeat(900_000)}</svg>`
  const base64 = Buffer.from(svg, 'utf8').toString('base64')
  expect(base64.length).toBeGreaterThan(1_200_000)
  const html = `<div class="plantuml-diagram"><img src="data:image/svg+xml;base64,${base64}" alt="PlantUML 图表"></div>`
  const model = htmlToDocxModel(html)
  expect(model.blocks).toHaveLength(1)
  const snapshot = model.blocks[0] as Extract<DocxBlock, { type: 'snapshot' }>
  expect(snapshot).toMatchObject({ type: 'snapshot', kind: 'plantuml', alt: 'PlantUML 图表' })
  expect(snapshot.html.length).toBeGreaterThan(1_000_000)
  expect(parseDocxExportRequest({ model, defaultName: 'large.docx' })).not.toBeNull()
})

test('表格单元格、标题、列表项中的行内公式与图片保留在原文字流中', async () => {
  const html = await renderExportBody(
    '# 标题 $x$\n\n- 项 ![点](assets/a.png)\n\n| 公式 |\n| --- |\n| $y$ |\n',
    svgAssets,
  )
  const model = htmlToDocxModel(html)
  const heading = model.blocks[0] as Extract<DocxBlock, { type: 'heading' }>
  expect(heading.inlines[heading.inlines.length - 1]).toMatchObject({
    type: 'snapshot',
    kind: 'math',
  })
  expect(textOf(heading.inlines)).toBe('标题 ')
  const list = model.blocks[1] as Extract<DocxBlock, { type: 'list' }>
  expect(textOf(list.items[0].inlines)).toBe('项 ')
  expect(list.items[0].inlines.some((i) => i.type === 'image')).toBe(true)
  const table = model.blocks[2] as Extract<DocxBlock, { type: 'table' }>
  const cell = table.rows[1].cells[0]
  expect(textOf(cell)).toBe('')
  expect(cell.some((i) => i.type === 'snapshot' && i.kind === 'math')).toBe(true)
})

test('脚注成段且跳过回链，占位图片保留文字', async () => {
  const html = await renderExportBody(
    '正文[^a]。\n\n[^a]: 脚注甲\n\n![缺](assets/missing.png)\n',
    stubAssets,
  )
  const model = htmlToDocxModel(html)
  const footnote = model.blocks.find(
    (block) => block.type === 'paragraph' && block.style === 'footnote',
  ) as Extract<DocxBlock, { type: 'paragraph' }> | undefined
  expect(footnote).toBeDefined()
  expect(textOf(footnote!.inlines)).toContain('脚注甲')
  expect(textOf(footnote!.inlines)).toContain('[1] ')
  expect(textOf(footnote!.inlines)).not.toContain('↩')
  const placeholder = model.blocks.find(
    (block) => block.type === 'paragraph' && textOf(block.inlines).includes('missing.png'),
  )
  expect(placeholder).toBeDefined()
})

test('代码块颜色区间、details 摘要加粗与有序列表起点', async () => {
  const html = await renderExportBody(
    '```js\nconst x = 1\n```\n\n<details>\n<summary>点击展开</summary>\n\n折叠内容\n\n</details>\n\n3. 甲\n4. 乙\n',
    stubAssets,
  )
  const model = htmlToDocxModel(html)
  const code = model.blocks[0] as Extract<DocxBlock, { type: 'code' }>
  expect(code.text).toContain('const x = 1')
  const keyword = code.colors?.find((entry) => code.text.slice(entry.start, entry.end) === 'const')
  expect(keyword?.color.toLowerCase()).toBe('#cf222e')
  const number = code.colors?.find((entry) => code.text.slice(entry.start, entry.end) === '1')
  expect(number?.color.toLowerCase()).toBe('#8250df')
  const summary = model.blocks.find(
    (block) => block.type === 'paragraph' && textOf(block.inlines) === '点击展开',
  ) as Extract<DocxBlock, { type: 'paragraph' }>
  expect(summary.inlines.every((i) => i.type === 'text' && i.bold === true)).toBe(true)
  expect(
    model.blocks.some(
      (block) => block.type === 'paragraph' && textOf(block.inlines).includes('折叠内容'),
    ),
  ).toBe(true)
  const ordered = model.blocks.find((block) => block.type === 'list') as Extract<
    DocxBlock,
    { type: 'list' }
  >
  expect(ordered.ordered).toBe(true)
  expect(ordered.start).toBe(3)
  expect(ordered.items.map((item) => textOf(item.inlines))).toEqual(['甲', '乙'])
})

test('buildDocxModel 复用 Markdown 到导出正文管线', async () => {
  const model = await buildDocxModel({
    markdown: '# 标题\n\n正文**粗**',
    title: '标题',
    documentPath: null,
    pendingAssetsDir: null,
  })
  expect(model.blocks.map((block) => block.type)).toEqual(['heading', 'paragraph'])
  expect(model.blocks[1].type === 'paragraph' && textOf(model.blocks[1].inlines)).toBe('正文粗')
})

test('嵌套列表保留内层编号与起点', () => {
  const model = htmlToDocxModel(
    '<ul><li>外<ol start="3"><li>内甲</li><li>内乙</li></ol></li><li>外二</li></ul>',
  )
  const list = model.blocks[0] as Extract<DocxBlock, { type: 'list' }>
  expect(list.ordered).toBe(false)
  const nested = list.items.filter((item) => item.level === 1)
  expect(nested.map((item) => [item.ordered, item.start])).toEqual([
    [true, 3],
    [true, 3],
  ])
  expect(list.items.filter((item) => (item.level ?? 0) === 0).map((item) => textOf(item.inlines))).toEqual([
    '外',
    '外二',
  ])
})

test('嵌套表格只取直属行，div 中的块级图片保持块级', () => {
  const tableModel = htmlToDocxModel(
    '<table><tbody><tr><td>甲</td></tr><tr><td><table><tr><td>内</td></tr></table></td></tr></tbody></table>',
  )
  const table = tableModel.blocks[0] as Extract<DocxBlock, { type: 'table' }>
  expect(table.rows.length).toBe(2)
  const imageModel = htmlToDocxModel(`<div><img src="${TINY_PNG}" alt="图"></div>`)
  expect(imageModel.blocks[0]).toMatchObject({ type: 'image', alt: '图' })
})

test('真实公式/Mermaid 快照 HTML 能通过导出请求的安全校验', async () => {
  const html = await renderExportBody(
    '行内 $a^2$\n\n$$\nE=mc^2\n$$\n\n```mermaid\ngraph TD\n A-->B\n```\n',
    stubAssets,
  )
  const model = htmlToDocxModel(html)
  expect(model.blocks.some((block) => block.type === 'snapshot')).toBe(true)
  expect(parseDocxExportRequest({ model, defaultName: 't.docx' })).not.toBeNull()
})
