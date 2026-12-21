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
