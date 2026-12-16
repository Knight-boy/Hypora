import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { copyFixture, launchApp } from './helpers'

test('打开含 ==高亮== 的文件时渲染为高亮，修改后写回同样语法', async () => {
  const filePath = await copyFixture('highlight.md')
  const app = await launchApp(filePath)
  const page = await app.firstWindow()
  const mark = page.locator('#app .ProseMirror mark[data-type="highlight"]')
  await expect(mark).toHaveText('重点内容')
  await expect(page.locator('#app .ProseMirror')).not.toContainText('==')

  await page.locator('#app .ProseMirror p').click()
  await page.keyboard.press('End')
  await page.keyboard.type('补充')
  await page.keyboard.press('Control+S')
  await expect.poll(() => readFileSync(filePath, 'utf8')).toContain('补充')
  const saved = readFileSync(filePath, 'utf8')
  expect(saved).toContain('==重点内容==')
  await app.close()
})

test('输入 ==文字== 后立即转换为高亮', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await expect(page.locator('#app')).toBeVisible()
  await page.keyboard.press('Control+N')
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.type('前文 ==重点==')
  await expect(page.locator('#app .ProseMirror mark[data-type="highlight"]')).toHaveText('重点')
  const markdown = await page.evaluate(() => (window as any).__editor.getMarkdown() as string)
  expect(markdown).toContain('==重点==')
  await app.close()
})
