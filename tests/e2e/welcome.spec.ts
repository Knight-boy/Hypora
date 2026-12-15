import { promises as fs } from 'node:fs'
import * as path from 'node:path'
import { expect, test } from '@playwright/test'
import { copyFixture, launchApp, tmpDir } from './helpers'

test('没有打开文档时显示欢迎页', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await expect(page.locator('#app')).toContainText('新建文档')
  await expect(page.locator('#app')).toContainText('打开文件')
  await page.evaluate(() => window.hypora.updateSettings({ recentDocuments: [] }))
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Hypora' })).toBeVisible()
  await expect(page.getByRole('button', { name: '新建文档' })).toBeVisible()
  await expect(page.getByRole('button', { name: '打开文件' })).toBeVisible()
  await expect(page.locator('#app')).toContainText('最近打开')
  await expect(page.locator('#app')).toContainText('还没有最近打开的文件')
  await app.close()
})

test('保存过的文件出现在最近列表，点击可以打开', async () => {
  const file = await copyFixture('table.md')
  const app = await launchApp()
  const page = await app.firstWindow()
  await page.evaluate((f) => window.hypora.updateSettings({ recentDocuments: [f] }), file)
  await page.reload()
  await page.getByText('table.md').click()
  await expect(page).toHaveTitle('table - Hypora')
  await page.evaluate(() => window.hypora.updateSettings({ recentDocuments: [] }))
  await app.close()
})

test('打开文件后自动记录到最近列表', async () => {
  const file = await copyFixture('table.md')
  const app = await launchApp()
  const page = await app.firstWindow()
  await app.evaluate(
    ({ dialog }, f) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] })
    },
    file,
  )
  await page.getByRole('button', { name: '打开文件' }).click()
  await expect(page).toHaveTitle('table - Hypora')
  await expect
    .poll(() => page.evaluate(() => window.hypora.getSettings().then((settings) => settings.recentDocuments)))
    .toContain(file)
  await page.reload()
  await expect(page.getByTitle(file)).toHaveText('table.md')
  await page.evaluate(() => window.hypora.updateSettings({ recentDocuments: [] }))
  await app.close()
})

test('保存成功后自动记录到最近列表', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  const target = path.join(tmpDir(), 'welcome-saved.md')
  await app.evaluate(
    ({ dialog }, t) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: t })
    },
    target,
  )
  await page.keyboard.press('Control+N')
  await expect(page).toHaveTitle('未命名 - Hypora')
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.type('最近文件')
  await page.keyboard.press('Control+S')
  await expect(page).toHaveTitle('welcome-saved - Hypora')
  await expect
    .poll(() => page.evaluate(() => window.hypora.getSettings().then((settings) => settings.recentDocuments)))
    .toContain(target)
  await page.evaluate(() => window.hypora.updateSettings({ recentDocuments: [] }))
  await app.close()
})

test('欢迎页按钮可以打开文件和新建文档', async () => {
  const file = await copyFixture('basic.md')
  const app = await launchApp()
  const page = await app.firstWindow()
  await app.evaluate(
    ({ dialog }, f) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] })
    },
    file,
  )
  await page.getByRole('button', { name: '打开文件' }).click()
  await expect(page).toHaveTitle('basic - Hypora')
  await page.reload()
  await page.getByRole('button', { name: '新建文档' }).click()
  await expect(page).toHaveTitle('未命名 - Hypora')
  await expect(page.locator('#app .ProseMirror')).toBeVisible()
  await page.evaluate(() => window.hypora.updateSettings({ recentDocuments: [] }))
  await app.close()
})

test('设置文件损坏或不存在时回退到默认设置', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  const userData = await app.evaluate(({ app }) => app.getPath('userData'))
  const settingsFile = path.join(userData, 'settings.json')
  await page.evaluate(() => window.hypora.updateSettings({ recentDocuments: ['D:\\old.md'] }))
  await fs.writeFile(settingsFile, '{not json', 'utf8')
  await page.reload()
  await expect(page.locator('.welcome-recent-item')).toHaveCount(0)
  await expect(page.locator('#app')).toContainText('还没有最近打开的文件')
  await fs.rm(settingsFile, { force: true })
  await page.reload()
  await expect(page.locator('.welcome-recent-item')).toHaveCount(0)
  await expect(page.locator('#app')).toContainText('还没有最近打开的文件')
  await page.evaluate(() => window.hypora.updateSettings({ recentDocuments: [] }))
  await app.close()
})
