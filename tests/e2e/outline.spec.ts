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

test('带行内标记的标题不是同级第一个时仍滚动到它', async () => {
  const app = await launchApp(await copyFixture('outline-inline.md'))
  const page = await app.firstWindow()
  const outline = page.locator('#outline')
  await outline.getByText('使用 `npm run dev`', { exact: true }).click()
  const box = await page.locator('#app h2', { hasText: '使用' }).boundingBox()
  expect(box!.y).toBeGreaterThanOrEqual(0)
  expect(box!.y).toBeLessThan(800)
  await app.close()
})

test('同名标题按同级别出现顺序滚动', async () => {
  const app = await launchApp(await copyFixture('outline-inline.md'))
  const page = await app.firstWindow()
  const outline = page.locator('#outline')
  await outline.getByText('概述', { exact: true }).last().click()
  const headings = page.locator('#app h1')
  await expect(headings).toHaveCount(3)
  const box = await headings.nth(2).boundingBox()
  expect(box!.y).toBeGreaterThanOrEqual(0)
  expect(box!.y).toBeLessThan(800)
  await app.close()
})
