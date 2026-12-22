// @vitest-environment jsdom
import { expect, test } from 'vitest'
import { buildDocxEntries } from '../../src/main/lib/docxWriter'
import type { DocxModel, DocxSnapshotData, DocxSnapshotBlock } from '../../src/shared/docx'
import type { ZipEntry } from '../../src/main/lib/zip'
import { makePng } from '../helpers/png'

function entriesMap(entries: ZipEntry[]): Map<string, Buffer> {
  return new Map(entries.map((entry) => [entry.name, Buffer.from(entry.data)]))
}

function parseXml(xml: string): Document {
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  expect(doc.getElementsByTagName('parsererror').length).toBe(0)
  return doc
}

const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
const tinyPng = `data:image/png;base64,${TINY_PNG_BASE64}`

function assertAllXmlValid(files: Map<string, Buffer>): void {
  for (const name of [
    '[Content_Types].xml',
    '_rels/.rels',
    'word/document.xml',
    'word/styles.xml',
    'word/numbering.xml',
    'word/_rels/document.xml.rels',
  ]) {
    const content = files.get(name)
    expect(content, `${name} missing`).toBeDefined()
    parseXml(content!.toString('utf8'))
  }
}

test('标题、内联格式、转义与良构 XML', () => {
  const model: DocxModel = {
    blocks: [
      { type: 'heading', level: 1, inlines: [{ type: 'text', text: '标题 <&>' }] },
      {
        type: 'paragraph',
        inlines: [
          { type: 'text', text: '粗', bold: true },
          { type: 'text', text: '斜', italic: true },
          { type: 'text', text: '高', highlight: true },
          { type: 'text', text: '码', code: true },
          { type: 'text', text: '链', link: 'https://example.com/?a=1&b=2' },
          { type: 'text', text: '上', sup: true },
          { type: 'text', text: '下', sub: true },
          { type: 'text', text: '删', strike: true },
          { type: 'text', text: '下划', underline: true },
          { type: 'text', text: '色', color: '#CF222E' },
        ],
      },
      { type: 'paragraph', inlines: [{ type: 'text', text: '第一行\n第二行\t制表' }] },
    ],
  }
  const files = entriesMap(buildDocxEntries(model, { snapshotPngs: new Map() }))
  assertAllXmlValid(files)
  const xml = files.get('word/document.xml')!.toString('utf8')
  const doc = parseXml(xml)
  expect(xml).toContain('w:val="Heading1"')
  expect(doc.getElementsByTagName('w:t')[0].textContent).toBe('标题 <&>')
  expect(xml).toContain('<w:b/>')
  expect(xml).toContain('<w:i/>')
  expect(xml).toContain('w:highlight')
  expect(xml).toContain('FFF3A3')
  expect(xml).toContain('Consolas')
  expect(xml).toContain('<w:strike/>')
  expect(xml).toContain('w:u w:val="single"')
  expect(xml).toContain('w:val="superscript"')
  expect(xml).toContain('w:val="subscript"')
  expect(xml).toContain('w:color w:val="CF222E"')
  expect(xml).toContain('<w:br/>')
  expect(xml).toContain('    制表')
  const rels = files.get('word/_rels/document.xml.rels')!.toString('utf8')
  expect(rels).toContain('Target="https://example.com/?a=1&amp;b=2"')
  expect(rels).toContain('TargetMode="External"')
  const styles = files.get('word/styles.xml')!.toString('utf8')
  expect(styles).toContain('w:styleId="Heading1"')
  expect(styles).toContain('Microsoft YaHei')
})

test('表格、列表、任务项、引用、代码与脚注', () => {
  const model: DocxModel = {
    blocks: [
      { type: 'paragraph', style: 'quote', inlines: [{ type: 'text', text: '引用' }] },
      {
        type: 'list',
        ordered: false,
        items: [
          { inlines: [{ type: 'text', text: '项' }] },
          { inlines: [{ type: 'text', text: '完成' }], checked: true },
          { inlines: [{ type: 'text', text: '未完成' }], checked: false, level: 1 },
        ],
      },
      {
        type: 'list',
        ordered: true,
        start: 3,
        items: [{ inlines: [{ type: 'text', text: '有序' }] }],
      },
      {
        type: 'code',
        text: 'const a = 1\nreturn a',
        colors: [{ start: 0, end: 5, color: '#CF222E' }],
      },
      { type: 'paragraph', style: 'footnote', inlines: [{ type: 'text', text: '[1] 脚注' }] },
      { type: 'hr' },
      {
        type: 'table',
        align: ['left', 'right'],
        rows: [
          {
            header: true,
            cells: [[{ type: 'text', text: '名称' }], [{ type: 'text', text: '数量' }]],
          },
          {
            header: false,
            cells: [[{ type: 'text', text: '苹果' }], [{ type: 'text', text: '3' }]],
          },
        ],
      },
    ],
  }
  const files = entriesMap(buildDocxEntries(model, { snapshotPngs: new Map() }))
  assertAllXmlValid(files)
  const xml = files.get('word/document.xml')!.toString('utf8')
  const doc = parseXml(xml)
  expect(xml).toContain('<w:tbl>')
  expect(xml).toContain('F2F4F7')
  expect(xml).toContain('w:jc w:val="right"')
  expect(xml).toContain('w:tblHeader')
  expect(xml).toContain('w:val="Quote"')
  expect(xml).toContain('w:val="CodeBlock"')
  expect(xml).toContain('w:val="Footnote"')
  expect(xml).toContain('<w:br/>')
  expect(xml).toContain('w:color w:val="CF222E"')
  expect(xml).toContain('☒ ')
  expect(xml).toContain('☐ ')
  expect(xml).toContain('<w:numPr>')
  expect(xml).toContain('w:pBdr')
  const texts = Array.from(doc.getElementsByTagName('w:t')).map((node) => node.textContent)
  expect(texts.join('')).toContain('☒ 完成')
  expect(texts.join('')).toContain('☐ 未完成')
  const numbering = files.get('word/numbering.xml')!.toString('utf8')
  expect(numbering).toContain('w:val="bullet"')
  expect(numbering).toContain('w:val="decimal"')
  expect(numbering).toContain('w:startOverride w:val="3"')
  expect(xml).toContain('w:ilvl w:val="1"')
})

test('图片与快照写入媒体并限制宽度；行内图片保留在表格/列表/标题中', () => {
  const inlineImagePng = `data:image/png;base64,${makePng(10, 10).toString('base64')}`
  const widePng = `data:image/png;base64,${makePng(1000, 100).toString('base64')}`
  const snapParagraph: DocxSnapshotData = {
    type: 'snapshot',
    kind: 'math',
    html: '<div id="docx-snapshot">a</div>',
    alt: '公式',
  }
  const snapHeading: DocxSnapshotData = {
    type: 'snapshot',
    kind: 'raster',
    html: '<div id="docx-snapshot">b</div>',
    alt: '图片',
  }
  const snapList: DocxSnapshotData = {
    type: 'snapshot',
    kind: 'math',
    html: '<div id="docx-snapshot">c</div>',
    alt: '公式',
  }
  const snapTableCell: DocxSnapshotData = {
    type: 'snapshot',
    kind: 'math',
    html: '<div id="docx-snapshot">d</div>',
    alt: '公式',
  }
  const snapBlock: DocxSnapshotBlock = {
    type: 'snapshot',
    kind: 'mermaid',
    html: '<div id="docx-snapshot">e</div>',
    alt: 'Mermaid 图表',
  }
  const snapshotPngs = new Map<DocxSnapshotData | DocxSnapshotBlock, Buffer>([
    [snapParagraph, makePng(200, 100)],
    [snapHeading, makePng(20, 20)],
    [snapList, makePng(30, 20)],
    [snapTableCell, makePng(40, 20)],
    [snapBlock, makePng(60, 30)],
  ])
  const model: DocxModel = {
    blocks: [
      {
        type: 'paragraph',
        inlines: [
          { type: 'text', text: '前' },
          { type: 'image', dataUrl: inlineImagePng, alt: '点' },
          snapParagraph,
        ],
      },
      {
        type: 'heading',
        level: 2,
        inlines: [{ type: 'text', text: '标' }, { type: 'image', dataUrl: inlineImagePng }, snapHeading],
      },
      {
        type: 'list',
        ordered: true,
        items: [{ inlines: [{ type: 'text', text: '项' }, snapList] }],
      },
      {
        type: 'table',
        rows: [
          {
            header: false,
            cells: [
              [
                { type: 'text', text: '格' },
                { type: 'image', dataUrl: inlineImagePng },
                snapTableCell,
              ],
            ],
          },
        ],
      },
      { type: 'image', dataUrl: widePng, alt: '宽图' },
      snapBlock,
    ],
  }
  const files = entriesMap(buildDocxEntries(model, { snapshotPngs }))
  assertAllXmlValid(files)
  for (let index = 1; index <= 2; index += 1) {
    expect(files.has(`word/media/image${index}.png`)).toBe(true)
  }
  for (let index = 1; index <= 5; index += 1) {
    expect(files.has(`word/media/snapshot${index}.png`)).toBe(true)
  }
  const xml = files.get('word/document.xml')!.toString('utf8')
  const doc = parseXml(xml)
  expect(xml).toContain('<wp:extent cx="952500" cy="476250"/>')
  expect(xml).toContain('<wp:extent cx="5731510" cy="573151"/>')
  const contentTypes = files.get('[Content_Types].xml')!.toString('utf8')
  expect(contentTypes).toContain('image/png')
  expect(contentTypes).toContain('image/jpeg')
  expect(contentTypes).toContain('image/gif')

  const relsXml = files.get('word/_rels/document.xml.rels')!.toString('utf8')
  const relDoc = parseXml(relsXml)
  const relTargets = new Map<string, string>()
  for (const rel of Array.from(relDoc.getElementsByTagName('Relationship'))) {
    relTargets.set(rel.getAttribute('Id')!, rel.getAttribute('Target')!)
  }
  const drawOrder = Array.from(xml.matchAll(/r:embed="(rId\d+)"/g)).map((m) => relTargets.get(m[1]))
  expect(drawOrder).toEqual([
    'media/image1.png',
    'media/snapshot1.png',
    'media/image1.png',
    'media/snapshot2.png',
    'media/snapshot3.png',
    'media/image1.png',
    'media/snapshot4.png',
    'media/image2.png',
    'media/snapshot5.png',
  ])
  const drawingCount = Array.from(doc.getElementsByTagName('w:drawing')).length
  expect(drawingCount).toBe(9)
  const heading = Array.from(doc.getElementsByTagName('w:p')).find((p) => p.textContent?.includes('标'))
  expect(heading).toBeDefined()
  expect(heading!.getElementsByTagName('w:drawing').length).toBe(2)
  const table = doc.getElementsByTagName('w:tbl')[0]
  expect(table.getElementsByTagName('w:drawing').length).toBe(2)
  const listParagraph = Array.from(doc.getElementsByTagName('w:p')).find((p) =>
    p.textContent?.includes('项'),
  )
  expect(listParagraph!.getElementsByTagName('w:drawing').length).toBe(1)
  const docPrIds = Array.from(xml.matchAll(/<wp:docPr id="(\d+)"/g)).map((m) => Number(m[1]))
  expect(new Set(docPrIds).size).toBe(docPrIds.length)
})

test('缺失快照或无效图片 data URL 抛错', () => {
  const snap: DocxSnapshotData = {
    type: 'snapshot',
    kind: 'math',
    html: '<div id="docx-snapshot">x</div>',
    alt: '公式',
  }
  const model: DocxModel = {
    blocks: [{ type: 'paragraph', inlines: [snap] }],
  }
  expect(() => buildDocxEntries(model, { snapshotPngs: new Map() })).toThrow()
  const badImage: DocxModel = {
    blocks: [{ type: 'image', dataUrl: 'data:image/png;base64,AAAA' }],
  }
  expect(() => buildDocxEntries(badImage, { snapshotPngs: new Map() })).toThrow()
})

test('run 属性顺序符合 schema，上下标只输出一个，非法 XML 字符被移除', () => {
  const model: DocxModel = {
    blocks: [
      {
        type: 'paragraph',
        inlines: [
          {
            type: 'text',
            text: '高下链',
            highlight: true,
            underline: true,
            link: 'https://example.com',
          },
          { type: 'text', text: '上下', sup: true, sub: true },
          { type: 'text', text: '控制\uFFFE\uFFFF' },
        ],
      },
    ],
  }
  const files = entriesMap(buildDocxEntries(model, { snapshotPngs: new Map() }))
  assertAllXmlValid(files)
  const xml = files.get('word/document.xml')!.toString('utf8')
  const doc = parseXml(xml)
  const rPr = doc.getElementsByTagName('w:rPr')[0]
  const children = Array.from(rPr.children).map((child) => child.tagName)
  expect(children.indexOf('w:highlight')).toBeLessThan(children.indexOf('w:u'))
  expect(children.indexOf('w:u')).toBeLessThan(children.indexOf('w:shd'))
  expect(xml.match(/<w:vertAlign/g)).toHaveLength(1)
  expect(xml).not.toContain('\uFFFE')
  expect(xml).not.toContain('\uFFFF')
})

test('相同图片与快照内容只写入一份媒体并复用关系', () => {
  const imageUrl = `data:image/png;base64,${makePng(10, 10).toString('base64')}`
  const snapA: DocxSnapshotData = {
    type: 'snapshot',
    kind: 'math',
    html: '<div id="docx-snapshot">a</div>',
    alt: '公式',
  }
  const snapB: DocxSnapshotData = {
    type: 'snapshot',
    kind: 'math',
    html: '<div id="docx-snapshot">b</div>',
    alt: '公式',
  }
  const png = makePng(20, 10)
  const model: DocxModel = {
    blocks: [
      {
        type: 'paragraph',
        inlines: [
          { type: 'image', dataUrl: imageUrl },
          { type: 'image', dataUrl: imageUrl },
        ],
      },
      { type: 'paragraph', inlines: [snapA, snapB] },
    ],
  }
  const files = entriesMap(
    buildDocxEntries(model, {
      snapshotPngs: new Map([
        [snapA, png],
        [snapB, png],
      ]),
    }),
  )
  const media = [...files.keys()].filter((name) => name.startsWith('word/media/'))
  expect(media).toEqual(['word/media/image1.png', 'word/media/snapshot1.png'])
  const xml = files.get('word/document.xml')!.toString('utf8')
  const embeds = [...xml.matchAll(/r:embed="(rId\d+)"/g)].map((match) => match[1])
  const rels = files.get('word/_rels/document.xml.rels')!.toString('utf8')
  const targets = embeds.map(
    (id) => new RegExp(`Id="${id}"[^>]*Target="([^"]+)"`).exec(rels)?.[1],
  )
  expect(targets).toEqual([
    'media/image1.png',
    'media/image1.png',
    'media/snapshot1.png',
    'media/snapshot1.png',
  ])
})

test('长图限制高度、页面版心可容纳最大宽度，并保持 XML 合法', () => {
  const tallPng = `data:image/png;base64,${makePng(100, 2000).toString('base64')}`
  const model: DocxModel = {
    blocks: [
      { type: 'image', dataUrl: tallPng, alt: '长图' },
      {
        type: 'list',
        ordered: true,
        start: 5,
        items: [{ inlines: [{ type: 'text', text: '项' }] }],
      },
    ],
  }
  const files = entriesMap(buildDocxEntries(model, { snapshotPngs: new Map() }))
  assertAllXmlValid(files)
  const xml = files.get('word/document.xml')!.toString('utf8')
  expect(xml).toContain('<wp:extent cx="425000" cy="8500000"/>')
  expect(xml).toContain('w:left="1440"')
  expect(xml).toContain('w:right="1440"')
  const numbering = files.get('word/numbering.xml')!.toString('utf8')
  expect(numbering).toContain('w:startOverride w:val="5"')
})
