import { expect, test } from '@playwright/test'
import { copyFixture, launchApp } from './helpers'

test('菜单切换主题与字号立即生效并保存设置，重载后恢复', async () => {
  const app = await launchApp(await copyFixture('basic.md'))
  const page = await app.firstWindow()
  await expect(page.locator('#app .ProseMirror table')).toBeVisible()

  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('theme-dark')?.click())
  await expect.poll(() => page.evaluate(() => window.hypora.getSettings().then((s) => s.theme))).toBe('dark')
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark')
  const bg = await page.locator('.hypora-editor-scroll').evaluate((el) => getComputedStyle(el).backgroundColor)
  expect(bg).toBe('rgb(30, 31, 34)')
  await expect.poll(() => app.evaluate(({ nativeTheme }) => nativeTheme.themeSource)).toBe('dark')

  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('theme-light')?.click())
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe('light')
  const lightBg = await page.locator('.hypora-editor-scroll').evaluate((el) => getComputedStyle(el).backgroundColor)
  expect(lightBg).toBe('rgb(255, 255, 255)')

  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('theme-system')?.click())
  await expect.poll(() => app.evaluate(({ nativeTheme }) => nativeTheme.themeSource)).toBe('system')
  const expectedSystem = await page.evaluate(() =>
    window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
  )
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe(expectedSystem)

  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('font-increase')?.click())
  await expect.poll(() => page.evaluate(() => window.hypora.getSettings().then((s) => s.fontSize))).toBe(17)
  await expect(page.locator('#app .ProseMirror')).toHaveCSS('font-size', '17px')
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('font-decrease')?.click())
  await expect(page.locator('#app .ProseMirror')).toHaveCSS('font-size', '16px')
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('font-increase')?.click())
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('font-reset')?.click())
  await expect(page.locator('#app .ProseMirror')).toHaveCSS('font-size', '16px')

  await app.evaluate(({ Menu }) => {
    Menu.getApplicationMenu()?.getMenuItemById('theme-dark')?.click()
  })
  await app.evaluate(({ Menu }) => {
    Menu.getApplicationMenu()?.getMenuItemById('font-increase')?.click()
  })
  await app.evaluate(({ Menu }) => {
    Menu.getApplicationMenu()?.getMenuItemById('font-increase')?.click()
  })
  await expect.poll(() => page.evaluate(() => window.hypora.getSettings().then((s) => s.fontSize))).toBe(18)
  await page.reload()
  await expect(page.locator('#app .ProseMirror')).toHaveCSS('font-size', '18px')
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark')
  await app.close()
})
