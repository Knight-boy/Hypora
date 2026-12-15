import { expect, test } from '@playwright/test'
import { copyFixture, launchApp } from './helpers'

test('输入 Markdown 语法后立即渲染', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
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
  const markdown = await page.evaluate(() => (window as any).__editor.getMarkdown() as string)
  expect(markdown).toContain('新的一行')
  // 原表格 3 行 × 3 个竖线 = 9；新增一行后至少 12
  expect(markdown.match(/\|/g)?.length).toBeGreaterThanOrEqual(12)
  await app.close()
})
