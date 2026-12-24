import { expect, test } from 'vitest'
import { parseDocxExportRequest } from '../../src/main/lib/docxValidation'
import type { DocxBlock } from '../../src/shared/docx'

const paragraph = (text = 'x'): DocxBlock => ({ type: 'paragraph', inlines: [{ type: 'text', text }] })
const request = (model = { blocks: [paragraph()] }) => ({ model, defaultName: 'note.docx' })

test('接受合法请求', () => {
  expect(parseDocxExportRequest(request())).not.toBeNull()
  const rich = {
    blocks: [
      {
        type: 'table',
        align: ['right', null],
        rows: [
          {
            header: true,
            cells: [[{ type: 'text', text: 'a', bold: true, link: 'https://example.com' }]],
          },
        ],
      },
    ],
  }
  expect(parseDocxExportRequest({ model: rich, defaultName: 'a.docx', directory: 'C:\\Notes' })).not.toBeNull()
})

test('拒绝畸形字段与非法协议', () => {
  expect(parseDocxExportRequest(null)).toBeNull()
  expect(parseDocxExportRequest({ model: { blocks: [] }, defaultName: '' })).toBeNull()
  expect(
    parseDocxExportRequest({ model: { blocks: [{ type: 'heading', level: 7, inlines: [] }] }, defaultName: 'a' }),
  ).toBeNull()
  expect(
    parseDocxExportRequest({
      model: { blocks: [{ type: 'paragraph', inlines: [{ type: 'text', text: 'x', link: 'javascript:alert(1)' }] }] },
      defaultName: 'a',
    }),
  ).toBeNull()
  expect(
    parseDocxExportRequest({
      model: { blocks: [{ type: 'paragraph', inlines: [{ type: 'text', text: 'x', color: 'red' }] }] },
      defaultName: 'a',
    }),
  ).toBeNull()
})

test('拒绝非 data 图片与带脚本/事件属性的快照', () => {
  const badImage = { blocks: [{ type: 'image', dataUrl: 'https://x/y.png' }] }
  expect(parseDocxExportRequest({ model: badImage, defaultName: 'a' })).toBeNull()
  const svgAsImage = { blocks: [{ type: 'image', dataUrl: 'data:image/svg+xml;base64,PHN2Zz4=' }] }
  expect(parseDocxExportRequest({ model: svgAsImage, defaultName: 'a' })).toBeNull()
  const script = { blocks: [{ type: 'snapshot', kind: 'math', html: '<script>alert(1)</script>', alt: '公式' }] }
  expect(parseDocxExportRequest({ model: script, defaultName: 'a' })).toBeNull()
  const handler = {
    blocks: [{ type: 'snapshot', kind: 'mermaid', html: '<div onerror="x"></div>', alt: '图' }],
  }
  expect(parseDocxExportRequest({ model: handler, defaultName: 'a' })).toBeNull()
})

test('接受 plantuml 快照并保持快照安全校验', () => {
  const snapshot = (html: string) => ({
    model: { blocks: [{ type: 'snapshot', kind: 'plantuml', html, alt: 'PlantUML 图表' }] },
    defaultName: 'a',
  })
  expect(
    parseDocxExportRequest(
      snapshot(
        '<div class="plantuml-diagram"><img src="data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=" alt="PlantUML 图表"></div>',
      ),
    ),
  ).not.toBeNull()
  expect(parseDocxExportRequest(snapshot('<script>alert(1)</script>'))).toBeNull()
  expect(
    parseDocxExportRequest(snapshot('<div class="plantuml-diagram" onclick="alert(1)"></div>')),
  ).toBeNull()
})

test('拒绝超限模型与文本', () => {
  expect(
    parseDocxExportRequest({
      model: { blocks: Array.from({ length: 20001 }, () => paragraph()) },
      defaultName: 'a',
    }),
  ).toBeNull()
  expect(
    parseDocxExportRequest({ model: { blocks: [paragraph('x'.repeat(2_000_001))] }, defaultName: 'a' }),
  ).toBeNull()
})

test('拒绝不安全列表起点与同时设置上下标的文本', () => {
  const listWithStart = (start: number) => ({
    model: { blocks: [{ type: 'list', ordered: true, start, items: [] }] },
    defaultName: 'a',
  })
  expect(parseDocxExportRequest(listWithStart(1e21))).toBeNull()
  expect(parseDocxExportRequest(listWithStart(2_147_483_648))).toBeNull()
  expect(parseDocxExportRequest(listWithStart(2_147_483_647))).not.toBeNull()
  const both = {
    model: {
      blocks: [{ type: 'paragraph', inlines: [{ type: 'text', text: 'x', sup: true, sub: true }] }],
    },
    defaultName: 'a',
  }
  expect(parseDocxExportRequest(both)).toBeNull()
})

test('统计表格行/单元格/列表项/对齐项并限制媒体总量', () => {
  const rows = Array.from({ length: 100001 }, () => ({ header: false, cells: [[]] }))
  expect(
    parseDocxExportRequest({ model: { blocks: [{ type: 'table', rows }] }, defaultName: 'a' }),
  ).toBeNull()
  const items = Array.from({ length: 200000 }, () => ({ inlines: [] }))
  expect(
    parseDocxExportRequest({ model: { blocks: [{ type: 'list', ordered: false, items }] }, defaultName: 'a' }),
  ).toBeNull()
  const tinyImage = 'data:image/png;base64,AAAA'
  const imageBlocks = Array.from({ length: 2001 }, () => ({
    type: 'paragraph',
    inlines: [{ type: 'image', dataUrl: tinyImage }],
  }))
  expect(parseDocxExportRequest({ model: { blocks: imageBlocks }, defaultName: 'a' })).toBeNull()
  const hugeSnapshotHtml = `<div>${'x'.repeat(999_988)}</div>`
  const snapshotBlocks = Array.from({ length: 21 }, () => ({
    type: 'snapshot',
    kind: 'math',
    html: hugeSnapshotHtml,
    alt: '公式',
  }))
  expect(
    parseDocxExportRequest({ model: { blocks: snapshotBlocks }, defaultName: 'a' }),
  ).toBeNull()
})

test('快照 HTML 单条上限提高到 12M，总量超过 16M 仍拒绝', () => {
  const htmlOf = (length: number) => `<div>${'x'.repeat(length - 11)}</div>`
  const requestOf = (htmls: string[]) => ({
    model: {
      blocks: htmls.map((html) => ({
        type: 'snapshot' as const,
        kind: 'plantuml' as const,
        html,
        alt: 'PlantUML 图表',
      })),
    },
    defaultName: 'a',
  })
  expect(parseDocxExportRequest(requestOf([htmlOf(12_000_000)]))).not.toBeNull()
  expect(parseDocxExportRequest(requestOf([htmlOf(12_000_001)]))).toBeNull()
  expect(parseDocxExportRequest(requestOf([htmlOf(8_000_000), htmlOf(8_000_000)]))).not.toBeNull()
  expect(parseDocxExportRequest(requestOf([htmlOf(8_000_000), htmlOf(8_000_001)]))).toBeNull()
})

test('快照安全检查拒绝绕过写法、危险标签与远程资源，但放行普通文本', () => {
  const snapshot = (html: string) => ({
    model: { blocks: [{ type: 'snapshot', kind: 'math', html, alt: '公式' }] },
    defaultName: 'a',
  })
  for (const html of [
    '<svg/onload=alert(1)></svg>',
    '<img/src=x/onerror=alert(1)>',
    '<iframe srcdoc="&lt;script&gt;alert(1)&lt;/script&gt;"></iframe>',
    '<img src="https://evil.example/a.png">',
    '<div style="background:url(https://evil.example/a.png)"></div>',
    '<style>@import url(https://evil.example/a.css);</style>',
    '<a href="javascript:alert(1)">x</a>',
    '<div style="background:url(//evil.example/a.png)"></div>',
    '<meta http-equiv="refresh" content="0;url=https://evil.example">',
    '<script/x>alert(1)</script>',
  ]) {
    expect(parseDocxExportRequest(snapshot(html)), html).toBeNull()
  }
  expect(
    parseDocxExportRequest(
      snapshot(
        '<!doctype html><html><head><meta charset="utf-8"><style>#docx-snapshot{color:red}</style></head><body><div id="docx-snapshot"><span>javascript: alert(1)</span><span>onload=1</span><svg viewBox="0 0 10 10"><use href="#a"/><image href="data:image/png;base64,AAAA"/></svg></div></body></html>',
      ),
    ),
  ).not.toBeNull()
})
