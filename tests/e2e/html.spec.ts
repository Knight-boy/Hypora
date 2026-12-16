import { readFileSync, writeFileSync } from 'node:fs'
import * as path from 'node:path'
import { expect, test } from '@playwright/test'
import { copyFixture, launchApp, tmpDir } from './helpers'

test('打开含内嵌 HTML 的文件时渲染允许的标签，原生 HTML 块按 HTML 渲染并原样写回', async () => {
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
  await expect(editor.locator('.hypora-html-block div')).toHaveText('这段 HTML 按源码显示')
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

test('原生 HTML 渲染标签、样式与属性，净化危险内容并保持源码写回', async () => {
  const filePath = path.join(tmpDir(), 'raw-html.md')
  writeFileSync(
    filePath,
    '# 原生 HTML\n\n<div align="center">居中内容</div>\n\n前文 <span style="color:red" onclick="alert(1)">红字</span> 后文\n\n行内图片 <img src="a.png" alt="图"> 结束\n\n<script>alert(2)</script>\n',
    'utf8',
  )
  const app = await launchApp(filePath)
  const page = await app.firstWindow()
  const editor = page.locator('#app .ProseMirror')
  await expect(editor.locator('.hypora-html-block div[align="center"]')).toHaveText('居中内容')
  const red = editor.locator('span', { hasText: '红字' })
  await expect(red).toBeVisible()
  await expect(red).toHaveAttribute('style', /color:\s*red/i)
  await expect(red).not.toHaveAttribute('onclick')
  await expect(editor.locator('.hypora-html-inline img')).toHaveCount(1)
  await expect(editor.locator('.hypora-html-block.hypora-html-source')).toContainText('<script>alert(2)</script>')

  await editor.locator('p').filter({ hasText: '前文' }).click()
  await page.keyboard.press('End')
  await page.keyboard.type('改动')
  await page.keyboard.press('Control+S')
  await expect.poll(() => readFileSync(filePath, 'utf8')).toContain('改动')
  const saved = readFileSync(filePath, 'utf8')
  expect(saved).toContain('<div align="center">居中内容</div>')
  expect(saved).toContain('<span style="color:red" onclick="alert(1)">红字</span>')
  expect(saved).toContain('<img src="a.png" alt="图">')
  expect(saved).toContain('<script>alert(2)</script>')
  await app.close()
})

test('粘贴原生 HTML 文本时直接渲染为 HTML', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await expect(page.locator('#app')).toBeVisible()
  await page.keyboard.press('Control+N')
  const editor = page.locator('#app .ProseMirror')
  await expect(editor).toBeVisible()
  await editor.click()
  await app.evaluate(({ clipboard }) => clipboard.writeText('<div align="center">粘贴的 <b>HTML</b></div>'))
  await page.keyboard.press('Control+V')
  await expect(editor.locator('.hypora-html-block div[align="center"]')).toContainText('粘贴的')
  await expect(editor.locator('.hypora-html-block b')).toHaveText('HTML')
  const markdown = await page.evaluate(() => (window as any).__editor.getMarkdown() as string)
  expect(markdown).toContain('<div align="center">粘贴的 <b>HTML</b></div>')
  await app.close()
})
