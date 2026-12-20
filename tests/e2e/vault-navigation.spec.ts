import { existsSync } from 'node:fs'
import * as path from 'node:path'
import { expect, test } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import { copyFixtureDir, launchApp } from './helpers'

async function openVault(app: ElectronApplication, page: Page, dir: string): Promise<void> {
  await expect(page.locator('#app')).toBeVisible()
  await app.evaluate(({ dialog }, d) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [d] })
  }, dir)
  await page.keyboard.press('Control+Shift+O')
  await expect(page.locator('.vault-sidebar .vault-file', { hasText: '笔记一.md' })).toBeVisible()
}

test('方向键在文件树中移动焦点并展开/折叠目录', async () => {
  const dir = await copyFixtureDir('vault')
  const app = await launchApp()
  const page = await app.firstWindow()
  await openVault(app, page, dir)

  const dirNode = page.locator('.vault-dir', { hasText: '子目录' })
  await page.locator('.vault-file', { hasText: '笔记一.md' }).click()
  await expect(page.locator('.vault-item:focus')).toContainText('笔记一.md')

  await page.keyboard.press('ArrowUp')
  await expect(page.locator('.vault-item:focus')).toContainText('子目录')
  await expect(dirNode).toHaveAttribute('aria-expanded', 'false')

  await page.keyboard.press('ArrowRight')
  await expect(dirNode).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('.vault-item:focus')).toContainText('笔记二.md')

  await page.keyboard.press('ArrowLeft')
  await expect(page.locator('.vault-item:focus')).toContainText('子目录')
  await page.keyboard.press('ArrowLeft')
  await expect(dirNode).toHaveAttribute('aria-expanded', 'false')
  await app.close()
})

test('筛选文件只显示匹配项与祖先目录，Esc 恢复', async () => {
  const dir = await copyFixtureDir('vault')
  const app = await launchApp()
  const page = await app.firstWindow()
  await openVault(app, page, dir)

  const dirNode = page.locator('.vault-dir', { hasText: '子目录' })
  await expect(dirNode).toHaveAttribute('aria-expanded', 'false')
  const filter = page.locator('.vault-filter-input')
  await filter.fill('笔记二')
  await expect(page.locator('.vault-file', { hasText: '笔记二.md' })).toBeVisible()
  await expect(page.locator('.vault-file', { hasText: '笔记一.md' })).toHaveCount(0)
  await expect(dirNode).toBeVisible()

  await filter.press('Escape')
  await expect(filter).toHaveValue('')
  await expect(page.locator('.vault-file', { hasText: '笔记一.md' })).toBeVisible()
  // 过滤期间的强制展开不会写回用户的展开状态。
  await expect(dirNode).toHaveAttribute('aria-expanded', 'false')
  await app.close()
})

test('筛选无匹配时显示空树', async () => {
  const dir = await copyFixtureDir('vault')
  const app = await launchApp()
  const page = await app.firstWindow()
  await openVault(app, page, dir)

  await page.locator('.vault-filter-input').fill('不存在的内容')
  await expect(page.locator('.vault-item')).toHaveCount(0)
  await app.close()
})

test('重命名输入框中的方向键不会取消编辑', async () => {
  const dir = await copyFixtureDir('vault')
  const app = await launchApp()
  const page = await app.firstWindow()
  await openVault(app, page, dir)

  await page.locator('.vault-file', { hasText: '笔记一.md' }).click({ button: 'right' })
  await page.locator('.vault-menu').getByRole('menuitem', { name: '重命名' }).click()
  const input = page.locator('.vault-edit-input')
  await input.fill('笔记一改')
  await input.press('End')
  await input.press('Home')
  await expect(input).toBeFocused()
  await input.press('ArrowUp')
  await expect(input).toBeFocused()
  await input.press('Enter')
  await expect.poll(() => existsSync(path.join(dir, '笔记一改.md'))).toBe(true)
  await app.close()
})

test('过滤时方向键不改变已保存的展开状态', async () => {
  const dir = await copyFixtureDir('vault')
  const app = await launchApp()
  const page = await app.firstWindow()
  await openVault(app, page, dir)
  const dirNode = page.locator('.vault-dir', { hasText: '子目录' })
  await dirNode.click()
  await expect(dirNode).toHaveAttribute('aria-expanded', 'true')

  const filter = page.locator('.vault-filter-input')
  await filter.fill('笔记二')
  await expect(dirNode).toHaveAttribute('aria-expanded', 'true')
  await filter.press('Enter')
  await expect(page.locator('.vault-item:focus')).toContainText('子目录')
  await page.keyboard.press('ArrowLeft')

  await filter.click()
  await filter.press('Escape')
  await expect(dirNode).toHaveAttribute('aria-expanded', 'true')
  await app.close()
})
