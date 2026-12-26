import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import { launchApp } from './helpers'

test('应用启动后显示主窗口', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await expect(page).toHaveTitle('Hypora')
  await expect(page.locator('#app')).toBeVisible()
  await app.close()
})

test('帮助菜单打开关于窗口，显示版本号与软件介绍', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await expect(page.locator('#app')).toBeVisible()
  const packageVersion = (
    JSON.parse(readFileSync(resolve(__dirname, '../../package.json'), 'utf8')) as { version: string }
  ).version
  expect(await page.evaluate(() => window.hypora.getAppVersion())).toBe(packageVersion)

  const menuInfo = await app.evaluate(({ Menu }) => {
    const menu = Menu.getApplicationMenu()
    const help = menu?.items.find((item) => item.label === '帮助')
    const about = menu?.getMenuItemById('about')
    return { help: help?.label ?? null, label: about?.label ?? null }
  })
  expect(menuInfo).toEqual({ help: '帮助', label: '关于 Hypora' })

  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('about')?.click())
  const dialog = page.getByRole('dialog', { name: '关于 Hypora' })
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('.about-version')).toHaveText(packageVersion)
  await expect(dialog).toContainText('轻量的本地 Markdown 桌面编辑器')
  await expect(dialog).toContainText('所见即所得的写作体验')
  await expect(dialog).not.toContainText('Typora')
  await expect(dialog).not.toContainText('GPL-3.0')
  await expect(dialog).not.toContainText('Electron、React')
  await expect(dialog).not.toContainText('THIRD_PARTY_NOTICES.md')

  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)

  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('about')?.click())
  await expect(dialog).toBeVisible()
  await dialog.locator('.about-button').click()
  await expect(dialog).toHaveCount(0)
  await app.close()
})
