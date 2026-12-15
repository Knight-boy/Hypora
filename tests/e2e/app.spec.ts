import { expect, test } from '@playwright/test'
import { launchApp } from './helpers'

test('应用启动后显示主窗口', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await expect(page).toHaveTitle('Hypora')
  await expect(page.locator('#app')).toBeVisible()
  await app.close()
})
