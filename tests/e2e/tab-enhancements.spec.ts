import { expect, test } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import { copyFixture, launchApp, launchAppWithUserData, tmpDir } from './helpers'

async function openFile(app: ElectronApplication, page: Page, file: string, title: string): Promise<void> {
  await app.evaluate(({ dialog }, f) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] })
  }, file)
  await page.keyboard.press('Control+O')
  await expect(page.locator('.tab-title', { hasText: title })).toBeVisible()
}

async function openThree(app: ElectronApplication, page: Page): Promise<string[]> {
  const files = [await copyFixture('basic.md'), await copyFixture('table.md'), await copyFixture('details.md')]
  await openFile(app, page, files[1], 'table')
  await openFile(app, page, files[2], 'details')
  return files
}

function tabTitles(page: Page): Promise<string[]> {
  return page.locator('.tab-title').allTextContents()
}

test('拖拽标签排序并在重启后保留', async () => {
  const userData = tmpDir()
  const first = await copyFixture('basic.md')
  const app = await launchAppWithUserData(userData, first)
  const page = await app.firstWindow()
  await expect(page).toHaveTitle('basic - Hypora')
  await openThree(app, page)
  expect(await tabTitles(page)).toEqual(['basic', 'table', 'details'])

  await page
    .locator('.tab', { hasText: 'details' })
    .dragTo(page.locator('.tab', { hasText: 'basic' }), { targetPosition: { x: 5, y: 15 } })
  await expect.poll(() => tabTitles(page)).toEqual(['details', 'basic', 'table'])
  await expect
    .poll(
      () => page.evaluate(() => window.hypora.getSettings().then((s) => s.session?.files.length ?? 0)),
      { timeout: 5000 },
    )
    .toBe(3)
  await app.close()

  const second = await launchAppWithUserData(userData)
  const page2 = await second.firstWindow()
  await expect(page2.locator('.tab')).toHaveCount(3)
  expect(await tabTitles(page2)).toEqual(['details', 'basic', 'table'])
  await second.close()
})

test('中键关闭标签', async () => {
  const app = await launchApp(await copyFixture('basic.md'))
  const page = await app.firstWindow()
  await expect(page).toHaveTitle('basic - Hypora')
  await openFile(app, page, await copyFixture('table.md'), 'table')
  await expect(page.locator('.tab')).toHaveCount(2)
  await page.locator('.tab', { hasText: 'basic' }).click({ button: 'middle' })
  await expect(page.locator('.tab')).toHaveCount(1)
  await expect(page.locator('.tab-title')).toHaveText('table')
  await app.close()
})

test('固定标签排到最前、显示图钉并在重启后保留', async () => {
  const userData = tmpDir()
  const app = await launchAppWithUserData(userData, await copyFixture('basic.md'))
  const page = await app.firstWindow()
  await expect(page).toHaveTitle('basic - Hypora')
  await openFile(app, page, await copyFixture('table.md'), 'table')
  expect(await tabTitles(page)).toEqual(['basic', 'table'])

  await page.locator('.tab', { hasText: 'table' }).click({ button: 'right' })
  await page.locator('.tab-menu').getByRole('menuitem', { name: '固定标签' }).click()
  await expect.poll(() => tabTitles(page)).toEqual(['table', 'basic'])
  await expect(page.locator('.tab', { hasText: 'table' }).locator('.tab-pin')).toBeVisible()
  await expect
    .poll(() => page.evaluate(() => window.hypora.getSettings().then((s) => s.session?.pinnedFiles ?? [])))
    .toHaveLength(1)
  await app.close()

  const second = await launchAppWithUserData(userData)
  const page2 = await second.firstWindow()
  await expect(page2.locator('.tab')).toHaveCount(2)
  expect(await tabTitles(page2)).toEqual(['table', 'basic'])
  await expect(page2.locator('.tab', { hasText: 'table' }).locator('.tab-pin')).toBeVisible()
  await second.close()
})

test('关闭其他标签只留下目标标签', async () => {
  const app = await launchApp(await copyFixture('basic.md'))
  const page = await app.firstWindow()
  await expect(page).toHaveTitle('basic - Hypora')
  await openThree(app, page)
  await expect(page.locator('.tab')).toHaveCount(3)

  await page.locator('.tab', { hasText: 'table' }).click({ button: 'right' })
  await page.locator('.tab-menu').getByRole('menuitem', { name: '关闭其他标签' }).click()
  await expect(page.locator('.tab')).toHaveCount(1)
  await expect(page.locator('.tab-title')).toHaveText('table')
  await app.close()
})

test('关闭右侧标签保留左侧与固定标签', async () => {
  const app = await launchApp(await copyFixture('basic.md'))
  const page = await app.firstWindow()
  await expect(page).toHaveTitle('basic - Hypora')
  await openThree(app, page)

  await page.locator('.tab', { hasText: 'details' }).click({ button: 'right' })
  await page.locator('.tab-menu').getByRole('menuitem', { name: '固定标签' }).click()
  await expect.poll(() => tabTitles(page)).toEqual(['details', 'basic', 'table'])

  await page.locator('.tab', { hasText: 'basic' }).click({ button: 'right' })
  await page.locator('.tab-menu').getByRole('menuitem', { name: '关闭右侧标签' }).click()
  await expect(page.locator('.tab')).toHaveCount(2)
  expect(await tabTitles(page)).toEqual(['details', 'basic'])
  await app.close()
})

test('关闭其他时拒绝确认则保留未保存标签', async () => {
  const app = await launchApp(await copyFixture('basic.md'))
  const page = await app.firstWindow()
  await expect(page).toHaveTitle('basic - Hypora')
  await page.evaluate(() => window.hypora.updateSettings({ autoSave: false }))
  await page.reload()
  await expect(page.locator('#app .ProseMirror')).toBeVisible()
  await openFile(app, page, await copyFixture('table.md'), 'table')

  await page.locator('.tab', { hasText: 'basic' }).click()
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('未保存')
  await expect(page).toHaveTitle('basic * - Hypora')
  await page.evaluate(() => {
    window.confirm = () => false
  })

  await page.locator('.tab', { hasText: 'table' }).click({ button: 'right' })
  await page.locator('.tab-menu').getByRole('menuitem', { name: '关闭其他标签' }).click()
  await expect(page.locator('.tab')).toHaveCount(2)
  await expect(page.locator('.tab-title', { hasText: 'basic' })).toBeVisible()
  await app.close()
})
