import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { copyFixture, launchApp } from './helpers'

const FRONT_MATTER = '---\ntitle: 测试文档\ntags:\n  - 随笔\n---\n'

test('文件头显示为独立源码块，正文正常编辑，保存时文件头整段不变', async () => {
  const filePath = await copyFixture('frontmatter.md')
  const app = await launchApp(filePath)
  const page = await app.firstWindow()
  const frontMatter = page.locator('#app textarea.hypora-frontmatter')
  await expect(frontMatter).toBeVisible()
  await expect(frontMatter).toHaveValue(FRONT_MATTER)
  await expect(page.locator('#app .ProseMirror')).not.toContainText('测试文档')
  await expect(page.locator('#app h1')).toHaveText('正文标题')
  await expect(page.locator('#outline .outline-item')).toHaveCount(1)
  await expect(page.locator('#outline .outline-item')).toHaveText('正文标题')

  await page.locator('#app .ProseMirror p').filter({ hasText: '正文内容' }).click()
  await page.keyboard.press('End')
  await page.keyboard.type('补充')
  await page.keyboard.press('Control+S')
  await expect.poll(() => readFileSync(filePath, 'utf8')).toContain('正文内容补充')
  let saved = readFileSync(filePath, 'utf8')
  expect(saved.startsWith(FRONT_MATTER)).toBe(true)
  await expect(frontMatter).toHaveValue(FRONT_MATTER)

  await frontMatter.fill('---\ntitle: 新标题\n---\n')
  await page.keyboard.press('Control+S')
  await expect.poll(() => readFileSync(filePath, 'utf8')).toContain('title: 新标题')
  saved = readFileSync(filePath, 'utf8')
  expect(saved.startsWith('---\ntitle: 新标题\n---\n')).toBe(true)
  expect(saved).toContain('正文内容补充')
  await app.close()
})

test('没有文件头的文档不显示文件头源码块', async () => {
  const app = await launchApp(await copyFixture('basic.md'))
  const page = await app.firstWindow()
  await expect(page.locator('#app .ProseMirror table')).toBeVisible()
  await expect(page.locator('#app textarea.hypora-frontmatter')).toHaveCount(0)
  await app.close()
})
