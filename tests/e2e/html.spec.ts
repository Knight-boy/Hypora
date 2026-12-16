import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { copyFixture, launchApp } from './helpers'

test('打开含内嵌 HTML 的文件时渲染允许的标签，未知标签按源码显示并原样写回', async () => {
  const filePath = await copyFixture('html-inline.md')
  const app = await launchApp(filePath)
  const page = await app.firstWindow()
  const editor = page.locator('#app .ProseMirror')
  await expect(editor.locator('u')).toHaveText('下划线')
  await expect(editor.locator('sub')).toHaveText('2')
  await expect(editor.locator('sup')).toHaveText('2')
  await expect(editor.locator('kbd')).toHaveText('Ctrl')
  await expect(editor.locator('mark[data-type="html-mark"]')).toHaveText('标记')
  await expect(editor.locator('br:not(.ProseMirror-trailingBreak)')).toHaveCount(1)
  await expect(editor).toContainText('<div>这段 HTML 按源码显示</div>')
  await expect(editor).not.toContainText('</u>')

  await editor.locator('p').filter({ hasText: '行内标签' }).click()
  await page.keyboard.press('End')
  await page.keyboard.type('改动')
  await page.keyboard.press('Control+S')
  await expect.poll(() => readFileSync(filePath, 'utf8')).toContain('改动')
  const saved = readFileSync(filePath, 'utf8')
  expect(saved).toContain('<u>下划线</u>')
  expect(saved).toContain('H<sub>2</sub>O')
  expect(saved).toContain('x<sup>2</sup>')
  expect(saved).toContain('<kbd>Ctrl</kbd>')
  expect(saved).toContain('<mark>标记</mark>')
  expect(saved).toContain('第一行<br>第二行')
  expect(saved).toContain('<div>这段 HTML 按源码显示</div>')
  await app.close()
})
