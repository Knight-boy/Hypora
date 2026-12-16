import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { copyFixture, launchApp } from './helpers'

test('Mermaid 代码块渲染为图表，语法错误显示错误信息，点图表切换源码并可编辑', async () => {
  const filePath = await copyFixture('mermaid.md')
  const app = await launchApp(filePath)
  const page = await app.firstWindow()
  const editor = page.locator('#app .ProseMirror')
  const mermaidBlocks = editor.locator('.hypora-code-block.is-mermaid')
  await expect(mermaidBlocks).toHaveCount(2)

  const valid = mermaidBlocks.nth(0)
  await expect(valid.locator('.hypora-code-display svg')).toBeVisible()
  await expect(valid.locator('.hypora-code-source')).toBeHidden()

  const invalid = mermaidBlocks.nth(1)
  await expect(invalid.locator('.hypora-code-display.hypora-mermaid-error')).toBeVisible()
  await expect(invalid.locator('.hypora-code-display')).toContainText('Mermaid 渲染失败')

  await expect(editor.locator('pre code .hljs-keyword').first()).toHaveText('const')

  await valid.locator('.hypora-code-display').click()
  await expect(valid.locator('.hypora-code-source')).toBeVisible()
  await expect(valid.locator('.hypora-code-source code')).toContainText('graph TD')
  await expect(valid.locator('.hypora-code-display')).toBeHidden()

  await editor.getByText('B[结束]').click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('  B --> C')
  await editor.locator('p').filter({ hasText: '后面的段落' }).click()
  await expect(valid.locator('.hypora-code-display svg')).toBeVisible()
  await expect(valid.locator('.hypora-code-display')).toContainText('C')
  await page.keyboard.press('Control+S')
  await expect.poll(() => readFileSync(filePath, 'utf8')).toContain('B --> C')
  const saved = readFileSync(filePath, 'utf8')
  expect(saved).toContain('```mermaid')
  expect(saved).toContain('A[开始] --> B[结束]')
  await app.close()
})
