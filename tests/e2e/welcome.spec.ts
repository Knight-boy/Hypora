import { promises as fs } from 'node:fs'
import * as path from 'node:path'
import { expect, test } from '@playwright/test'
import { copyFixture, launchApp, launchAppWithUserData, tmpDir } from './helpers'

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
  await expect(page.getByRole('button', { name: '新建文档' })).toBeVisible()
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
  // 设置缓存存在于主进程内：必须用新进程验证“损坏/缺失文件 → 默认设置”，
  // 同一进程重载会先用内存中的设置修复文件。
  const userData = tmpDir()
  const app1 = await launchAppWithUserData(userData)
  const page1 = await app1.firstWindow()
  await page1.evaluate(() => window.hypora.updateSettings({ recentDocuments: ['D:\\old.md'] }))
  await app1.close()

  const settingsFile = path.join(userData, 'settings.json')
  await fs.writeFile(settingsFile, '{not json', 'utf8')
  const app2 = await launchAppWithUserData(userData)
  const page2 = await app2.firstWindow()
  await expect(page2.locator('.welcome-recent-item')).toHaveCount(0)
  await expect(page2.locator('#app')).toContainText('还没有最近打开的文件')
  await app2.close()

  await fs.rm(settingsFile, { force: true })
  const app3 = await launchAppWithUserData(userData)
  const page3 = await app3.firstWindow()
  await expect(page3.locator('.welcome-recent-item')).toHaveCount(0)
  await expect(page3.locator('#app')).toContainText('还没有最近打开的文件')
  await app3.close()
})

test('带文件启动时保留原有的最近文件，并把打开的文件排在最前', async () => {
  const old = 'D:\\old.md'
  const file = await copyFixture('basic.md')
  const app = await launchApp(file)
  const page = await app.firstWindow()
  await expect(page).toHaveTitle('basic - Hypora')
  const userData = await app.evaluate(({ app }) => app.getPath('userData'))
  const settingsFile = path.join(userData, 'settings.json')
  await fs.writeFile(settingsFile, JSON.stringify({ recentDocuments: [old] }), 'utf8')
  // 让 settings:get 比 document:read 更晚返回，稳定复现带文件启动时两个请求的竞争。
  await app.evaluate(
    ({ ipcMain }, oldPath) => {
      ipcMain.removeHandler('settings:get')
      ipcMain.handle(
        'settings:get',
        () =>
          new Promise((resolve) => {
            setTimeout(() => resolve({ recentDocuments: [oldPath] }), 500)
          }),
      )
    },
    old,
  )
  await page.reload()
  await expect(page).toHaveTitle('basic - Hypora')
  const readRecent = async (): Promise<string[]> => {
    try {
      const parsed = JSON.parse(await fs.readFile(settingsFile, 'utf8')) as { recentDocuments?: unknown }
      return Array.isArray(parsed.recentDocuments) ? (parsed.recentDocuments as string[]) : []
    } catch {
      return []
    }
  }
  await expect.poll(readRecent, { timeout: 10_000 }).toEqual([file, old])
  await page.evaluate(() => window.hypora.updateSettings({ recentDocuments: [] }))
  await app.close()
})
