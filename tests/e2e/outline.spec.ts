import { expect, test } from '@playwright/test'
import { copyFixture, launchApp } from './helpers'

test('大纲列出标题，点击后滚动到对应位置', async () => {
  const app = await launchApp(await copyFixture('outline.md'))
  const page = await app.firstWindow()
  const outline = page.locator('#outline')
  await expect(outline.getByText('第三节', { exact: true })).toBeVisible()
  await expect(outline.getByText('注释')).toHaveCount(0)
  await outline.getByText('第三节', { exact: true }).click()
  const box = await page.locator('#app h3', { hasText: '第三节' }).boundingBox()
  expect(box!.y).toBeGreaterThanOrEqual(0)
  expect(box!.y).toBeLessThan(800)
  await app.close()
})
