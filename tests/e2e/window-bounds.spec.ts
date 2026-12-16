import { expect, test } from '@playwright/test'
import { launchAppWithUserData, tmpDir } from './helpers'

test('窗口大小与位置保存并在下次启动时恢复', async () => {
  const userData = tmpDir()
  const target = { x: 60, y: 60, width: 800, height: 560 }
  const app1 = await launchAppWithUserData(userData)
  const page1 = await app1.firstWindow()
  await expect(page1.locator('#app')).toBeVisible()
  await app1.evaluate(({ BrowserWindow }, rect) => {
    const win = BrowserWindow.getAllWindows()[0]
    win.unmaximize()
    win.setBounds(rect)
  }, target)
  await page1.waitForTimeout(900)
  const saved = await page1.evaluate(() => window.hypora.getSettings().then((s) => s.windowBounds))
  expect(saved).toMatchObject(target)
  await app1.close()

  const app2 = await launchAppWithUserData(userData)
  const page2 = await app2.firstWindow()
  await expect(page2.locator('#app')).toBeVisible()
  const restored = await app2.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getNormalBounds())
  expect(restored).toMatchObject(target)
  await app2.close()
})
