import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { copyFixture, launchApp } from './helpers'

test('脚注引用按首次出现顺序显示编号并悬停显示定义内容，标签写回不变', async () => {
  const filePath = await copyFixture('footnotes.md')
  const app = await launchApp(filePath)
  const page = await app.firstWindow()
  const refs = page.locator('#app .ProseMirror sup.hypora-footnote-ref')
  await expect(refs).toHaveCount(3)
  await expect(refs.nth(0)).toHaveText('1')
  await expect(refs.nth(1)).toHaveText('2')
  await expect(refs.nth(2)).toHaveText('1')
  await expect(refs.nth(0)).toHaveAttribute('title', '脚注乙的内容')
  await expect(refs.nth(1)).toHaveAttribute('title', '脚注甲的内容')
  await expect(refs.nth(0)).toHaveAttribute('data-label', 'b')
  const definitions = page.locator('#app .ProseMirror dl[data-type="footnote_definition"]')
  await expect(definitions).toHaveCount(2)
  await expect(definitions.nth(0)).toContainText('脚注甲的内容')
  await expect(definitions.nth(1)).toContainText('脚注乙的内容')

  const paragraph = page.locator('#app .ProseMirror p').filter({ hasText: '正文引用' })
  await paragraph.click()
  await page.keyboard.press('End')
  await page.keyboard.type('补充')
  await page.keyboard.press('Control+S')
  await expect.poll(() => readFileSync(filePath, 'utf8')).toContain('补充')
  const saved = readFileSync(filePath, 'utf8')
  expect(saved).toContain('[^b]')
  expect(saved).toContain('[^a]')
  expect(saved).toContain('脚注甲的内容')
  expect(saved).toContain('脚注乙的内容')
  await app.close()
})
