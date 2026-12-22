import { expect, test } from '@playwright/test'
import { launchApp } from './helpers'

test('首选项面板修改主题、字号与自动保存并即时生效', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await app.evaluate(({ Menu }) =>
    Menu.getApplicationMenu()?.getMenuItemById('preferences')?.click(),
  )
  const dialog = page.getByRole('dialog', { name: '首选项' })
  await expect(dialog).toBeVisible()

  await dialog.getByRole('radio', { name: '深色' }).check()
  await expect
    .poll(() => page.evaluate(() => document.documentElement.dataset.theme))
    .toBe('dark')
  await expect
    .poll(() => page.evaluate(() => window.hypora.getSettings().then((s) => s.theme)))
    .toBe('dark')

  await dialog.getByRole('button', { name: '增大字号' }).click()
  await dialog.getByRole('button', { name: '增大字号' }).click()
  await expect
    .poll(() => page.evaluate(() => window.hypora.getSettings().then((s) => s.fontSize)))
    .toBe(18)

  await dialog.getByRole('checkbox', { name: '自动保存' }).uncheck()
  await expect
    .poll(() => page.evaluate(() => window.hypora.getSettings().then((s) => s.autoSave)))
    .toBe(false)

  await dialog.getByRole('button', { name: '完成' }).click()
  await expect(dialog).toHaveCount(0)
  await app.close()
})

test('Esc 关闭首选项面板', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await app.evaluate(({ Menu }) =>
    Menu.getApplicationMenu()?.getMenuItemById('preferences')?.click(),
  )
  const dialog = page.getByRole('dialog', { name: '首选项' })
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await app.close()
})
