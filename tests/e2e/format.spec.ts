import { expect, test } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import { launchApp } from './helpers'

async function clickMenuItem(app: ElectronApplication, id: string): Promise<void> {
  await app.evaluate(({ Menu }, itemId) => Menu.getApplicationMenu()?.getMenuItemById(itemId)?.click(), id)
}

async function newDocument(page: Page): Promise<void> {
  await expect(page.locator('#app')).toBeVisible()
  await page.keyboard.press('Control+N')
  await expect(page.locator('#app .ProseMirror')).toBeVisible()
}

function markdownOf(page: Page): Promise<string> {
  return page.evaluate(() => (window as any).__editor.getMarkdown() as string)
}

test('格式是独立顶层菜单，包含常用行内格式与链接、清除格式', async () => {
  const app = await launchApp()
  const info = await app.evaluate(({ Menu }) => {
    const menu = Menu.getApplicationMenu()
    const format = menu?.items.find((item) => item.label === '格式')
    return {
      labels: menu?.items.map((item) => item.label) ?? [],
      formatItems:
        format?.submenu?.items.filter((item) => item.type !== 'separator').map((item) => item.label) ?? [],
    }
  })
  expect(info.labels).toEqual(['文件', '编辑', '插入', '格式', '视图', '主题', '帮助'])
  expect(info.formatItems).toEqual(['加粗', '斜体', '删除线', '行内代码', '高亮', '链接…', '清除格式'])
  await app.close()
})

const formatMenuCases: {
  id: string
  name: string
  selector: string
  markdown: string
}[] = [
  { id: 'format-bold', name: '加粗', selector: 'strong', markdown: '**文字**' },
  { id: 'format-italic', name: '斜体', selector: 'em', markdown: '*文字*' },
  { id: 'format-strikethrough', name: '删除线', selector: 'del', markdown: '~~文字~~' },
  { id: 'format-inline-code', name: '行内代码', selector: 'code', markdown: '`文字`' },
  { id: 'format-highlight', name: '高亮', selector: 'mark[data-type="highlight"]', markdown: '==文字==' },
]

for (const item of formatMenuCases) {
  test(`格式菜单：${item.name}`, async () => {
    const app = await launchApp()
    const page = await app.firstWindow()
    await newDocument(page)
    const editor = page.locator('#app .ProseMirror')
    await editor.click()
    await page.keyboard.type('文字')
    await page.keyboard.press('Control+A')
    await clickMenuItem(app, item.id)
    await expect(editor.locator(item.selector)).toHaveText('文字')
    expect(await markdownOf(page)).toContain(item.markdown)
    await app.close()
  })
}

test('行内格式快捷键只切换一次，再按一次恢复无格式', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await newDocument(page)
  const editor = page.locator('#app .ProseMirror')
  await editor.click()
  await page.keyboard.type('快捷键')

  const cases: { key: string; selector: string; markdown: string }[] = [
    { key: 'Control+B', selector: 'strong', markdown: '**快捷键**' },
    { key: 'Control+I', selector: 'em', markdown: '*快捷键*' },
    { key: 'Control+Shift+X', selector: 'del', markdown: '~~快捷键~~' },
    { key: 'Control+E', selector: 'code', markdown: '`快捷键`' },
    { key: 'Control+Shift+H', selector: 'mark[data-type="highlight"]', markdown: '==快捷键==' },
  ]

  for (const item of cases) {
    await page.keyboard.press('Control+A')
    await page.keyboard.press(item.key)
    await expect(editor.locator(item.selector)).toHaveText('快捷键')
    expect(await markdownOf(page)).toContain(item.markdown)
    await page.waitForTimeout(150)
    await page.keyboard.press(item.key)
    await expect(editor.locator(item.selector)).toHaveCount(0)
    expect(await markdownOf(page)).not.toContain(item.markdown)
    await page.waitForTimeout(150)
  }
  await app.close()
})

test('Ctrl+K 打开链接对话框，把选中文本转为链接', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await newDocument(page)
  const editor = page.locator('#app .ProseMirror')
  await editor.click()
  await page.keyboard.type('示例链接')
  await page.keyboard.press('Control+A')
  await page.keyboard.press('Control+K')

  const dialog = page.getByRole('dialog', { name: '插入链接' })
  await expect(dialog).toBeVisible()
  await dialog.getByLabel('链接地址').fill('https://example.com')
  await dialog.getByRole('button', { name: '确定' }).click()
  await expect(dialog).toHaveCount(0)
  const link = editor.locator('a[href="https://example.com"]')
  await expect(link).toHaveText('示例链接')
  expect(await markdownOf(page)).toContain('[示例链接](https://example.com)')
  await app.close()
})

test('未选中文本时插入链接使用填写的链接文字，Esc 可取消', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await newDocument(page)
  const editor = page.locator('#app .ProseMirror')
  await editor.click()

  await page.keyboard.press('Control+K')
  const dialog = page.getByRole('dialog', { name: '插入链接' })
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  expect(await markdownOf(page)).not.toContain('[')

  await clickMenuItem(app, 'format-link')
  await expect(dialog).toBeVisible()
  await dialog.getByLabel('链接地址').fill('https://example.org')
  await dialog.getByLabel('链接文字（可选）').fill('站点')
  await dialog.getByRole('button', { name: '确定' }).click()
  const link = editor.locator('a[href="https://example.org"]')
  await expect(link).toHaveText('站点')
  expect(await markdownOf(page)).toContain('[站点](https://example.org)')
  await app.close()
})

test('清除格式移除选区上所有行内格式', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await newDocument(page)
  const editor = page.locator('#app .ProseMirror')
  await editor.click()
  await page.keyboard.type('带格式')
  await page.keyboard.press('Control+A')
  await page.keyboard.press('Control+B')
  await expect(editor.locator('strong')).toHaveText('带格式')
  await page.waitForTimeout(150)
  await page.keyboard.press('Control+I')
  await expect(editor.locator('em')).toHaveText('带格式')
  await clickMenuItem(app, 'format-clear')
  await expect(editor.locator('strong')).toHaveCount(0)
  await expect(editor.locator('em')).toHaveCount(0)
  const markdown = await markdownOf(page)
  expect(markdown).not.toContain('**')
  expect(markdown).not.toContain('*带格式*')
  await app.close()
})
