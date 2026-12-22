import { Fragment, type Node } from '@milkdown/kit/prose/model'
import { TableMap } from '@milkdown/kit/prose/tables'

// GFM 表格无法表达合并单元格。保存/导出前把合并单元格展开成矩形网格：
// 内容保留在左上角单元格，被覆盖的格子留空，避免序列化丢内容或写坏表格。

function isCell(node: Node): boolean {
  const role = node.type.spec.tableRole
  return role === 'cell' || role === 'header_cell'
}

function hasMergedCells(table: Node): boolean {
  let merged = false
  table.descendants((node) => {
    if (merged) return false
    if (isCell(node) && ((node.attrs.colspan ?? 1) > 1 || (node.attrs.rowspan ?? 1) > 1)) {
      merged = true
      return false
    }
    return true
  })
  return merged
}

function expandTable(table: Node): Node {
  const rowType = table.firstChild?.type
  if (!rowType) return table
  const map = TableMap.get(table)
  const rows: Node[] = []
  for (let row = 0; row < map.height; row += 1) {
    const cells: Node[] = []
    const seen = new Set<number>()
    for (let col = 0; col < map.width; col += 1) {
      const pos = map.positionAt(row, col, table)
      const cell = table.nodeAt(pos)
      if (!cell) continue
      const attrs = { ...cell.attrs, colspan: 1, rowspan: 1, colwidth: null }
      if (seen.has(pos)) {
        const empty = cell.type.createAndFill(attrs)
        if (empty) cells.push(empty)
      } else {
        seen.add(pos)
        cells.push(cell.type.create(attrs, cell.content, cell.marks))
      }
    }
    rows.push(rowType.create(null, cells))
  }
  return table.type.create(table.attrs, rows, table.marks)
}

export function expandMergedTables(doc: Node): Node {
  const blocks: Node[] = []
  let changed = false
  doc.forEach((node) => {
    if (node.type.spec.tableRole === 'table' && hasMergedCells(node)) {
      blocks.push(expandTable(node))
      changed = true
    } else {
      blocks.push(node)
    }
  })
  return changed ? doc.copy(Fragment.fromArray(blocks)) : doc
}
