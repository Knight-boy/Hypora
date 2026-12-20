import { promises as fs } from 'node:fs'
import * as path from 'node:path'
import { expect, test } from '@playwright/test'
import { copyFixture, launchApp, tmpDir } from './helpers'

async function writeNote(name: string, content: string): Promise<string> {
  const file = path.join(tmpDir(), name)
  await fs.writeFile(file, content, 'utf8')
  return file
}

test('Ctrl+F 高亮匹配、显示计数、Enter/Shift+Enter 跳转、Esc 清除且不脏', async () => {
  const file = await writeNote('note.md', 'alpha Alpha alpha 中文中文\n')
  const original = await fs.readFile(file)
  const app = await launchApp(file)
  const page = await app.firstWindow()
  const editor = page.locator('#app .ProseMirror')
  await expect(editor).toContainText('alpha Alpha alpha 中文中文')

  await page.keyboard.press('Control+F')
  const bar = page.locator('.find-bar')
  await expect(bar).toBeVisible()
  const search = page.locator('input[aria-label="查找"]')
  await expect(search).toBeFocused()
  await search.fill('alpha')
  await expect(page.locator('.find-count')).toHaveText('1 / 3')
  await expect(page.locator('.hypora-find-match')).toHaveCount(3)
  await expect(page.locator('.hypora-find-current')).toHaveCount(1)

  await search.press('Enter')
  await expect(page.locator('.find-count')).toHaveText('2 / 3')
  await search.press('Shift+Enter')
  await expect(page.locator('.find-count')).toHaveText('1 / 3')

  await bar.getByRole('button', { name: 'Aa' }).click()
  await expect(page.locator('.find-count')).toHaveText('1 / 2')
  await expect(page.locator('.hypora-find-match')).toHaveCount(2)

  await page.keyboard.press('Escape')
  await expect(bar).toHaveCount(0)
  await expect(page.locator('.hypora-find-match')).toHaveCount(0)
  await expect(page).toHaveTitle('note - Hypora')
  expect(await fs.readFile(file)).toEqual(original)
  await app.close()
})

test('Ctrl+H 替换当前、全部替换可一次撤销', async () => {
  const file = await writeNote('replace.md', 'foo foo foo\n')
  const app = await launchApp(file)
  const page = await app.firstWindow()
  const editor = page.locator('#app .ProseMirror')
  await expect(editor).toContainText('foo foo foo')

  await page.keyboard.press('Control+H')
  const bar = page.locator('.find-bar')
  await expect(bar).toBeVisible()
  const replaceInput = page.locator('input[aria-label="替换为"]')
  await expect(replaceInput).toBeFocused()
  await page.locator('input[aria-label="查找"]').fill('foo')
  await replaceInput.fill('bar')
  await bar.getByRole('button', { name: '替换', exact: true }).click()
  await expect(editor).toHaveText('bar foo foo')
  await expect(page.locator('.find-count')).toHaveText('1 / 2')
  await expect(page).toHaveTitle('replace * - Hypora')

  await editor.click()
  await page.keyboard.press('Control+Z')
  await expect(editor).toHaveText('foo foo foo')

  await page.keyboard.press('Control+H')
  await expect(bar).toBeVisible()
  await page.locator('input[aria-label="查找"]').fill('foo')
  await page.locator('input[aria-label="替换为"]').fill('bar')
  await bar.getByRole('button', { name: '全部替换' }).click()
  await expect(editor).toHaveText('bar bar bar')
  await editor.click()
  await page.keyboard.press('Control+Z')
  await expect(editor).toHaveText('foo foo foo')
  await app.close()
})

test('跨格式匹配替换保持匹配外格式', async () => {
  const file = await writeNote('format.md', '**粗体**普通\n')
  const app = await launchApp(file)
  const page = await app.firstWindow()
  const editor = page.locator('#app .ProseMirror')
  await expect(editor.locator('strong')).toHaveText('粗体')

  await page.keyboard.press('Control+H')
  const bar = page.locator('.find-bar')
  await page.locator('input[aria-label="查找"]').fill('体普')
  await expect(page.locator('.find-count')).toHaveText('1 / 1')
  expect(await page.locator('.hypora-find-match').count()).toBeGreaterThan(0)
  await page.locator('input[aria-label="替换为"]').fill('X')
  await bar.getByRole('button', { name: '全部替换' }).click()
  await expect(editor).toHaveText('粗X通')
  await expect(editor.locator('strong')).toHaveText('粗')

  await page.keyboard.press('Control+S')
  await expect.poll(() => fs.readFile(file, 'utf8')).toContain('**粗**X通')
  const saved = await fs.readFile(file, 'utf8')
  expect(saved).not.toContain('体普')
  await app.close()
})

test('切换标签、源码模式与关闭标签清除查找', async () => {
  const first = await writeNote('first.md', '# 第一\n\nalpha alpha\n')
  const second = await writeNote('second.md', '# 第二\n\nbeta beta\n')
  const app = await launchApp(first)
  const page = await app.firstWindow()
  await expect(page).toHaveTitle('first - Hypora')

  await page.evaluate(() => window.hypora.updateSettings({ autoSave: false }))
  await app.evaluate(({ dialog }, f) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] })
  }, second)
  await page.keyboard.press('Control+O')
  await expect(page).toHaveTitle('second - Hypora')

  await page.keyboard.press('Control+F')
  await page.locator('input[aria-label="查找"]').fill('beta')
  await expect(page.locator('.hypora-find-match')).toHaveCount(2)
  await page.locator('.tab', { hasText: 'first' }).click()
  await expect(page).toHaveTitle('first - Hypora')
  await expect(page.locator('.find-bar')).toHaveCount(0)
  await expect(page.locator('.hypora-find-match')).toHaveCount(0)

  await page.keyboard.press('Control+/')
  await expect(page.locator('.status-mode')).toHaveText('源码模式')
  await page.keyboard.press('Control+F')
  await page.waitForTimeout(200)
  await expect(page.locator('.find-bar')).toHaveCount(0)
  await page.keyboard.press('Control+/')
  await expect(page.locator('#app .ProseMirror')).toBeVisible()

  await page.keyboard.press('Control+F')
  await expect(page.locator('.find-bar')).toBeVisible()
  await page.keyboard.press('Control+W')
  await expect(page.locator('.find-bar')).toHaveCount(0)
  await app.close()
})

test('查找打开时编辑文档，高亮与计数同步更新', async () => {
  const file = await writeNote('live.md', 'foo foo\n')
  const app = await launchApp(file)
  const page = await app.firstWindow()
  const editor = page.locator('#app .ProseMirror')
  await expect(editor).toContainText('foo foo')

  await page.keyboard.press('Control+F')
  const search = page.locator('input[aria-label="查找"]')
  await search.fill('foo')
  await expect(page.locator('.find-count')).toHaveText('1 / 2')
  await expect(page.locator('.hypora-find-match')).toHaveCount(2)

  await editor.click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText(' foo')
  await expect(page.locator('.find-count')).toHaveText('1 / 3')
  await expect(page.locator('.hypora-find-match')).toHaveCount(3)
  await app.close()
})

test('修改查询时当前匹配锚定在之前的匹配位置', async () => {
  const file = await writeNote('anchor.md', 'alpha alpha alpha alpha\n')
  const app = await launchApp(file)
  const page = await app.firstWindow()
  const editor = page.locator('#app .ProseMirror')
  await expect(editor).toContainText('alpha alpha alpha alpha')

  await page.keyboard.press('Control+F')
  const search = page.locator('input[aria-label="查找"]')
  await search.fill('alpha')
  await expect(page.locator('.find-count')).toHaveText('1 / 4')
  await search.press('Enter')
  await expect(page.locator('.find-count')).toHaveText('2 / 4')
  await search.press('Enter')
  await expect(page.locator('.find-count')).toHaveText('3 / 4')
  await search.fill('alph')
  await expect(page.locator('.find-count')).toHaveText('3 / 4')
  await app.close()
})

test('编辑菜单里有查找与替换', async () => {
  const file = await copyFixture('basic.md')
  const app = await launchApp(file)
  const page = await app.firstWindow()
  await expect(page.locator('#app .ProseMirror')).toBeVisible()

  const clickEditItem = async (label: string): Promise<void> => {
    const clicked = await app.evaluate(({ Menu }, target) => {
      const edit = Menu.getApplicationMenu()?.items.find((entry) => entry.label === '编辑')
      const item = edit?.submenu?.items.find((entry) => entry.label === target)
      if (!item) return false
      item.click()
      return true
    }, label)
    expect(clicked).toBe(true)
  }

  await clickEditItem('查找')
  await expect(page.locator('.find-bar')).toBeVisible()
  await expect(page.locator('input[aria-label="替换为"]')).toHaveCount(0)
  await clickEditItem('替换')
  await expect(page.locator('input[aria-label="替换为"]')).toBeVisible()
  await expect(page.locator('input[aria-label="替换为"]')).toBeFocused()
  await app.close()
})
