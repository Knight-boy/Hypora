import { existsSync, writeFileSync } from 'node:fs'
import { promises as fs } from 'node:fs'
import * as path from 'node:path'
import { expect, test } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import { copyFixture, launchApp, tmpDir } from './helpers'

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
)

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

test('插入菜单包含行内公式、脚注、图片与详情折叠', async () => {
  const app = await launchApp()
  const labels = await app.evaluate(({ Menu }) => {
    const menu = Menu.getApplicationMenu()
    const insert = menu?.items.find((item) => item.label === '插入')
    return insert?.submenu?.items.filter((item) => item.type !== 'separator').map((item) => item.label) ?? []
  })
  expect(labels).toEqual(
    expect.arrayContaining(['行内公式', '脚注', '详情折叠', '图片…']),
  )
  expect(
    await app.evaluate(({ Menu }) => Boolean(Menu.getApplicationMenu()?.getMenuItemById('insert-inline-math'))),
  ).toBe(true)
  expect(
    await app.evaluate(({ Menu }) => Boolean(Menu.getApplicationMenu()?.getMenuItemById('insert-footnote'))),
  ).toBe(true)
  expect(
    await app.evaluate(({ Menu }) => Boolean(Menu.getApplicationMenu()?.getMenuItemById('insert-details'))),
  ).toBe(true)
  expect(
    await app.evaluate(({ Menu }) => Boolean(Menu.getApplicationMenu()?.getMenuItemById('insert-image'))),
  ).toBe(true)
  await app.close()
})

test('插入菜单插入行内公式并写回 Markdown', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await newDocument(page)
  const editor = page.locator('#app .ProseMirror')
  await editor.click()
  await page.keyboard.type('前文')
  await clickMenuItem(app, 'insert-inline-math')
  await expect(editor.locator('.hypora-math-inline')).toHaveCount(1)
  const markdown = await markdownOf(page)
  expect(markdown).toContain('前文$x^2$')
  await app.close()
})

test('插入菜单插入脚注引用与定义，重复插入使用不同标签', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await newDocument(page)
  const editor = page.locator('#app .ProseMirror')
  await editor.click()
  await page.keyboard.type('正文')
  await clickMenuItem(app, 'insert-footnote')
  await expect(editor.locator('sup.hypora-footnote-ref')).toHaveCount(1)
  await expect(editor.locator('sup.hypora-footnote-ref')).toHaveText('1')
  await expect(editor.locator('dl[data-type="footnote_definition"]')).toHaveCount(1)
  await expect(editor.locator('dl[data-type="footnote_definition"]')).toContainText('脚注内容')
  let markdown = await markdownOf(page)
  expect(markdown).toContain('正文[^1]')
  expect(markdown).toContain('[^1]: 脚注内容')

  await editor.click()
  await page.keyboard.press('Control+End')
  await clickMenuItem(app, 'insert-footnote')
  await expect(editor.locator('sup.hypora-footnote-ref')).toHaveCount(2)
  await expect(editor.locator('sup.hypora-footnote-ref').nth(1)).toHaveText('2')
  await expect(editor.locator('dl[data-type="footnote_definition"]')).toHaveCount(2)
  markdown = await markdownOf(page)
  expect(markdown).toContain('[^2]')
  expect(markdown).toContain('[^2]: 脚注内容')
  await app.close()
})

test('插入详情折叠块后可直接输入折叠内容并写回 HTML', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await newDocument(page)
  const editor = page.locator('#app .ProseMirror')
  await editor.click()
  await clickMenuItem(app, 'insert-details')
  const details = editor.locator('details')
  await expect(details).toBeVisible()
  await expect(details.locator('summary')).toHaveText('折叠标题')
  await page.keyboard.type('折叠正文')
  await expect(details).toContainText('折叠正文')
  const markdown = await markdownOf(page)
  expect(markdown).toContain('<details>\n<summary>折叠标题</summary>')
  expect(markdown).toContain('折叠正文')
  expect(markdown).toContain('</details>')
  await app.close()
})

test('插入图片菜单通过文件选择框导入图片到 assets 并插入引用', async () => {
  const file = await copyFixture('basic.md')
  const sourceDir = tmpDir()
  const source = path.join(sourceDir, '示例图片.png')
  writeFileSync(source, PNG)
  const app = await launchApp(file)
  const page = await app.firstWindow()
  const editor = page.locator('#app .ProseMirror')
  await expect(editor).toBeVisible()
  await app.evaluate(({ dialog }, target) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [target] })
  }, source)
  const before = await page.evaluate(() => (window as any).__editor.getMarkdown() as string)
  await editor.click()
  await page.keyboard.press('Control+End')
  await clickMenuItem(app, 'insert-image')
  await expect(editor.locator('.hypora-image-node')).toHaveCount(1)
  await expect
    .poll(async () => (await fs.readdir(path.join(path.dirname(file), 'assets')).catch(() => [])).length)
    .toBe(1)
  const markdown = await markdownOf(page)
  expect(markdown).toContain('![示例图片](assets/')
  expect(markdown).not.toBe(before)
  const files = await fs.readdir(path.join(path.dirname(file), 'assets'))
  expect((await fs.readFile(path.join(path.dirname(file), 'assets', files[0]))).equals(PNG)).toBe(true)
  await expect(editor.locator('.hypora-image-node img')).toHaveAttribute('src', /^hypora-file:/)
  await app.close()
})

test('取消图片文件选择框不会插入图片', async () => {
  const file = await copyFixture('basic.md')
  const app = await launchApp(file)
  const page = await app.firstWindow()
  const editor = page.locator('#app .ProseMirror')
  await expect(editor).toBeVisible()
  await app.evaluate(({ dialog }) => {
    dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] })
  })
  await editor.click()
  await clickMenuItem(app, 'insert-image')
  await page.waitForTimeout(200)
  await expect(editor.locator('.hypora-image-node')).toHaveCount(0)
  expect(existsSync(path.join(path.dirname(file), 'assets'))).toBe(false)
  await app.close()
})
