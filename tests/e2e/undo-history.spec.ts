import { expect, test } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import { copyFixture, launchApp } from './helpers'

async function openFile(app: ElectronApplication, page: Page, file: string, title: string): Promise<void> {
  await app.evaluate(({ dialog }, f) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] })
  }, file)
  await page.keyboard.press('Control+O')
  await expect(page.locator('.tab-title', { hasText: title })).toBeVisible()
}

test('切回标签后 Ctrl+Z 撤销该标签的输入，重做恢复', async () => {
  const app = await launchApp(await copyFixture('basic.md'))
  const page = await app.firstWindow()
  await expect(page).toHaveTitle('basic - Hypora')
  await openFile(app, page, await copyFixture('table.md'), 'table')

  await page.locator('.tab', { hasText: 'basic' }).click()
  await expect(page).toHaveTitle('basic - Hypora')
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('撤销我')
  await expect(page.locator('#app .ProseMirror')).toContainText('撤销我')

  await page.locator('.tab', { hasText: 'table' }).click()
  await expect(page).toHaveTitle('table - Hypora')
  await page.locator('.tab', { hasText: 'basic' }).click()
  await expect(page).toHaveTitle('basic - Hypora')

  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+Z')
  await expect(page.locator('#app .ProseMirror')).not.toContainText('撤销我')
  await page.keyboard.press('Control+Shift+Z')
  await expect(page.locator('#app .ProseMirror')).toContainText('撤销我')
  await app.close()
})

test('在 A 撤销不影响 B 的内容', async () => {
  const app = await launchApp(await copyFixture('basic.md'))
  const page = await app.firstWindow()
  await expect(page).toHaveTitle('basic - Hypora')
  await openFile(app, page, await copyFixture('table.md'), 'table')

  await page.locator('.tab', { hasText: 'basic' }).click()
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('A的输入')

  await page.locator('.tab', { hasText: 'table' }).click()
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('B的输入')
  await expect(page.locator('#app .ProseMirror')).toContainText('B的输入')

  await page.locator('.tab', { hasText: 'basic' }).click()
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+Z')
  await expect(page.locator('#app .ProseMirror')).not.toContainText('A的输入')

  await page.locator('.tab', { hasText: 'table' }).click()
  await expect(page.locator('#app .ProseMirror')).toContainText('B的输入')
  await app.close()
})

test('源码模式来回切换后仍可撤销', async () => {
  const app = await launchApp(await copyFixture('basic.md'))
  const page = await app.firstWindow()
  await expect(page).toHaveTitle('basic - Hypora')
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('源码前')
  await expect(page.locator('#app .ProseMirror')).toContainText('源码前')

  await page.keyboard.press('Control+/')
  await expect(page.locator('.hypora-source-editor')).toBeVisible()
  await page.keyboard.press('Control+/')
  await expect(page.locator('#app .ProseMirror')).toBeVisible()

  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+Z')
  await expect(page.locator('#app .ProseMirror')).not.toContainText('源码前')
  await app.close()
})
