import { promises as fs } from 'node:fs'
import * as path from 'node:path'
import { expect, test } from '@playwright/test'
import type { ElectronApplication, Page } from 'playwright'
import { launchAppWithUserData, tmpDir } from './helpers'

async function createVaultFolder(): Promise<{ folder: string; file: string }> {
  const folder = tmpDir()
  const file = path.join(folder, 'A.md')
  await fs.writeFile(file, '# A\n\n主窗口文档内容\n', 'utf8')
  return { folder, file }
}

async function openFolder(app: ElectronApplication, page: Page, folder: string): Promise<void> {
  await app.evaluate(({ dialog }, dir) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
  }, folder)
  await page.keyboard.press('Control+Shift+O')
}

async function createSecondWindow(
  app: ElectronApplication,
  trigger: () => Promise<unknown>,
): Promise<Page> {
  const [second] = await Promise.all([app.waitForEvent('window'), trigger()])
  await expect(second.locator('#app')).toBeVisible()
  return second
}

async function primaryWindowId(app: ElectronApplication): Promise<number> {
  return app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].id)
}

async function secondaryWindowId(app: ElectronApplication, primaryId: number): Promise<number | null> {
  return app.evaluate(({ BrowserWindow }, id) => {
    return BrowserWindow.getAllWindows().find((candidate) => candidate.id !== id)?.id ?? null
  }, primaryId)
}

async function closeWindowById(app: ElectronApplication, windowId: number): Promise<void> {
  await app.evaluate(({ BrowserWindow }, id) => {
    BrowserWindow.getAllWindows()
      .find((candidate) => candidate.id === id)
      ?.close()
  }, windowId)
}

test('新建窗口显示欢迎页并常驻当前文件夹，主窗口保持原状态', async () => {
  const userData = tmpDir()
  const { folder } = await createVaultFolder()
  const app = await launchAppWithUserData(userData)
  const primary = await app.firstWindow()
  await expect(primary.locator('#app')).toBeVisible()
  const primaryId = await primaryWindowId(app)

  await openFolder(app, primary, folder)
  await expect(primary.locator('.vault-file', { hasText: 'A.md' })).toBeVisible()
  await primary.locator('.vault-file', { hasText: 'A.md' }).click()
  await expect(primary).toHaveTitle('A - Hypora')
  await expect(primary.locator('.tab')).toHaveCount(1)
  expect(await primary.evaluate(() => window.hypora.isPrimaryWindow)).toBe(true)

  // 关闭主窗口侧边栏，验证新窗口仍默认显示文件树。
  await app.evaluate(({ Menu }) => {
    Menu.getApplicationMenu()?.getMenuItemById('toggle-sidebar')?.click()
  })
  await expect(primary.locator('.left-sidebar')).toHaveCount(0)
  await expect
    .poll(() => primary.evaluate(() => window.hypora.getSettings().then((settings) => settings.sidebarVisible)))
    .toBe(false)

  const second = await createSecondWindow(app, () => primary.keyboard.press('Control+Shift+N'))
  await expect.poll(() => app.windows().length).toBe(2)
  expect(await second.evaluate(() => window.hypora.isPrimaryWindow)).toBe(false)

  // 新窗口显示欢迎页，不复制主窗口标签或会话。
  await expect(second).toHaveTitle('Hypora')
  await expect(second.locator('.welcome-page')).toBeVisible()
  await expect(second.locator('.tab')).toHaveCount(0)
  await expect(second.locator('.left-sidebar')).toBeVisible()
  await expect(second.locator('.vault-sidebar')).toBeVisible()
  await expect(second.locator('.vault-sidebar').getByText('A.md')).toBeVisible()

  // 主窗口仍保持自己的标签与隐藏的侧边栏。
  await expect(primary).toHaveTitle('A - Hypora')
  await expect(primary.locator('.tab')).toHaveCount(1)
  await expect(primary.locator('.left-sidebar')).toHaveCount(0)
  await expect
    .poll(() => primary.evaluate(() => window.hypora.getSettings().then((settings) => settings.sidebarVisible)))
    .toBe(false)

  const secondaryId = await secondaryWindowId(app, primaryId)
  expect(secondaryId).not.toBeNull()
  await closeWindowById(app, secondaryId!)
  await expect.poll(() => app.windows().length).toBe(1)
  await expect(primary.locator('#app')).toBeVisible()
  await expect(primary).toHaveTitle('A - Hypora')
  await expect(primary.locator('.tab')).toContainText('A')
  await app.close()
})

test('次级窗口侧边栏显隐独立且不写回全局设置，设置刷新不覆盖本地状态', async () => {
  const userData = tmpDir()
  const { folder, file } = await createVaultFolder()
  const app = await launchAppWithUserData(userData)
  const primary = await app.firstWindow()
  await expect(primary.locator('#app')).toBeVisible()
  const primaryId = await primaryWindowId(app)

  await openFolder(app, primary, folder)
  await expect(primary.locator('.vault-file', { hasText: 'A.md' })).toBeVisible()
  await expect(primary.locator('.left-sidebar')).toBeVisible()

  // 通过应用菜单“新建窗口”创建次级窗口。
  const second = await createSecondWindow(app, () =>
    app.evaluate(({ Menu }) => {
      Menu.getApplicationMenu()?.getMenuItemById('new-window')?.click()
    }),
  )
  await expect.poll(() => app.windows().length).toBe(2)
  await expect(second.locator('.left-sidebar')).toBeVisible()
  await expect(second.locator('.vault-sidebar').getByText('A.md')).toBeVisible()

  // 次级窗口隐藏侧边栏：本地生效，不写回全局 settings.sidebarVisible。
  await second.keyboard.press('Control+Shift+L')
  await expect(second.locator('.left-sidebar')).toHaveCount(0)
  await expect
    .poll(() => second.evaluate(() => window.hypora.getSettings().then((settings) => settings.sidebarVisible)))
    .toBe(true)
  await expect(primary.locator('.left-sidebar')).toBeVisible()

  // 次级窗口打开文件会触发 updateSettings + applySettings，不应把本地隐藏的侧边栏重新显示。
  await app.evaluate(({ dialog }, f) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] })
  }, file)
  await second.keyboard.press('Control+O')
  await expect(second).toHaveTitle('A - Hypora')
  await expect
    .poll(() =>
      second.evaluate(
        (f) => window.hypora.getSettings().then((settings) => settings.recentDocuments.includes(f)),
        file,
      ),
    )
    .toBe(true)
  await expect(second.locator('.left-sidebar')).toHaveCount(0)
  await expect
    .poll(() => second.evaluate(() => window.hypora.getSettings().then((settings) => settings.sidebarVisible)))
    .toBe(true)

  // 次级窗口再次显示侧边栏仍不写回全局。
  await second.keyboard.press('Control+Shift+L')
  await expect(second.locator('.left-sidebar')).toBeVisible()
  await expect(second.locator('.vault-sidebar').getByText('A.md')).toBeVisible()
  await expect
    .poll(() => second.evaluate(() => window.hypora.getSettings().then((settings) => settings.sidebarVisible)))
    .toBe(true)

  // 主窗口仍按现有行为持久化侧边栏显隐，次级窗口本地状态不被覆盖。
  await primary.keyboard.press('Control+Shift+L')
  await expect(primary.locator('.left-sidebar')).toHaveCount(0)
  await expect
    .poll(() => primary.evaluate(() => window.hypora.getSettings().then((settings) => settings.sidebarVisible)))
    .toBe(false)
  await second.waitForTimeout(150)
  await expect(second.locator('.left-sidebar')).toBeVisible()

  const secondaryId = await secondaryWindowId(app, primaryId)
  expect(secondaryId).not.toBeNull()
  await closeWindowById(app, secondaryId!)
  await expect.poll(() => app.windows().length).toBe(1)
  await expect(primary.locator('#app')).toBeVisible()
  await app.close()
})

test('主窗口有会话时新建次级窗口不复制标签也不覆盖 settings.session', async () => {
  const userData = tmpDir()
  const { folder, file } = await createVaultFolder()
  const app = await launchAppWithUserData(userData)
  const primary = await app.firstWindow()
  await expect(primary.locator('#app')).toBeVisible()
  const primaryId = await primaryWindowId(app)

  await openFolder(app, primary, folder)
  await primary.locator('.vault-file', { hasText: 'A.md' }).click()
  await expect(primary).toHaveTitle('A - Hypora')
  await expect
    .poll(() => primary.evaluate(() => window.hypora.getSettings().then((settings) => settings.session)))
    .toEqual({ files: [file], activeFile: file, pinnedFiles: [] })

  // 通过 preload 暴露的 newWindow API 创建次级窗口。
  const second = await createSecondWindow(app, () => primary.evaluate(() => window.hypora.newWindow()))
  await expect.poll(() => app.windows().length).toBe(2)
  await expect(second).toHaveTitle('Hypora')
  await expect(second.locator('.welcome-page')).toBeVisible()
  await expect(second.locator('.tab')).toHaveCount(0)

  // 等待超过会话防抖时间，确认次级窗口没有恢复或改写主窗口会话。
  await second.waitForTimeout(800)
  await expect(second.locator('.tab')).toHaveCount(0)
  await expect(primary).toHaveTitle('A - Hypora')
  await expect(primary.locator('.tab')).toHaveCount(1)
  await expect
    .poll(() => primary.evaluate(() => window.hypora.getSettings().then((settings) => settings.session)))
    .toEqual({ files: [file], activeFile: file, pinnedFiles: [] })

  // 关闭空会话的次级窗口后，主窗口会话保持不变。
  const secondaryId = await secondaryWindowId(app, primaryId)
  expect(secondaryId).not.toBeNull()
  await closeWindowById(app, secondaryId!)
  await expect.poll(() => app.windows().length).toBe(1)
  await expect
    .poll(() => primary.evaluate(() => window.hypora.getSettings().then((settings) => settings.session)))
    .toEqual({ files: [file], activeFile: file, pinnedFiles: [] })
  await expect(primary.locator('.tab')).toHaveCount(1)
  await app.close()
})

test('次级窗口级联打开且移动关闭不覆盖主窗口位置设置', async () => {
  const userData = tmpDir()
  const app = await launchAppWithUserData(userData)
  const primary = await app.firstWindow()
  await expect(primary.locator('#app')).toBeVisible()
  const primaryId = await primaryWindowId(app)
  const target = { x: 60, y: 60, width: 800, height: 560 }
  await app.evaluate(({ BrowserWindow }, rect) => {
    const win = BrowserWindow.getAllWindows()[0]
    win.unmaximize()
    win.setBounds(rect)
  }, target)
  await expect
    .poll(() => primary.evaluate(() => window.hypora.getSettings().then((settings) => settings.windowBounds)))
    .toEqual({ ...target, maximized: false })

  const second = await createSecondWindow(app, () => primary.evaluate(() => window.hypora.newWindow()))
  await expect.poll(() => app.windows().length).toBe(2)
  const placement = await app.evaluate(({ BrowserWindow, screen }, id) => {
    const primaryWin = BrowserWindow.getAllWindows().find((candidate) => candidate.id === id)
    const secondaryWin = BrowserWindow.getAllWindows().find((candidate) => candidate.id !== id)
    if (!primaryWin || !secondaryWin) return null
    const creator = primaryWin.getNormalBounds()
    const workArea = screen.getDisplayMatching(creator).workArea
    const width = Math.min(creator.width, workArea.width)
    const height = Math.min(creator.height, workArea.height)
    const expected = {
      x: Math.min(workArea.x + workArea.width - width, Math.max(workArea.x, creator.x + 24)),
      y: Math.min(workArea.y + workArea.height - height, Math.max(workArea.y, creator.y + 24)),
      width,
      height,
    }
    return { actual: secondaryWin.getBounds(), expected }
  }, primaryId)
  expect(placement).not.toBeNull()
  expect(placement!.actual).toEqual(placement!.expected)

  // 移动次级窗口并等待防抖时间，不应写回 settings.windowBounds。
  await app.evaluate(({ BrowserWindow }, id) => {
    BrowserWindow.getAllWindows()
      .find((candidate) => candidate.id !== id)
      ?.setBounds({ x: 220, y: 160, width: 700, height: 500 })
  }, primaryId)
  await second.waitForTimeout(700)
  await expect
    .poll(() => primary.evaluate(() => window.hypora.getSettings().then((settings) => settings.windowBounds)))
    .toEqual({ ...target, maximized: false })

  const secondaryId = await secondaryWindowId(app, primaryId)
  expect(secondaryId).not.toBeNull()
  await closeWindowById(app, secondaryId!)
  await expect.poll(() => app.windows().length).toBe(1)
  await expect(primary.locator('#app')).toBeVisible()
  await expect
    .poll(() => primary.evaluate(() => window.hypora.getSettings().then((settings) => settings.windowBounds)))
    .toEqual({ ...target, maximized: false })
  await app.close()
})
