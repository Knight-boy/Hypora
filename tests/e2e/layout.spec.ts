import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'
import { copyFixture, launchApp } from './helpers'

async function setRange(page: Page, locator: Locator, value: string): Promise<void> {
  await locator.evaluate((element, next) => {
    const input = element as HTMLInputElement
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    setter?.call(input, next)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }, value)
}

test('宽屏下正文与源码模式内容区随视口变宽并可在首选项自定义', async () => {
  const app = await launchApp(await copyFixture('basic.md'))
  const page = await app.firstWindow()
  const editor = page.locator('#app .ProseMirror')
  await expect(editor).toBeVisible()
  expect((await editor.boundingBox())!.width).toBeLessThanOrEqual(861)
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(0.5)
  })
  await expect.poll(async () => (await editor.boundingBox())?.width ?? 0).toBeGreaterThan(1200)
  expect((await editor.boundingBox())!.width).toBeLessThanOrEqual(1601)

  await app.evaluate(({ Menu }) =>
    Menu.getApplicationMenu()?.getMenuItemById('preferences')?.click(),
  )
  const dialog = page.getByRole('dialog', { name: '首选项' })
  await expect(dialog).toBeVisible()
  await setRange(page, dialog.getByLabel('内容最大宽度'), '1200')
  await expect
    .poll(() => page.evaluate(() => window.hypora.getSettings().then((s) => s.editorContentWidth)))
    .toBe(1200)
  await expect.poll(async () => Math.round((await editor.boundingBox())?.width ?? 0)).toBe(1200)
  await dialog.getByRole('button', { name: '完成' }).click()
  await expect(dialog).toHaveCount(0)

  await editor.click()
  await page.keyboard.press('Control+/')
  const source = page.locator('.hypora-source-editor')
  await expect(source).toBeVisible()
  const sourceWidth = (await source.boundingBox())!.width
  expect(Math.round(sourceWidth)).toBe(1200)
  await app.close()
})
