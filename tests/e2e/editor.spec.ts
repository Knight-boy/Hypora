import { readFileSync, writeFileSync } from 'node:fs'
import * as path from 'node:path'
import { expect, test } from '@playwright/test'
import { copyFixture, launchApp, tmpDir } from './helpers'

test('输入 Markdown 语法后立即渲染', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await expect(page.locator('#app')).toBeVisible()
  await page.keyboard.press('Control+N')
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.type('# 你好')
  await expect(page.locator('#app h1')).toHaveText('你好')
  await app.close()
})

test('打开含表格的文件时渲染为表格，单元格内的粗体正常显示', async () => {
  const app = await launchApp(await copyFixture('table.md'))
  const page = await app.firstWindow()
  const table = page.locator('#app table')
  await expect(table).toBeVisible()
  await expect(table.locator('tr')).toHaveCount(3)
  await expect(table.locator('tr').nth(2).locator('td')).toHaveText(['香蕉', '5'])
  await expect(table.locator('strong')).toHaveText('5')
  await app.close()
})

test('表格紧贴上一段、含空单元格时仍渲染为表格', async () => {
  const app = await launchApp(await copyFixture('basic.md'))
  const page = await app.firstWindow()
  await expect(page.locator('#app table tr')).toHaveCount(3)
  await expect(page.locator('#app table tr').nth(2).locator('td').first()).toHaveText('')
  await app.close()
})

test('在表格末行按 Enter 新建一行，内容写回为 Markdown 表格', async () => {
  const app = await launchApp(await copyFixture('table.md'))
  const page = await app.firstWindow()
  await page.locator('#app table tr').nth(2).locator('td').nth(1).click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('新的一行')
  await expect(page.locator('#app table tr')).toHaveCount(4)
  await expect(page.locator('#app table tr').nth(3).locator('td').first()).toHaveText('新的一行')
  const markdown = await page.evaluate(() => (window as any).__editor.getMarkdown() as string)
  expect(markdown).toContain('新的一行')
  // 原表格 3 行 × 3 个竖线 = 9；新增一行后至少 12
  expect(markdown.match(/\|/g)?.length).toBeGreaterThanOrEqual(12)
  await app.close()
})

test('通过插入菜单插入表格并编辑', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await expect(page.getByRole('heading', { name: 'Hypora' })).toBeVisible()
  // 欢迎页（没有打开文档）时忽略菜单动作，不崩溃。
  await app.evaluate(({ Menu }) => {
    Menu.getApplicationMenu()?.getMenuItemById('insert-table')?.click()
  })
  await page.waitForTimeout(200)
  await expect(page.getByRole('heading', { name: 'Hypora' })).toBeVisible()
  await expect(page.locator('.insert-table-dialog')).toHaveCount(0)

  await page.keyboard.press('Control+N')
  await expect(page).toHaveTitle('未命名 - Hypora')
  await app.evaluate(({ Menu }) => {
    Menu.getApplicationMenu()?.getMenuItemById('insert-table')?.click()
  })
  const dialog = page.locator('.insert-table-dialog')
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: '插入' }).click()
  const table = page.locator('#app table')
  await expect(table).toBeVisible()
  const rows = table.locator('tr')
  expect(await rows.count()).toBeGreaterThanOrEqual(2)
  expect(await rows.first().locator('th, td').count()).toBeGreaterThanOrEqual(2)
  await page.keyboard.type('名称')
  const markdown = await page.evaluate(() => (window as any).__editor.getMarkdown() as string)
  expect(markdown).toContain('名称')
  const tableLines = markdown.split('\n').filter((line) => line.includes('|'))
  expect(tableLines.length).toBeGreaterThanOrEqual(2)
  expect(tableLines[1]).toMatch(/^\s*\|(?:\s*:?-+:?\s*\|)+\s*$/)
  await app.close()
})

test('通过插入菜单可选择表格行数与列数，取消不插入', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await expect(page.locator('#app')).toBeVisible()
  await page.keyboard.press('Control+N')
  await expect(page.locator('#app .ProseMirror')).toBeVisible()

  await app.evaluate(({ Menu }) => {
    Menu.getApplicationMenu()?.getMenuItemById('insert-table')?.click()
  })
  const dialog = page.locator('.insert-table-dialog')
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: '取消' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('#app table')).toHaveCount(0)

  await app.evaluate(({ Menu }) => {
    Menu.getApplicationMenu()?.getMenuItemById('insert-table')?.click()
  })
  await expect(dialog).toBeVisible()
  await dialog.getByLabel('行数（含表头）').fill('5')
  await dialog.getByLabel('列数').fill('2')
  await dialog.getByRole('button', { name: '插入' }).click()
  await expect(dialog).toHaveCount(0)
  const table = page.locator('#app table')
  await expect(table).toBeVisible()
  await expect(table.locator('tr')).toHaveCount(5)
  await expect(table.locator('tr').first().locator('th')).toHaveCount(2)
  for (const row of await table.locator('tr').all()) {
    await expect(row.locator('th, td')).toHaveCount(2)
  }
  const markdown = await page.evaluate(() => (window as any).__editor.getMarkdown() as string)
  const tableLines = markdown.split('\n').filter((line) => line.includes('|'))
  expect(tableLines).toHaveLength(6)
  for (const line of tableLines) {
    expect(line.match(/\|/g)?.length ?? 0).toBeGreaterThanOrEqual(3)
  }
  await app.close()
})

test('在表格最后一格按 Tab 新增一列，光标停在新单元格', async () => {
  const app = await launchApp(await copyFixture('table.md'))
  const page = await app.firstWindow()
  await page.locator('#app table tr').nth(2).locator('td').nth(1).click()
  await page.keyboard.press('Tab')
  await expect(page.locator('#app table tr').nth(0).locator('th')).toHaveCount(3)
  await page.keyboard.type('新的一列')
  const markdown = await page.evaluate(() => (window as any).__editor.getMarkdown() as string)
  expect(markdown).toContain('新的一列')
  // 表头行、分隔行和两行数据都应变成 3 列
  const tableLines = markdown.split('\n').filter((line) => line.includes('|'))
  expect(tableLines).toHaveLength(4)
  for (const line of tableLines) {
    expect(line.match(/\|/g)?.length ?? 0).toBeGreaterThanOrEqual(4)
  }
  await app.close()
})

test('表格第一行按 Enter 在下方插入新行，Ctrl+Enter 退出表格', async () => {
  const app = await launchApp(await copyFixture('table.md'))
  const page = await app.firstWindow()
  await page.locator('#app table tr').nth(0).locator('th').nth(1).click()
  await page.keyboard.press('Enter')
  await expect(page.locator('#app table tr')).toHaveCount(4)
  await page.keyboard.type('新行')
  const md = await page.evaluate(() => (window as any).__editor.getMarkdown() as string)
  const rows = md.split('\n').filter((l: string) => l.includes('新行'))
  expect(rows).toHaveLength(1)
  expect(md.indexOf('新行')).toBeLessThan(md.indexOf('苹果'))   // 插在第一行下方
  await page.keyboard.press('Control+Enter')
  await expect(page.locator('#app table')).toBeVisible()
  await page.keyboard.type('表格之后的段落')
  expect(await page.evaluate(() => (window as any).__editor.getMarkdown() as string)).toMatch(/表格之后的段落/)
  await app.close()
})

test('表格内 Enter 后光标位于新行第一格，Ctrl+Enter 后输入落在表格外段落', async () => {
  const app = await launchApp(await copyFixture('table.md'))
  const page = await app.firstWindow()
  await page.locator('#app table tr').nth(0).locator('th').nth(1).click()
  await page.keyboard.press('Enter')
  await expect(page.locator('#app table tr')).toHaveCount(4)
  await page.keyboard.type('新行')
  const mdAfterEnter = await page.evaluate(() => (window as any).__editor.getMarkdown() as string)
  const newRowLine = mdAfterEnter.split('\n').find((l: string) => l.includes('新行'))
  expect(newRowLine).toMatch(/^\|\s*新行\s*\|/)

  const caret = await page.evaluate(() => {
    const active = document.activeElement
    const anchorNode = window.getSelection()?.anchorNode ?? null
    const anchorElement = anchorNode
      ? anchorNode.nodeType === Node.TEXT_NODE
        ? anchorNode.parentElement
        : (anchorNode as Element)
      : null
    const td = anchorElement?.closest('td') ?? null
    if (!td) return { focused: false, tag: anchorElement?.tagName ?? '', row: -1, cell: -1 }
    const tr = td.parentElement as HTMLTableRowElement
    const table = td.closest('table') as HTMLTableElement
    return {
      focused: active instanceof HTMLElement && active.isContentEditable && active.contains(td),
      tag: td.tagName,
      row: Array.from(table.querySelectorAll('tr')).indexOf(tr),
      cell: Array.from(tr.children).indexOf(td),
    }
  })
  expect(caret).toEqual({ focused: true, tag: 'TD', row: 1, cell: 0 })

  await page.keyboard.press('Control+Enter')
  await page.keyboard.type('表格之后的段落')
  const mdAfterExit = await page.evaluate(() => (window as any).__editor.getMarkdown() as string)
  const afterExitLine = mdAfterExit.split('\n').find((l: string) => l.includes('表格之后的段落'))
  expect(afterExitLine).toBeDefined()
  expect(afterExitLine).not.toContain('|')
  await app.close()
})

test('表格工具条：插入/删除行列、整列对齐与删除表格', async () => {
  const app = await launchApp(await copyFixture('table.md'))
  const page = await app.firstWindow()
  const table = page.locator('#app .ProseMirror table')
  await table.locator('td').first().click()
  const toolbar = page.locator('.hypora-table-toolbar')
  await expect(toolbar).toBeVisible()

  await toolbar.locator('button[data-action="add-row-after"]').click()
  await expect(table.locator('tr')).toHaveCount(4)
  await toolbar.locator('button[data-action="add-column-after"]').click()
  await expect(table.locator('tr').first().locator('th, td')).toHaveCount(3)

  await toolbar.locator('button[data-action="align-center"]').click()
  await expect
    .poll(async () => page.evaluate(() => (window as any).__editor.getMarkdown() as string))
    .toContain(':-:')

  await toolbar.locator('button[data-action="delete-row"]').click()
  await expect(table.locator('tr')).toHaveCount(3)
  await toolbar.locator('button[data-action="delete-table"]').click()
  await expect(page.locator('#app .ProseMirror table')).toHaveCount(0)
  await expect(toolbar).toBeHidden()
  await app.close()
})

test('光标离开表格时工具条隐藏', async () => {
  const app = await launchApp(await copyFixture('basic.md'))
  const page = await app.firstWindow()
  const toolbar = page.locator('.hypora-table-toolbar')
  await expect(toolbar).toBeHidden()
  await page.locator('#app .ProseMirror table td').first().click()
  await expect(toolbar).toBeVisible()
  await page.locator('#app .ProseMirror p').first().click()
  await expect(toolbar).toBeHidden()
  await app.close()
})

test('字数统计随内容更新', async () => {
  const app = await launchApp(await copyFixture('table.md'))
  const page = await app.firstWindow()
  const counter = page.locator('.word-count')
  await expect(counter).toBeVisible()
  await expect(counter).toContainText('字数 10')
  await expect(counter).toContainText('约 1 分钟')
  await expect(counter).toContainText('UTF-8')
  await expect(counter).toContainText('LF')
  await page.locator('#app .ProseMirror table td').first().click()
  await expect(counter).toContainText(/\d+:\d+/)
  await page.keyboard.press('End')
  await page.keyboard.press('Shift+Home')
  await expect(counter).toContainText('选中')
  await page.keyboard.press('Control+End')
  await page.keyboard.type('新增')
  await expect
    .poll(async () => {
      const text = await counter.textContent()
      return Number(/字数 (\d+)/.exec(text ?? '')?.[1] ?? 0)
    })
    .toBeGreaterThan(10)
  await app.close()
})

test('粘贴带合并单元格和块级内容的 HTML 表格时不丢内容', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await page.keyboard.press('Control+N')
  const editor = page.locator('#app .ProseMirror')
  await expect(editor).toBeVisible()
  await editor.click()
  const html =
    '<table><tr><th>名称</th><th>数量</th></tr>' +
    '<tr><td rowspan="2">苹果</td><td>3</td></tr>' +
    '<tr><td>4</td></tr>' +
    '<tr><td colspan="2"><p>第一段</p><p>第二段</p></td></tr></table>'
  await app.evaluate(
    ({ clipboard, ClipboardItem }, value) =>
      clipboard.write([new ClipboardItem({ 'text/html': value })]),
    html,
  )
  await page.keyboard.press('Control+V')
  const table = editor.locator('table').first()
  await expect(table).toBeVisible()
  await expect(table.locator('tr')).toHaveCount(4)
  const text = await table.textContent()
  for (const value of ['名称', '数量', '苹果', '3', '4', '第一段', '第二段']) {
    expect(text).toContain(value)
  }
  const counts = await table
    .locator('tr')
    .evaluateAll((rows) => rows.map((row) => row.children.length))
  expect(counts).toEqual([2, 2, 2, 2])
  await app.close()
})

test('表格右键菜单可插入行', async () => {
  const app = await launchApp(await copyFixture('table.md'))
  const page = await app.firstWindow()
  const table = page.locator('#app .ProseMirror table')
  await table.locator('td').first().click({ button: 'right' })
  const menu = page.locator('.hypora-table-menu')
  await expect(menu).toBeVisible()
  await menu.locator('button[data-action="add-row-after"]').click()
  await expect(table.locator('tr')).toHaveCount(4)
  await expect(menu).toBeHidden()
  await app.close()
})

test('合并与拆分单元格，保存为 Markdown 时展开且不丢内容', async () => {
  const app = await launchApp(await copyFixture('table.md'))
  const page = await app.firstWindow()
  const table = page.locator('#app .ProseMirror table')
  const cells = table.locator('tr').first().locator('th, td')
  const first = await cells.nth(0).boundingBox()
  const second = await cells.nth(1).boundingBox()
  expect(first).not.toBeNull()
  expect(second).not.toBeNull()
  await page.mouse.move(first!.x + 5, first!.y + 5)
  await page.mouse.down()
  await page.mouse.move(second!.x + second!.width - 5, second!.y + second!.height - 5, { steps: 5 })
  await page.mouse.up()
  const toolbar = page.locator('.hypora-table-toolbar')
  const merge = toolbar.locator('button[data-action="merge-cells"]')
  await expect(merge).toBeEnabled()
  await merge.click()
  await expect(cells).toHaveCount(1)
  const markdown = await page.evaluate(() => (window as any).__editor.getMarkdown() as string)
  const headerLine = markdown.split('\n')[0]
  expect((headerLine.match(/\|/g) ?? []).length).toBeGreaterThanOrEqual(3)
  expect(markdown).toContain('名称')
  expect(markdown).toContain('数量')
  await toolbar.locator('button[data-action="split-cell"]').click()
  await expect(table.locator('tr').first().locator('th, td')).toHaveCount(2)
  await app.close()
})

const insertMenuCases: { id: string; name: string; selector: string; count: number }[] = [
  { id: 'insert-paragraph', name: '段落', selector: 'p', count: 2 },
  { id: 'insert-heading-1', name: '一级标题', selector: 'h1', count: 1 },
  { id: 'insert-heading-2', name: '二级标题', selector: 'h2', count: 1 },
  { id: 'insert-heading-3', name: '三级标题', selector: 'h3', count: 1 },
  { id: 'insert-heading-4', name: '四级标题', selector: 'h4', count: 1 },
  { id: 'insert-heading-5', name: '五级标题', selector: 'h5', count: 1 },
  { id: 'insert-heading-6', name: '六级标题', selector: 'h6', count: 1 },
  { id: 'insert-code-block', name: '代码块', selector: 'pre', count: 1 },
  { id: 'insert-blockquote', name: '引用', selector: 'blockquote', count: 1 },
  { id: 'insert-bullet-list', name: '无序列表', selector: 'ul', count: 1 },
  { id: 'insert-ordered-list', name: '有序列表', selector: 'ol', count: 1 },
  { id: 'insert-task-list', name: '任务列表', selector: 'input.milkdown-task-checkbox', count: 1 },
  { id: 'insert-math-block', name: '公式块', selector: '.hypora-math-block', count: 1 },
  { id: 'insert-hr', name: '分隔线', selector: 'hr', count: 1 },
]

for (const item of insertMenuCases) {
  test(`插入菜单：${item.name}`, async () => {
    const app = await launchApp()
    const page = await app.firstWindow()
    await page.keyboard.press('Control+N')
    const editor = page.locator('#app .ProseMirror')
    await expect(editor).toBeVisible()
    await editor.click()
    await app.evaluate(
      ({ Menu }, id) => Menu.getApplicationMenu()?.getMenuItemById(id)?.click(),
      item.id,
    )
    await expect(editor.locator(item.selector)).toHaveCount(item.count)
    await app.close()
  })
}

test('光标进入元素时显示 Markdown 源码，离开后恢复渲染', async () => {
  const app = await launchApp(await copyFixture('source-cursor.md'))
  const page = await app.firstWindow()
  const editor = page.locator('#app .ProseMirror')
  const source = (value: string) =>
    editor.locator(`.hypora-markdown-source[data-source="${value}"]`)

  await editor.locator('strong', { hasText: '加粗' }).click()
  await expect(source('**')).toHaveCount(2)

  await editor.locator('blockquote').click()
  await expect(source('**')).toHaveCount(0)
  await expect(source('> ')).toHaveCount(1)

  await editor.locator('h1').click()
  await expect(source('# ')).toHaveCount(1)

  await editor.locator('li', { hasText: '无序项' }).click()
  await expect(source('- ')).toHaveCount(1)

  await editor.locator('li', { hasText: '有序项' }).click()
  await expect(source('1. ')).toHaveCount(1)

  await editor.locator('a', { hasText: '链接' }).click()
  await expect(source('[')).toHaveCount(1)
  await expect(source('](https://example.com)')).toHaveCount(1)

  await editor.locator('p', { hasText: '结尾段落' }).click()
  await expect(editor.locator('.hypora-markdown-source')).toHaveCount(0)
  await app.close()
})

test('粘贴 Markdown 文本时按格式渲染，不把 ** 等标记转义为普通文本', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await expect(page.locator('#app')).toBeVisible()
  await page.keyboard.press('Control+N')
  const editor = page.locator('#app .ProseMirror')
  await expect(editor).toBeVisible()
  await editor.click()
  const paste = async (text: string): Promise<void> => {
    await app.evaluate(({ clipboard }, value) => clipboard.writeText(value), text)
    await page.keyboard.press('Control+V')
  }
  await paste('前文 **加粗** 和 *斜体* 以及 `代码` 后文')
  await expect(editor.locator('strong')).toHaveText('加粗')
  await expect(editor.locator('em')).toHaveText('斜体')
  await expect(editor.locator('code')).toHaveText('代码')
  const markdown = await page.evaluate(() => (window as any).__editor.getMarkdown() as string)
  expect(markdown).toContain('**加粗**')
  expect(markdown).not.toContain('\\*\\*')

  await page.keyboard.press('Enter')
  await paste('其中 \\(c\\) 与 **另一处加粗** 混排')
  await expect(editor.locator('.hypora-math-inline .katex')).toHaveCount(1)
  await expect(editor.locator('strong', { hasText: '另一处加粗' })).toBeVisible()
  const mixed = await page.evaluate(() => (window as any).__editor.getMarkdown() as string)
  expect(mixed).toContain('$c$')
  expect(mixed).toContain('**另一处加粗**')
  expect(mixed).not.toContain('\\*\\*')
  await app.close()
})

test('多个加粗片段紧邻中文和圆括号时不转义并保持原样保存', async () => {
  const paragraph =
    '**Javascript(ECMAScript)**是一个不断发展的标准，由多个平台上的许多供应商共同实现，**ES6(ECMAScript 2015)**是一个大型的版本，花了足足六年的时间才完成。**ES9(ECMAScript 2018)**是目前最新的版本。'
  const file = path.join(tmpDir(), 'bold-parens.md')
  writeFileSync(file, `# 标题\n\n${paragraph}\n\n末尾段落。\n`, 'utf8')
  const app = await launchApp(file)
  const page = await app.firstWindow()
  const editor = page.locator('#app .ProseMirror')
  await expect(editor.locator('p').first().locator('strong')).toHaveText([
    'Javascript(ECMAScript)',
    'ES6(ECMAScript 2015)',
    'ES9(ECMAScript 2018)',
  ])
  const markdown = await page.evaluate(() => (window as any).__editor.getMarkdown() as string)
  expect(markdown).toContain(paragraph)
  expect(markdown).not.toContain('\\*\\*')
  expect(markdown).not.toContain('&#x')

  await editor.click()
  await page.keyboard.press('Control+End')
  await page.keyboard.type('改动')
  await page.keyboard.press('Control+S')
  await expect.poll(() => readFileSync(file, 'utf8')).toContain('改动')
  const saved = readFileSync(file, 'utf8')
  expect(saved).toContain(paragraph)
  expect(saved).not.toContain('\\*\\*')
  expect(saved).not.toContain('&#x')
  await app.close()
})

test('粗体包含行内代码且后面紧跟中文时正常渲染并原样写回', async () => {
  const sample =
    '- **`tree`**以树状图的形式列出目录的组织形式; `-C`在文件和目录清单上加上颜色, 便于区分各种类型; `-D`列出文件或目录的更改时间;`-f`在每个文件或目录前,显示完整的相对路径; `-s`列出文件或目录的大小; `-t`按文件或目录的修改时间排序;'
  const app = await launchApp()
  const page = await app.firstWindow()
  await expect(page.locator('#app')).toBeVisible()
  await page.keyboard.press('Control+N')
  const editor = page.locator('#app .ProseMirror')
  await expect(editor).toBeVisible()
  await editor.click()
  await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), sample)
  await page.keyboard.press('Control+V')
  await expect(editor.locator('li strong code')).toHaveText('tree')
  await expect(editor.locator('li strong')).toHaveText('tree')
  let markdown = await page.evaluate(() => (window as any).__editor.getMarkdown() as string)
  expect(markdown).toContain('**`tree`**以树状图')
  expect(markdown).not.toContain('\\*\\*')
  expect(markdown).not.toContain('&#x')

  await page.keyboard.press('Control+/')
  const source = page.locator('.hypora-source-editor')
  await expect(source).toBeVisible()
  await source.fill(sample + '\n')
  await page.keyboard.press('Control+/')
  const editorAgain = page.locator('#app .ProseMirror')
  await expect(editorAgain).toBeVisible()
  await expect(editorAgain.locator('li strong code')).toHaveText('tree')
  markdown = await page.evaluate(() => (window as any).__editor.getMarkdown() as string)
  expect(markdown).toContain('**`tree`**以树状图')
  expect(markdown).not.toContain('\\*\\*')
  await app.close()
})

test('拖动表格列边框调整列宽且不改变 Markdown 与保存内容', async () => {
  const file = await copyFixture('table.md')
  const beforeBytes = readFileSync(file)
  const app = await launchApp(file)
  const page = await app.firstWindow()
  const editor = page.locator('#app .ProseMirror')
  const table = editor.locator('table')
  const firstHeader = table.locator('tr').first().locator('th').first()
  await expect(page).toHaveTitle('table - Hypora')
  await expect(editor).toBeVisible()
  const markdownBefore = await page.evaluate(() => (window as any).__editor.getMarkdown() as string)
  const before = await firstHeader.boundingBox()
  expect(before).not.toBeNull()

  await page.mouse.move(before!.x + before!.width - 2, before!.y + before!.height / 2)
  await expect(editor).toHaveClass(/resize-cursor/)
  await expect(editor.locator('.column-resize-handle').first()).toBeVisible()

  await page.mouse.down()
  await page.mouse.move(before!.x + before!.width - 2 + 80, before!.y + before!.height / 2, { steps: 5 })
  await page.mouse.up()

  const after = await firstHeader.boundingBox()
  expect(after!.width).toBeGreaterThan(before!.width + 60)
  const colwidth = Number(await firstHeader.getAttribute('data-colwidth'))
  expect(colwidth).toBeGreaterThan(before!.width + 60)
  const markdownAfter = await page.evaluate(() => (window as any).__editor.getMarkdown() as string)
  expect(markdownAfter).toBe(markdownBefore)
  await expect(page).toHaveTitle('table - Hypora')
  await page.keyboard.press('Control+S')
  await page.waitForTimeout(500)
  expect(readFileSync(file)).toEqual(beforeBytes)

  await page.mouse.move(before!.x + 5, before!.y - 30)
  await expect(editor).not.toHaveClass(/resize-cursor/)
  await editor.locator('td').nth(1).click()
  await page.keyboard.press('End')
  await page.keyboard.type('新')
  await expect(page).toHaveTitle('table * - Hypora')
  await page.keyboard.press('Control+S')
  await expect(page).toHaveTitle('table - Hypora')
  const saved = readFileSync(file, 'utf8')
  expect(saved).toContain('新')
  expect(saved).not.toMatch(/colwidth|data-colwidth/)
  await app.close()
})

test('表格列宽下限为 40px，超宽时在表格容器内横向滚动', async () => {
  const app = await launchApp(await copyFixture('table.md'))
  const page = await app.firstWindow()
  const editor = page.locator('#app .ProseMirror')
  const firstHeader = editor.locator('table tr').first().locator('th').first()
  const before = await firstHeader.boundingBox()
  expect(before).not.toBeNull()

  await page.mouse.move(before!.x + before!.width - 2, before!.y + before!.height / 2)
  await expect(editor).toHaveClass(/resize-cursor/)
  await page.mouse.down()
  await page.mouse.move(-400, before!.y + before!.height / 2, { steps: 5 })
  await page.mouse.up()
  expect(Number(await firstHeader.getAttribute('data-colwidth'))).toBe(40)
  const shrunk = await firstHeader.boundingBox()
  expect(shrunk!.width).toBeLessThan(50)

  await page.mouse.move(shrunk!.x + shrunk!.width - 2, shrunk!.y + shrunk!.height / 2)
  await expect(editor).toHaveClass(/resize-cursor/)
  await page.mouse.down()
  await page.mouse.move(shrunk!.x + shrunk!.width + 900, shrunk!.y + shrunk!.height / 2, { steps: 10 })
  await page.mouse.up()
  const wrapper = editor.locator('.tableWrapper')
  const scroll = await wrapper.evaluate((el) => ({ scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }))
  expect(scroll.scrollWidth).toBeGreaterThan(scroll.clientWidth)
  const pageOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(pageOverflow).toBeLessThanOrEqual(0)
  await app.close()
})

test('表格列宽随标签保留且不影响其他文档', async () => {
  const first = await copyFixture('table.md')
  const second = path.join(tmpDir(), '另一表格.md')
  writeFileSync(second, readFileSync(first))
  const app = await launchApp(first)
  const page = await app.firstWindow()
  const editor = page.locator('#app .ProseMirror')
  const firstHeader = editor.locator('table tr').first().locator('th').first()
  const before = await firstHeader.boundingBox()
  expect(before).not.toBeNull()
  await page.mouse.move(before!.x + before!.width - 2, before!.y + before!.height / 2)
  await expect(editor).toHaveClass(/resize-cursor/)
  await page.mouse.down()
  await page.mouse.move(before!.x + before!.width + 58, before!.y + before!.height / 2, { steps: 5 })
  await page.mouse.up()
  const resized = Number(await firstHeader.getAttribute('data-colwidth'))
  expect(resized).toBeGreaterThan(before!.width + 40)

  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] })
  }, second)
  await page.keyboard.press('Control+O')
  await expect(page.locator('.tab')).toHaveCount(2)
  await expect(page).toHaveTitle('另一表格 - Hypora')
  expect(await page.locator('#app table th').first().getAttribute('data-colwidth')).toBeNull()

  await page.locator('.tab', { hasText: 'table' }).click()
  await expect(page).toHaveTitle('table - Hypora')
  await expect(page.locator('#app table th').first()).toHaveAttribute('data-colwidth', String(resized))
  const width = await page.locator('#app table th').first().boundingBox()
  expect(width!.width).toBeGreaterThan(before!.width + 40)
  await app.close()
})

test('表格位于文档末尾时 Ctrl+End 后输入在表格后新增段落', async () => {
  const app = await launchApp(await copyFixture('basic.md'))
  const page = await app.firstWindow()
  const editor = page.locator('#app .ProseMirror')
  await editor.click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('末尾新增')
  await expect
    .poll(async () => page.evaluate(() => (window as any).__editor.getMarkdown() as string))
    .toMatch(/\n\n末尾新增\n$/)
  await expect(editor.locator('.tableWrapper + p')).toHaveText('末尾新增')
  await app.close()
})

test('表格位于文档开头时 Ctrl+Home 后输入在表格前新增段落', async () => {
  const file = path.join(tmpDir(), '表格开头.md')
  writeFileSync(file, '| 名称 | 数量 |\n| --- | --- |\n| 苹果 | 3 |\n', 'utf8')
  const app = await launchApp(file)
  const page = await app.firstWindow()
  const editor = page.locator('#app .ProseMirror')
  await editor.locator('th').first().click()
  await page.keyboard.press('Control+Home')
  await page.keyboard.insertText('开头新增')
  await expect
    .poll(async () => page.evaluate(() => (window as any).__editor.getMarkdown() as string))
    .toMatch(/^开头新增\n\n\| 名称/)
  await expect(editor.locator('p + .tableWrapper')).toBeVisible()
  await expect(editor.locator('p').first()).toHaveText('开头新增')
  await app.close()
})
