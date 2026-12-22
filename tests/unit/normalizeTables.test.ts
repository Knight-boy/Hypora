// @vitest-environment jsdom
import { expect, test } from 'vitest'
import { normalizePastedTableHtml } from '../../src/renderer/src/editor/paste/normalizeTables'

function parse(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html')
}

function tableOf(html: string): HTMLTableElement {
  const table = parse(html).querySelector('table')
  expect(table).not.toBeNull()
  return table as HTMLTableElement
}

function rowCells(table: HTMLTableElement): HTMLTableCellElement[][] {
  return Array.from(table.rows).map((row) => Array.from(row.cells))
}

test('非表格 HTML 原样返回', () => {
  const html = '<p>普通 <strong>段落</strong></p>'
  expect(normalizePastedTableHtml(html)).toBe(html)
})

test('colspan/rowspan 展开为矩形网格且内容不丢', () => {
  const html =
    '<table><tbody>' +
    '<tr><td colspan="2">A</td><td>B</td></tr>' +
    '<tr><td rowspan="2">C</td><td>D</td><td>E</td></tr>' +
    '<tr><td>F</td><td>G</td></tr>' +
    '</tbody></table>'
  const cells = rowCells(tableOf(normalizePastedTableHtml(html)))
  expect(cells).toHaveLength(3)
  for (const row of cells) expect(row).toHaveLength(3)
  const text = cells.flat().map((cell) => cell.textContent)
  for (const value of ['A', 'B', 'C', 'D', 'E', 'F', 'G']) expect(text).toContain(value)
  expect(text.filter((value) => value === 'A')).toHaveLength(1)
  expect(text.filter((value) => value === 'C')).toHaveLength(1)
})

test('单元格内的块级内容压平为带换行的行内内容', () => {
  const html =
    '<table><tr><td><p>第一段</p><ul><li>项目一</li><li>项目二</li></ul><h3>标题</h3></td></tr></table>'
  const cell = rowCells(tableOf(normalizePastedTableHtml(html)))[0][0]
  expect(cell.querySelector('p, ul, li, h3')).toBeNull()
  expect(cell.querySelectorAll('br').length).toBeGreaterThan(0)
  const text = cell.textContent ?? ''
  for (const value of ['第一段', '项目一', '项目二', '标题']) expect(text).toContain(value)
})

test('嵌套表格文本保留，caption 移到表格外', () => {
  const html =
    '<table><caption>表题</caption><tr><td>外</td><td><table><tr><td>内层</td></tr></table></td></tr></table>'
  const doc = parse(normalizePastedTableHtml(html))
  const outer = doc.querySelector('table') as HTMLTableElement
  expect(outer.textContent).toContain('内层')
  expect(outer.textContent).not.toContain('表题')
  expect(doc.body.textContent).toContain('表题')
})

test('thead 行转为表头，参差的行补齐为等宽', () => {
  const html =
    '<table><thead><tr><td>H1</td><td>H2</td></tr></thead><tbody><tr><td>x</td></tr></tbody></table>'
  const cells = rowCells(tableOf(normalizePastedTableHtml(html)))
  expect(cells).toHaveLength(2)
  expect(cells[0].map((cell) => cell.tagName)).toEqual(['TH', 'TH'])
  expect(cells[1]).toHaveLength(2)
})

test('保留安全行内格式与实体，去掉脚本和事件属性', () => {
  const html =
    '<table><tr><td>a &amp; b &lt; c <a href="https://example.com" onclick="x()">链接</a><script>alert(1)</script></td></tr></table>'
  const cell = rowCells(tableOf(normalizePastedTableHtml(html)))[0][0]
  expect(cell.textContent).toContain('a & b < c')
  expect(cell.querySelector('script')).toBeNull()
  const anchor = cell.querySelector('a')
  expect(anchor?.getAttribute('href')).toBe('https://example.com')
  expect(anchor?.getAttribute('onclick')).toBeNull()
})
