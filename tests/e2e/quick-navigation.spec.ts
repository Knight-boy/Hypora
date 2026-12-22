import { expect, test } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { copyFixtureDir, launchApp } from './helpers'

async function openVault(app: ElectronApplication, page: Page, dir: string): Promise<void> {
  await expect(page.locator('#app')).toBeVisible()
  await app.evaluate(({ dialog }, d) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [d] })
  }, dir)
  await page.keyboard.press('Control+Shift+O')
  await expect(page.locator('.vault-sidebar .vault-file', { hasText: '笔记一.md' })).toBeVisible()
}

test('Ctrl+P 模糊搜索文件，上下键选择并回车打开', async () => {
  const dir = await copyFixtureDir('vault')
  const app = await launchApp()
  const page = await app.firstWindow()
  await openVault(app, page, dir)

  await page.keyboard.press('Control+P')
  const dialog = page.getByRole('dialog', { name: '快速打开' })
  await expect(dialog).toBeVisible()
  const input = dialog.getByRole('textbox')
  await input.fill('笔记')
  await expect(dialog.getByRole('option')).toHaveCount(2)
  await input.press('ArrowDown')
  await expect(dialog.getByRole('option').nth(1)).toHaveAttribute('aria-selected', 'true')
  await input.fill('笔记二')
  await expect(dialog.getByRole('option')).toHaveCount(1)
  await input.press('Enter')
  await expect(dialog).toHaveCount(0)
  await expect(page).toHaveTitle('笔记二 - Hypora')
  await app.close()
})

test('Ctrl+P 只打开一次弹窗，Esc 关闭', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await expect(page.locator('#app')).toBeVisible()
  await page.keyboard.press('Control+P')
  const dialog = page.getByRole('dialog', { name: '快速打开' })
  await expect(dialog).toBeVisible()
  // 菜单加速器与 preload 键盘映射同发时也只应打开一次（不能被第二次触发关掉）。
  await page.waitForTimeout(300)
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await app.close()
})

test('Ctrl+Shift+F 搜索内容，回车打开并高亮', async () => {
  const dir = await copyFixtureDir('vault')
  const app = await launchApp()
  const page = await app.firstWindow()
  await openVault(app, page, dir)

  await page.keyboard.press('Control+Shift+F')
  const dialog = page.getByRole('dialog', { name: '全库搜索' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('textbox').fill('第一份')
  await expect(dialog.locator('.vault-search-match')).toHaveCount(1)
  await expect(dialog.locator('.vault-search-file')).toContainText('笔记一.md')
  await dialog.getByRole('textbox').press('Enter')

  await expect(dialog).toHaveCount(0)
  await expect(page).toHaveTitle('笔记一 - Hypora')
  const findInput = page.locator('.find-bar input').first()
  await expect(findInput).toHaveValue('第一份')
  await expect(page.locator('.find-bar')).toContainText('1 / 1')
  await app.close()
})

test('没有打开文件夹时搜索给出提示且可 Esc 关闭', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await expect(page.locator('#app')).toBeVisible()
  await page.keyboard.press('Control+Shift+F')
  const dialog = page.getByRole('dialog', { name: '全库搜索' })
  await expect(dialog).toContainText('请先打开一个文件夹')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await app.close()
})

test('全库搜索索引随外部修改与删除更新', async () => {
  const dir = await copyFixtureDir('vault')
  const app = await launchApp()
  const page = await app.firstWindow()
  await openVault(app, page, dir)
  await page.keyboard.press('Control+Shift+F')
  const dialog = page.getByRole('dialog', { name: '全库搜索' })
  const input = dialog.getByRole('textbox')
  await input.fill('第一份')
  await expect(dialog.locator('.vault-search-match')).toHaveCount(1)

  writeFileSync(join(dir, '笔记一.md'), '# 笔记一\n\n新增内容。\n', 'utf8')
  await input.fill('新增内容')
  await expect(dialog.locator('.vault-search-match')).toHaveCount(1)

  rmSync(join(dir, '子目录', '笔记二.md'))
  await input.fill('第二份')
  await expect(dialog.locator('.vault-search-match')).toHaveCount(0)
  await app.close()
})

test('新查询等待期间不会用旧结果打开文件', async () => {
  const dir = await copyFixtureDir('vault')
  const app = await launchApp()
  const page = await app.firstWindow()
  await openVault(app, page, dir)

  await page.keyboard.press('Control+Shift+F')
  const dialog = page.getByRole('dialog', { name: '全库搜索' })
  const input = dialog.getByRole('textbox')
  await input.fill('第一份')
  await expect(dialog.locator('.vault-search-match')).toHaveCount(1)
  // 防抖完成前改成新查询并回车：旧结果必须已经不可用。
  await input.fill('第二份')
  await input.press('Enter')
  await expect(dialog).toBeVisible()
  await expect(page).toHaveTitle('Hypora')
  // 新结果到达后再回车，打开的是新查询对应的文件。
  await expect(dialog.locator('.vault-search-match')).toHaveCount(1)
  await input.press('Enter')
  await expect(page).toHaveTitle('笔记二 - Hypora')
  await app.close()
})
