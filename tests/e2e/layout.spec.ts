import { expect, test } from '@playwright/test'
import { copyFixture, launchApp } from './helpers'

test('宽屏下正文与源码模式内容区随视口变宽', async () => {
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

  await editor.click()
  await page.keyboard.press('Control+/')
  const source = page.locator('.hypora-source-editor')
  await expect(source).toBeVisible()
  const sourceWidth = (await source.boundingBox())!.width
  expect(sourceWidth).toBeGreaterThan(1200)
  expect(sourceWidth).toBeLessThanOrEqual(1601)
  await app.close()
})
