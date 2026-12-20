import { existsSync, readFileSync } from 'node:fs'
import * as path from 'node:path'
import { expect, test } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import { copyFixtureDir, launchApp } from './helpers'

async function openVault(app: ElectronApplication, page: Page, dir: string): Promise<void> {
  await app.evaluate(({ dialog }, d) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [d] })
  }, dir)
  await page.keyboard.press('Control+Shift+O')
  await expect(page.locator('.vault-sidebar .vault-file', { hasText: '笔记一.md' })).toBeVisible()
}

async function reloadWithAutoSaveOff(page: Page): Promise<void> {
  await page.evaluate(() => window.hypora.updateSettings({ autoSave: false }))
  await page.reload()
  await expect(page.locator('.vault-sidebar .vault-file', { hasText: '笔记一.md' })).toBeVisible()
}

test('右键目录新建笔记并打开', async () => {
  const dir = await copyFixtureDir('vault')
  const app = await launchApp()
  const page = await app.firstWindow()
  await openVault(app, page, dir)

  await page.locator('.vault-dir', { hasText: '子目录' }).click({ button: 'right' })
  await page.locator('.vault-menu').getByRole('menuitem', { name: '新建笔记' }).click()
  const input = page.locator('.vault-edit-input')
  await expect(input).toBeVisible()
  await input.fill('新笔记')
  await input.press('Enter')

  await expect(page).toHaveTitle('新笔记 - Hypora')
  await expect(page.locator('.vault-file', { hasText: '新笔记.md' })).toBeVisible()
  expect(existsSync(path.join(dir, '子目录', '新笔记.md'))).toBe(true)
  await app.close()
})

test('重命名打开中的文件，标签与路径同步', async () => {
  const dir = await copyFixtureDir('vault')
  const app = await launchApp()
  const page = await app.firstWindow()
  await openVault(app, page, dir)

  await page.locator('.vault-file', { hasText: '笔记一.md' }).click()
  await expect(page).toHaveTitle('笔记一 - Hypora')
  await page.locator('.vault-file', { hasText: '笔记一.md' }).click({ button: 'right' })
  await page.locator('.vault-menu').getByRole('menuitem', { name: '重命名' }).click()
  const input = page.locator('.vault-edit-input')
  await input.fill('改名后')
  await input.press('Enter')

  await expect(page).toHaveTitle('改名后 - Hypora')
  await expect(page.locator('.tab-title')).toContainText('改名后')
  expect(existsSync(path.join(dir, '笔记一.md'))).toBe(false)
  expect(existsSync(path.join(dir, '改名后.md'))).toBe(true)

  // 重命名后的标签继续编辑并保存到新路径。
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('重命名后编辑')
  await page.keyboard.press('Control+S')
  await expect
    .poll(() => readFileSync(path.join(dir, '改名后.md'), 'utf8'))
    .toContain('重命名后编辑')
  await app.close()
})

test('重命名有未保存修改的文件被拒绝', async () => {
  const dir = await copyFixtureDir('vault')
  const app = await launchApp()
  const page = await app.firstWindow()
  await openVault(app, page, dir)
  await reloadWithAutoSaveOff(page)

  await page.locator('.vault-file', { hasText: '笔记一.md' }).click()
  await expect(page).toHaveTitle('笔记一 - Hypora')
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('未保存修改')
  await expect(page).toHaveTitle('笔记一 * - Hypora')

  await page.locator('.vault-file', { hasText: '笔记一.md' }).click({ button: 'right' })
  await page.locator('.vault-menu').getByRole('menuitem', { name: '重命名' }).click()
  const input = page.locator('.vault-edit-input')
  await input.fill('不应生效')
  await input.press('Enter')

  await expect(page.locator('.vault-edit-error')).toContainText('该文件有未保存的修改')
  expect(existsSync(path.join(dir, '笔记一.md'))).toBe(true)
  expect(existsSync(path.join(dir, '不应生效.md'))).toBe(false)
  await app.close()
})

test('删除文件后文件树与标签同步', async () => {
  const dir = await copyFixtureDir('vault')
  const app = await launchApp()
  const page = await app.firstWindow()
  await openVault(app, page, dir)
  await page.locator('.vault-file', { hasText: '笔记一.md' }).click()
  await expect(page).toHaveTitle('笔记一 - Hypora')
  await page.evaluate(() => {
    window.confirm = () => true
  })
  await page.locator('.vault-file', { hasText: '笔记一.md' }).click({ button: 'right' })
  await page.locator('.vault-menu').getByRole('menuitem', { name: '删除' }).click()

  await expect(page.locator('.vault-file', { hasText: '笔记一.md' })).toHaveCount(0)
  await expect(page.locator('.tab')).toHaveCount(0)
  await expect(page).toHaveTitle('Hypora')
  expect(existsSync(path.join(dir, '笔记一.md'))).toBe(false)
  await app.close()
})

test('删除有未保存修改的文件被拒绝且不弹确认', async () => {
  const dir = await copyFixtureDir('vault')
  const app = await launchApp()
  const page = await app.firstWindow()
  await openVault(app, page, dir)
  await reloadWithAutoSaveOff(page)
  await page.locator('.vault-file', { hasText: '笔记一.md' }).click()
  await expect(page).toHaveTitle('笔记一 - Hypora')
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('未保存修改')
  await expect(page).toHaveTitle('笔记一 * - Hypora')
  await page.evaluate(() => {
    ;(window as unknown as { __confirmCalls: number }).__confirmCalls = 0
    window.confirm = () => {
      ;(window as unknown as { __confirmCalls: number }).__confirmCalls += 1
      return true
    }
  })
  await page.locator('.vault-file', { hasText: '笔记一.md' }).click({ button: 'right' })
  await page.locator('.vault-menu').getByRole('menuitem', { name: '删除' }).click()

  await expect(page.getByText('该文件有未保存的修改，请先保存或关闭')).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { __confirmCalls: number }).__confirmCalls)).toBe(0)
  expect(existsSync(path.join(dir, '笔记一.md'))).toBe(true)
  await app.close()
})

test('拖拽文件到目录完成移动并同步标签', async () => {
  const dir = await copyFixtureDir('vault')
  const app = await launchApp()
  const page = await app.firstWindow()
  await openVault(app, page, dir)
  await page.locator('.vault-file', { hasText: '笔记一.md' }).click()
  await expect(page).toHaveTitle('笔记一 - Hypora')

  await page
    .locator('.vault-file', { hasText: '笔记一.md' })
    .dragTo(page.locator('.vault-dir', { hasText: '子目录' }))

  await expect.poll(() => existsSync(path.join(dir, '子目录', '笔记一.md'))).toBe(true)
  expect(existsSync(path.join(dir, '笔记一.md'))).toBe(false)
  // 标签仍指向移动后的文件，继续编辑保存到新位置。
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('移动后编辑')
  await page.keyboard.press('Control+S')
  await expect
    .poll(() => readFileSync(path.join(dir, '子目录', '笔记一.md'), 'utf8'))
    .toContain('移动后编辑')
  await app.close()
})

test('目录中有打开的文件时重命名目录被拒绝', async () => {
  const dir = await copyFixtureDir('vault')
  const app = await launchApp()
  const page = await app.firstWindow()
  await openVault(app, page, dir)
  await page.locator('.vault-dir', { hasText: '子目录' }).click()
  await page.locator('.vault-file', { hasText: '笔记二.md' }).click()
  await expect(page).toHaveTitle('笔记二 - Hypora')

  await page.locator('.vault-dir', { hasText: '子目录' }).click({ button: 'right' })
  await page.locator('.vault-menu').getByRole('menuitem', { name: '重命名' }).click()
  const input = page.locator('.vault-edit-input')
  await input.fill('新目录名')
  await input.press('Enter')

  await expect(page.locator('.vault-edit-error')).toContainText('目录中有打开的文件')
  expect(existsSync(path.join(dir, '子目录'))).toBe(true)
  expect(existsSync(path.join(dir, '新目录名'))).toBe(false)
  await app.close()
})
