import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { copyFixture, launchApp } from './helpers'

test('代码块按语言高亮，未知语言不报错且源码可编辑保存', async () => {
  const filePath = await copyFixture('code.md')
  const app = await launchApp(filePath)
  const page = await app.firstWindow()
  const editor = page.locator('#app .ProseMirror')
  const keyword = editor.locator('.hypora-code-block pre code .hljs-keyword').first()
  await expect(keyword).toHaveText('const')
  await expect(editor.locator('.hypora-code-block pre code .hljs-number').first()).toHaveText('1')

  const blocks = editor.locator('.hypora-code-block')
  await expect(blocks).toHaveCount(2)
  await expect(blocks.nth(1)).toContainText('未知语言内容')
  await expect(blocks.nth(0).locator('pre')).toBeVisible()

  await blocks.nth(1).locator('pre code').click()
  await page.keyboard.press('End')
  await page.keyboard.type('追加')
  await page.keyboard.press('Control+S')
  await expect.poll(() => readFileSync(filePath, 'utf8')).toContain('未知语言内容追加')
  const saved = readFileSync(filePath, 'utf8')
  expect(saved).toContain('const x = 1')
  expect(saved).toContain('```foo')
  await app.close()
})
