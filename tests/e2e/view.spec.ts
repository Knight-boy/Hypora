import { existsSync, readFileSync } from 'node:fs'
import * as path from 'node:path'
import { expect, test } from '@playwright/test'
import { copyFixture, copyFixtureDir, launchApp, launchAppWithUserData, tmpDir } from './helpers'

test('Ctrl+/ 切换源码模式，源码编辑保存后切回所见即所得', async () => {
  const filePath = await copyFixture('outline.md')
  const app = await launchApp(filePath)
  const page = await app.firstWindow()
  const editor = page.locator('#app .ProseMirror')
  await expect(editor).toBeVisible()
  // 关闭自动保存，确保文件内容由显式 Ctrl+S 写入。
  await app.evaluate(({ Menu }) => {
    Menu.getApplicationMenu()?.getMenuItemById('toggle-autosave')?.click()
  })
  await expect
    .poll(() => page.evaluate(() => window.hypora.getSettings().then((settings) => settings.autoSave)))
    .toBe(false)
  const before = await page.evaluate(() => (window as any).__editor.getMarkdown() as string)

  await page.keyboard.press('Control+/')
  const source = page.locator('.hypora-source-editor')
  await expect(source).toBeVisible()
  await expect(editor).toHaveCount(0)
  await expect(source).toHaveValue(before)
  await expect(page.locator('.status-mode')).toHaveText('源码模式')

  const nextMarkdown = '# 源码标题\n\n正文 $x^2$ 与 **加粗**。\n\n## 二级\n\n- 列表项\n'
  await source.fill(nextMarkdown)
  await expect(page).toHaveTitle('outline * - Hypora')
  await expect(source).toBeFocused()
  await page.waitForTimeout(100)
  await page.keyboard.press('Control+S')
  await expect.poll(() => readFileSync(filePath, 'utf8')).toBe(nextMarkdown)
  await expect(page).toHaveTitle('outline - Hypora')

  await page.keyboard.press('Control+/')
  const editorAgain = page.locator('#app .ProseMirror')
  await expect(editorAgain).toBeVisible()
  await expect(editorAgain.locator('.katex')).toHaveCount(1)
  await expect(editorAgain.locator('strong')).toHaveText('加粗')
  await expect(page.locator('#outline .outline-item').first()).toHaveText('源码标题')
  const markdown = await page.evaluate(() => (window as any).__editor.getMarkdown() as string)
  expect(markdown).toContain('正文 $x^2$')
  await app.close()
})

test('未命名文档可通过菜单进入源码模式并保存', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await expect(page.getByRole('heading', { name: 'Hypora' })).toBeVisible()
  await page.keyboard.press('Control+N')
  await expect(page.locator('#app .ProseMirror')).toBeVisible()

  await app.evaluate(({ Menu }) => {
    Menu.getApplicationMenu()?.getMenuItemById('toggle-source-mode')?.click()
  })
  const source = page.locator('.hypora-source-editor')
  await expect(source).toBeVisible()
  await expect(page.locator('.status-mode')).toHaveText('源码模式')

  const target = path.join(tmpDir(), '源码保存.md')
  await app.evaluate(({ dialog }, targetPath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: targetPath })
  }, target)
  const content = '# 未命名源码\n\n原始 **Markdown** 文本\n'
  await source.fill(content)
  await page.keyboard.press('Control+S')
  await expect.poll(() => (existsSync(target) ? readFileSync(target, 'utf8') : '')).toBe(content)
  await expect(page).toHaveTitle('源码保存 - Hypora')
  await expect(page.locator('.status-mode')).toHaveText('源码模式')
  await app.close()
})

test('菜单与快捷键可隐藏和显示侧边栏', async () => {
  const dir = await copyFixtureDir('vault')
  const app = await launchApp()
  const page = await app.firstWindow()
  await app.evaluate(({ dialog }, folder) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
  }, dir)
  await page.keyboard.press('Control+Shift+O')
  await page.getByText('笔记一.md').click()
  await expect(page.locator('.left-sidebar')).toBeVisible()
  await expect(page.locator('.vault-sidebar')).toBeVisible()
  await expect(page.locator('.sidebar-tabs')).toBeVisible()

  await app.evaluate(({ Menu }) => {
    Menu.getApplicationMenu()?.getMenuItemById('toggle-sidebar')?.click()
  })
  await expect(page.locator('.left-sidebar')).toHaveCount(0)
  await expect(page.locator('.vault-sidebar')).toHaveCount(0)
  await expect(page.locator('.sidebar-tabs')).toHaveCount(0)
  await expect(page.locator('#app .ProseMirror')).toBeVisible()
  await expect
    .poll(() => page.evaluate(() => window.hypora.getSettings().then((settings) => settings.sidebarVisible)))
    .toBe(false)

  // 与上一次菜单切换保持间隔，避免跨来源去重把紧接着的快捷键当成同一次操作。
  await page.waitForTimeout(150)
  await page.keyboard.press('Control+Shift+L')
  await expect(page.locator('.left-sidebar')).toBeVisible()
  await expect(page.locator('.vault-sidebar')).toBeVisible()
  await expect(page.locator('.sidebar-tabs')).toBeVisible()
  await page.locator('.sidebar-tabs').getByRole('tab', { name: '大纲' }).click()
  await expect(page.locator('#outline')).toBeVisible()
  await expect
    .poll(() => page.evaluate(() => window.hypora.getSettings().then((settings) => settings.sidebarVisible)))
    .toBe(true)
  await app.close()
})

test('侧边栏可拖动缩放并持久化宽度', async () => {
  const userData = tmpDir()
  const dir = await copyFixtureDir('vault')
  const app = await launchAppWithUserData(userData)
  const page = await app.firstWindow()
  await app.evaluate(({ dialog }, folder) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
  }, dir)
  await page.keyboard.press('Control+Shift+O')
  await page.getByText('笔记一.md').click()
  await expect(page).toHaveTitle('笔记一 - Hypora')

  const sidebar = page.locator('.left-sidebar')
  const resizer = page.locator('.sidebar-resizer')
  await expect(resizer).toBeVisible()
  await expect.poll(() => sidebar.boundingBox().then((box) => Math.round(box?.width ?? 0))).toBe(240)
  const handle = await resizer.boundingBox()
  expect(handle).not.toBeNull()
  const startX = handle!.x + handle!.width / 2
  const midY = handle!.y + handle!.height / 2
  await page.mouse.move(startX, midY)
  await page.mouse.down()
  await page.mouse.move(startX + 100, midY, { steps: 5 })
  await page.mouse.up()
  await expect.poll(() => sidebar.boundingBox().then((box) => Math.round(box?.width ?? 0))).toBe(340)
  await expect.poll(() => page.evaluate(() => window.hypora.getSettings().then((s) => s.sidebarWidth))).toBe(340)

  const handle2 = await resizer.boundingBox()
  await page.mouse.move(handle2!.x + handle2!.width / 2, midY)
  await page.mouse.down()
  await page.mouse.move(0, midY, { steps: 5 })
  await page.mouse.up()
  await expect.poll(() => sidebar.boundingBox().then((box) => Math.round(box?.width ?? 0))).toBe(160)
  await expect.poll(() => page.evaluate(() => window.hypora.getSettings().then((s) => s.sidebarWidth))).toBe(160)

  await resizer.focus()
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => sidebar.boundingBox().then((box) => Math.round(box?.width ?? 0))).toBe(176)
  await expect.poll(() => page.evaluate(() => window.hypora.getSettings().then((s) => s.sidebarWidth))).toBe(176)
  await expect(resizer).toHaveAttribute('aria-valuenow', '176')

  await expect.poll(() => page.evaluate(() => window.hypora.getSettings().then((s) => s.lastFolder))).toBe(dir)
  await app.close()
  const app2 = await launchAppWithUserData(userData)
  const page2 = await app2.firstWindow()
  await expect(page2.locator('.left-sidebar')).toBeVisible()
  await expect
    .poll(() => page2.locator('.left-sidebar').boundingBox().then((box) => Math.round(box?.width ?? 0)))
    .toBe(176)
  await app2.close()
})

test('源码模式下的未保存修改会写入崩溃恢复副本', async () => {
  test.setTimeout(60000)
  const userData = tmpDir()
  const app1 = await launchAppWithUserData(userData)
  const page1 = await app1.firstWindow()
  await expect(page1.locator('#app')).toBeVisible()
  await page1.keyboard.press('Control+N')
  await expect(page1.locator('#app .ProseMirror')).toBeVisible()
  await page1.keyboard.press('Control+/')
  const source = page1.locator('.hypora-source-editor')
  await expect(source).toBeVisible()
  await source.fill('# 源码恢复\n\n未保存的源码内容\n')
  await expect
    .poll(() => page1.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)), { timeout: 15000 })
    .toBe(1)
  app1.process().kill()
  await app1.close().catch(() => undefined)

  const app2 = await launchAppWithUserData(userData)
  const page2 = await app2.firstWindow()
  await expect(page2.locator('.recovery-item')).toHaveCount(1)
  await page2.locator('.recovery-item button', { hasText: '恢复' }).click()
  await expect(page2.locator('#app .ProseMirror')).toContainText('未保存的源码内容')
  await app2.close()
})
