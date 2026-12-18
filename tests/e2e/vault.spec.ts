import { promises as fs } from 'node:fs'
import * as path from 'node:path'
import { expect, test } from '@playwright/test'
import { copyFixtureDir, launchApp } from './helpers'

test('打开文件夹后显示文件树，点击文件打开', async () => {
  const dir = await copyFixtureDir('vault')
  const app = await launchApp()
  const page = await app.firstWindow()
  await app.evaluate(({ dialog }, d) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [d] })
  }, dir)
  await page.keyboard.press('Control+Shift+O')
  await expect(page.getByText('笔记一.md')).toBeVisible()
  await expect(page.getByText('子目录')).toBeVisible()
  await page.getByText('子目录').click()
  await page.getByText('笔记二.md').click()
  await expect(page).toHaveTitle('笔记二 - Hypora')
  await expect(page.locator('.vault-sidebar .vault-file-active')).toHaveText('笔记二.md')
  await app.close()
})

test('顶部不显示文章名，可右键标签或文件树打开所在文件夹', async () => {
  const dir = await copyFixtureDir('vault')
  const app = await launchApp()
  const page = await app.firstWindow()
  await app.evaluate(({ dialog, shell }, d) => {
    ;(globalThis as any).__revealed = []
    shell.showItemInFolder = (filePath) => {
      ;(globalThis as any).__revealed.push(filePath)
    }
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [d] })
  }, dir)
  await page.keyboard.press('Control+Shift+O')
  await page.getByText('笔记一.md').click()
  await expect(page).toHaveTitle('笔记一 - Hypora')
  await expect(page.locator('.status-file')).toHaveCount(0)
  await expect(page.locator('.status-bar')).not.toContainText('笔记一')
  await expect(page.locator('.status-bar')).not.toContainText(dir)

  await page.locator('.tab', { hasText: '笔记一' }).click({ button: 'right' })
  await page.locator('.tab-menu').getByRole('menuitem', { name: '在文件夹中显示' }).click()
  await expect
    .poll(() => app.evaluate(() => ((globalThis as any).__revealed as string[]).slice()))
    .toEqual([path.join(dir, '笔记一.md')])

  await page.getByText('子目录').click()
  await page.locator('.vault-file', { hasText: '笔记二.md' }).click({ button: 'right' })
  await page.locator('.vault-menu').getByRole('menuitem', { name: '在文件夹中显示' }).click()
  await expect
    .poll(() => app.evaluate(() => ((globalThis as any).__revealed as string[]).slice()))
    .toEqual([path.join(dir, '笔记一.md'), path.join(dir, '子目录', '笔记二.md')])
  await app.close()
})

test('外部新建文件后文件树自动刷新', async () => {
  const dir = await copyFixtureDir('vault')
  const app = await launchApp()
  const page = await app.firstWindow()
  await app.evaluate(({ dialog }, d) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [d] })
  }, dir)
  await page.keyboard.press('Control+Shift+O')
  await expect(page.getByText('笔记一.md')).toBeVisible()
  await fs.writeFile(path.join(dir, '新笔记.md'), '# 新')
  await expect(page.getByText('新笔记.md')).toBeVisible({ timeout: 5000 })
  await app.close()
})

test('文件夹被删除后停止监听且不崩溃', async () => {
  const dir = await copyFixtureDir('vault')
  const app = await launchApp()
  const page = await app.firstWindow()
  await app.evaluate(({ dialog }, d) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [d] })
  }, dir)
  await page.keyboard.press('Control+Shift+O')
  await expect(page.getByText('笔记一.md')).toBeVisible()
  await fs.rm(dir, { recursive: true, force: true })
  await expect(page.getByText('笔记一.md')).toHaveCount(0, { timeout: 5000 })
  await page.keyboard.press('Control+N')
  await expect(page).toHaveTitle('未命名 - Hypora')
  await app.close()
})

test('文件菜单的打开文件夹同样能打开文件夹', async () => {
  const dir = await copyFixtureDir('vault')
  const app = await launchApp()
  const page = await app.firstWindow()
  await app.evaluate(({ dialog }, d) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [d] })
  }, dir)
  const clicked = await app.evaluate(({ Menu }) => {
    const item = Menu.getApplicationMenu()
      ?.items.find((entry) => entry.label === '文件')
      ?.submenu?.items.find((entry) => entry.label === '打开文件夹')
    if (!item) return false
    item.click()
    return true
  })
  expect(clicked).toBe(true)
  await expect(page.getByText('笔记一.md')).toBeVisible()
  await app.close()
})

test('重新打开文件夹时恢复上次打开的文档', async () => {
  const dir = await copyFixtureDir('vault')
  const app = await launchApp()
  const page = await app.firstWindow()
  await app.evaluate(({ dialog }, d) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [d] })
  }, dir)
  await page.keyboard.press('Control+Shift+O')
  await page.getByText('子目录').click()
  await page.getByText('笔记二.md').click()
  await expect(page).toHaveTitle('笔记二 - Hypora')
  await page.reload()
  await expect(page).toHaveTitle('笔记二 - Hypora')
  await app.close()
})
