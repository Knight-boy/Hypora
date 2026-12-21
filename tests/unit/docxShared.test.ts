import { expect, test } from 'vitest'
import { collectSnapshots, type DocxModel, type DocxSnapshotData, type DocxSnapshotBlock } from '../../src/shared/docx'

test('collectSnapshots 按出现顺序返回块级与行内快照引用', () => {
  const inlineSnap: DocxSnapshotData = { type: 'snapshot', kind: 'math', html: '<p>1</p>', alt: '公式' }
  const blockSnap: DocxSnapshotBlock = { type: 'snapshot', kind: 'mermaid', html: '<p>2</p>', alt: 'Mermaid 图表' }
  const model: DocxModel = {
    blocks: [
      { type: 'heading', level: 1, inlines: [{ type: 'text', text: '标' }, inlineSnap] },
      { type: 'list', ordered: false, items: [{ inlines: [{ type: 'text', text: '项' }] }] },
      blockSnap,
      { type: 'table', rows: [{ header: false, cells: [[{ type: 'text', text: 'x' }]] }] },
    ],
  }
  const snaps = collectSnapshots(model)
  expect(snaps).toHaveLength(2)
  expect(snaps[0]).toBe(inlineSnap)
  expect(snaps[1]).toBe(blockSnap)
})
