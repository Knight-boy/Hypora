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
