import { promises as fs } from 'node:fs'
import * as path from 'node:path'
import { expect, test } from '@playwright/test'
import { copyFixture, launchApp, tmpDir } from './helpers'

test('保存两次后可从历史版本恢复上一版内容', async () => {
  const file = await copyFixture('basic.md')
  const app = await launchApp(file)
  const page = await app.firstWindow()
  await expect(page).toHaveTitle('basic - Hypora')
  await page.evaluate(() => window.hypora.updateSettings({ autoSave: false }))
  await page.reload()
  const editor = page.locator('#app .ProseMirror')
  await expect(editor).toBeVisible()

  await editor.click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('第一版')
  await page.keyboard.press('Control+S')
  await expect(page).toHaveTitle('basic - Hypora')
  await editor.click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('第二版')
  await page.keyboard.press('Control+S')
  await expect(page).toHaveTitle('basic - Hypora')

  await page.locator('.tab', { hasText: 'basic' }).click({ button: 'right' })
  await page.locator('.tab-menu').getByRole('menuitem', { name: '历史版本' }).click()
  const dialog = page.getByRole('dialog', { name: '历史版本' })
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('.version-item').first()).toBeVisible()
  // 最新一份是第二次保存前的“第一版”。
  await expect(dialog.locator('.version-preview')).toContainText('第一版')
  await expect(dialog.locator('.version-preview')).not.toContainText('第二版')
  await dialog.getByRole('button', { name: '恢复' }).click()
  await expect(dialog).toHaveCount(0)

  await expect(editor).toContainText('第一版')
  await expect(page).toHaveTitle('basic * - Hypora')
  expect(await fs.readFile(file, 'utf8')).toContain('第二版')

  await page.keyboard.press('Control+S')
  await expect(page).toHaveTitle('basic - Hypora')
  expect(await fs.readFile(file, 'utf8')).toContain('第一版')
  expect(await fs.readFile(file, 'utf8')).not.toContain('第二版')

  // 恢复前的内容也被备份成新的一版。
  await page.locator('.tab', { hasText: 'basic' }).click({ button: 'right' })
  await page.locator('.tab-menu').getByRole('menuitem', { name: '历史版本' }).click()
  await expect(page.getByRole('dialog', { name: '历史版本' }).locator('.version-preview')).toContainText('第二版')
  await app.close()
})

test('恢复历史版本前会确认，拒绝则保留未保存修改', async () => {
  const file = await copyFixture('basic.md')
  const app = await launchApp(file)
  const page = await app.firstWindow()
  await expect(page).toHaveTitle('basic - Hypora')
  await page.evaluate(() => window.hypora.updateSettings({ autoSave: false }))
  await page.reload()
  const editor = page.locator('#app .ProseMirror')
  await expect(editor).toBeVisible()

  await editor.click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('第一版')
  await page.keyboard.press('Control+S')
  await expect(page).toHaveTitle('basic - Hypora')
  await editor.click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('第二版')
  await page.keyboard.press('Control+S')
  await expect(page).toHaveTitle('basic - Hypora')
  await editor.click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('未保存修改')
  await expect(page).toHaveTitle('basic * - Hypora')

  await page.locator('.tab', { hasText: 'basic' }).click({ button: 'right' })
  await page.locator('.tab-menu').getByRole('menuitem', { name: '历史版本' }).click()
  const dialog = page.getByRole('dialog', { name: '历史版本' })
  await expect(dialog.locator('.version-preview')).toContainText('第一版')

  await page.evaluate(() => {
    window.confirm = () => false
  })
  await dialog.getByRole('button', { name: '恢复' }).click()
  await expect(dialog).toBeVisible()
  await expect(editor).toContainText('未保存修改')

  await page.evaluate(() => {
    window.confirm = () => true
  })
  await dialog.getByRole('button', { name: '恢复' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(editor).toContainText('第一版')
  await expect(editor).not.toContainText('第二版')
  await expect(editor).not.toContainText('未保存修改')
  await app.close()
})

test('新文件首次保存没有历史版本', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  const target = path.join(tmpDir(), 'fresh.md')
  await app.evaluate(({ dialog }, t) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: t })
  }, target)
  await expect(page.getByRole('button', { name: '新建文档' })).toBeVisible()
  await page.keyboard.press('Control+N')
  await expect(page).toHaveTitle('未命名 - Hypora')
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.type('新文件')
  await page.keyboard.press('Control+S')
  await expect(page).toHaveTitle('fresh - Hypora')

  await page.locator('.tab', { hasText: 'fresh' }).click({ button: 'right' })
  await page.locator('.tab-menu').getByRole('menuitem', { name: '历史版本' }).click()
  await expect(page.getByRole('dialog', { name: '历史版本' })).toContainText('暂无历史版本')
  await app.close()
})
