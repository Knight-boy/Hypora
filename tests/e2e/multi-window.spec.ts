import { createHash } from 'node:crypto'
import { existsSync, promises as fs } from 'node:fs'
import * as path from 'node:path'
import { expect, test } from '@playwright/test'
import type { Locator } from '@playwright/test'
import type { ElectronApplication, Page } from 'playwright'
import { launchApp, launchAppWithUserData, tmpDir } from './helpers'

async function setRange(locator: Locator, value: string): Promise<void> {
  await locator.evaluate((element, next) => {
    const input = element as HTMLInputElement
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    setter?.call(input, next)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }, value)
}

async function focusWindow(app: ElectronApplication, windowId: number): Promise<void> {
  await app.evaluate(({ BrowserWindow }, id) => {
    const target = BrowserWindow.getAllWindows().find((candidate) => candidate.id === id)
    target?.show()
    target?.focus()
  }, windowId)
  await expect
    .poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getFocusedWindow()?.id ?? null))
    .toBe(windowId)
}

const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='

async function pasteImage(page: Page): Promise<void> {
  await page.locator('#app .ProseMirror').click()
  await page.evaluate((b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
    const dt = new DataTransfer()
    dt.items.add(new File([bytes], 'shot.png', { type: 'image/png' }))
    const ev = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(ev, 'clipboardData', { value: dt })
    document.querySelector('.ProseMirror')!.dispatchEvent(ev)
  }, PNG_BASE64)
}

async function createVaultFolder(): Promise<{ folder: string; file: string }> {
  const folder = tmpDir()
  const file = path.join(folder, 'A.md')
  await fs.writeFile(file, '# A\n\n主窗口文档内容\n', 'utf8')
  return { folder, file }
}

async function createNoteFolder(
  noteName: string,
  content: string,
): Promise<{ folder: string; file: string }> {
  const folder = tmpDir()
  const file = path.join(folder, noteName)
  await fs.writeFile(file, content, 'utf8')
  return { folder, file }
}

function fileRecoveryPayload(filePath: string, markdown: string) {
  return {
    kind: 'file' as const,
    filePath,
    title: path.basename(filePath),
    markdown,
    encoding: 'utf8' as const,
    lineEnding: 'lf' as const,
  }
}

function untitledRecoveryPayload(untitledId: string, markdown: string) {
  return {
    kind: 'untitled' as const,
    filePath: null,
    untitledId,
    title: '未命名',
    markdown,
    encoding: 'utf8' as const,
    lineEnding: 'lf' as const,
  }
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

type CloseDialogCall = {
  windowId: number | null
  message: string
  detail: string
}

async function installCloseDialogRecorder(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ dialog }) => {
    const g = globalThis as unknown as {
      __closeDialogCalls: Array<{ windowId: number | null; message: string; detail: string }>
      __closeDialogChoice: number
    }
    g.__closeDialogCalls = []
    g.__closeDialogChoice = 0
    dialog.showMessageBoxSync = ((win: unknown, options?: unknown) => {
      const hasWindow = options !== undefined
      const target = hasWindow ? (win as { id?: number } | null) : null
      const opts = (hasWindow ? options : win) as { message?: string; detail?: string }
      g.__closeDialogCalls.push({
        windowId: typeof target?.id === 'number' ? target.id : null,
        message: opts?.message ?? '',
        detail: opts?.detail ?? '',
      })
      return g.__closeDialogChoice
    }) as typeof dialog.showMessageBoxSync
  })
}

async function setCloseDialogChoice(app: ElectronApplication, choice: 0 | 1): Promise<void> {
  await app.evaluate((_electron, value) => {
    ;(globalThis as unknown as { __closeDialogChoice: number }).__closeDialogChoice = value
  }, choice)
}

async function getCloseDialogCalls(app: ElectronApplication): Promise<CloseDialogCall[]> {
  return app.evaluate(() => {
    const g = globalThis as unknown as { __closeDialogCalls?: CloseDialogCall[] }
    return g.__closeDialogCalls ?? []
  })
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

test('多窗口文件夹、文件树、文件操作与搜索相互隔离', async () => {
  const userData = tmpDir()
  const folderA = await createNoteFolder('A.md', '# A\n\n主窗口文档内容\n')
  const folderB = await createNoteFolder('B.md', '# B\n\n次级窗口文档内容\n')
  const app = await launchAppWithUserData(userData)
  const primary = await app.firstWindow()
  await expect(primary.locator('#app')).toBeVisible()
  const primaryId = await primaryWindowId(app)

  await openFolder(app, primary, folderA.folder)
  await expect(primary.locator('.vault-sidebar .vault-file', { hasText: 'A.md' })).toBeVisible()

  const second = await createSecondWindow(app, () => primary.keyboard.press('Control+Shift+N'))
  await expect.poll(() => app.windows().length).toBe(2)
  await expect(second.locator('.left-sidebar')).toBeVisible()
  await expect(second.locator('.vault-sidebar .vault-file', { hasText: 'A.md' })).toBeVisible()

  // 次级窗口打开文件夹 B，只替换自己的文件树，不改变主窗口与 lastFolder。
  await openFolder(app, second, folderB.folder)
  await expect(second.locator('.vault-sidebar .vault-file', { hasText: 'B.md' })).toBeVisible()
  await expect(second.locator('.vault-sidebar .vault-file', { hasText: 'A.md' })).toHaveCount(0)
  await expect(primary.locator('.vault-sidebar .vault-file', { hasText: 'A.md' })).toBeVisible()
  await expect(primary.locator('.vault-sidebar .vault-file', { hasText: 'B.md' })).toHaveCount(0)
  await expect
    .poll(() => primary.evaluate(() => window.hypora.getSettings().then((settings) => settings.lastFolder)))
    .toBe(folderA.folder)

  // 两个窗口可各自打开所属文件夹中的文件。
  await primary.locator('.vault-sidebar .vault-file', { hasText: 'A.md' }).click()
  await expect(primary).toHaveTitle('A - Hypora')
  await second.locator('.vault-sidebar .vault-file', { hasText: 'B.md' }).click()
  await expect(second).toHaveTitle('B - Hypora')
  await expect(primary).toHaveTitle('A - Hypora')

  // 次级窗口新建笔记只写入文件夹 B。
  await second.locator('.vault-tree').click({ button: 'right', position: { x: 40, y: 400 } })
  await second.locator('.vault-menu').getByRole('menuitem', { name: '新建笔记' }).click()
  const createInput = second.locator('.vault-edit-input')
  await createInput.fill('B新笔记')
  await createInput.press('Enter')
  await expect(second).toHaveTitle('B新笔记 - Hypora')
  await expect(second.locator('.vault-sidebar .vault-file', { hasText: 'B新笔记.md' })).toBeVisible()
  expect(existsSync(path.join(folderB.folder, 'B新笔记.md'))).toBe(true)
  expect(existsSync(path.join(folderA.folder, 'B新笔记.md'))).toBe(false)
  await expect(primary.locator('.vault-sidebar .vault-file', { hasText: 'A.md' })).toBeVisible()
  await expect(primary.locator('.vault-sidebar .vault-file', { hasText: 'B新笔记.md' })).toHaveCount(0)

  // 次级窗口重命名只影响文件夹 B。
  await second.locator('.vault-sidebar .vault-file', { hasText: 'B新笔记.md' }).click({ button: 'right' })
  await second.locator('.vault-menu').getByRole('menuitem', { name: '重命名' }).click()
  const renameInput = second.locator('.vault-edit-input')
  await renameInput.fill('B改名')
  await renameInput.press('Enter')
  await expect(second).toHaveTitle('B改名 - Hypora')
  await expect(second.locator('.vault-sidebar .vault-file', { hasText: 'B改名.md' })).toBeVisible()
  await expect(second.locator('.vault-sidebar .vault-file', { hasText: 'B新笔记.md' })).toHaveCount(0)
  expect(existsSync(path.join(folderB.folder, 'B改名.md'))).toBe(true)
  expect(existsSync(path.join(folderB.folder, 'B新笔记.md'))).toBe(false)
  expect(existsSync(path.join(folderA.folder, 'B改名.md'))).toBe(false)
  await expect(primary.locator('.vault-sidebar .vault-file', { hasText: 'A.md' })).toBeVisible()
  await expect(primary.locator('.vault-sidebar .vault-file', { hasText: 'B改名.md' })).toHaveCount(0)

  // 次级窗口删除只影响文件夹 B。
  await second.evaluate(() => {
    window.confirm = () => true
  })
  await second.locator('.vault-sidebar .vault-file', { hasText: 'B改名.md' }).click({ button: 'right' })
  await second.locator('.vault-menu').getByRole('menuitem', { name: '删除' }).click()
  await expect(second.locator('.vault-sidebar .vault-file', { hasText: 'B改名.md' })).toHaveCount(0)
  expect(existsSync(path.join(folderB.folder, 'B改名.md'))).toBe(false)
  await expect(second.locator('.vault-sidebar .vault-file', { hasText: 'B.md' })).toBeVisible()
  await expect(primary.locator('.vault-sidebar .vault-file', { hasText: 'A.md' })).toBeVisible()
  await expect(primary).toHaveTitle('A - Hypora')
  expect(existsSync(folderA.file)).toBe(true)

  // 全库搜索只搜索各自窗口的文件夹。
  await second.keyboard.press('Control+Shift+F')
  const secondSearch = second.getByRole('dialog', { name: '全库搜索' })
  await expect(secondSearch).toBeVisible()
  const secondSearchInput = secondSearch.getByRole('textbox')
  await secondSearchInput.fill('次级窗口')
  await expect(secondSearch.locator('.vault-search-match')).toHaveCount(1)
  await expect(secondSearch.locator('.vault-search-file')).toContainText('B.md')
  await secondSearchInput.fill('主窗口')
  await expect(secondSearch.locator('.vault-search-file')).toHaveCount(0)
  await second.keyboard.press('Escape')
  await expect(secondSearch).toHaveCount(0)

  await primary.keyboard.press('Control+Shift+F')
  const primarySearch = primary.getByRole('dialog', { name: '全库搜索' })
  await expect(primarySearch).toBeVisible()
  const primarySearchInput = primarySearch.getByRole('textbox')
  await primarySearchInput.fill('主窗口')
  await expect(primarySearch.locator('.vault-search-match')).toHaveCount(1)
  await expect(primarySearch.locator('.vault-search-file')).toContainText('A.md')
  await primarySearchInput.fill('次级窗口')
  await expect(primarySearch.locator('.vault-search-file')).toHaveCount(0)
  await primary.keyboard.press('Escape')
  await expect(primarySearch).toHaveCount(0)

  const secondaryId = await secondaryWindowId(app, primaryId)
  expect(secondaryId).not.toBeNull()
  await closeWindowById(app, secondaryId!)
  await expect.poll(() => app.windows().length).toBe(1)
  await expect(primary.locator('.vault-sidebar .vault-file', { hasText: 'A.md' })).toBeVisible()
  await expect(primary).toHaveTitle('A - Hypora')
  await app.close()
})

test('重启后主窗口恢复自己的文件夹，不被次级窗口文件夹覆盖', async () => {
  const userData = tmpDir()
  const folderA = await createNoteFolder('A.md', '# A\n\n主窗口文档内容\n')
  const folderB = await createNoteFolder('B.md', '# B\n\n次级窗口文档内容\n')
  const app = await launchAppWithUserData(userData)
  const primary = await app.firstWindow()
  await expect(primary.locator('#app')).toBeVisible()
  const primaryId = await primaryWindowId(app)

  await openFolder(app, primary, folderA.folder)
  await expect(primary.locator('.vault-sidebar .vault-file', { hasText: 'A.md' })).toBeVisible()
  await expect
    .poll(() => primary.evaluate(() => window.hypora.getSettings().then((settings) => settings.lastFolder)))
    .toBe(folderA.folder)

  const second = await createSecondWindow(app, () => primary.evaluate(() => window.hypora.newWindow()))
  await expect.poll(() => app.windows().length).toBe(2)
  await expect(second.locator('.vault-sidebar .vault-file', { hasText: 'A.md' })).toBeVisible()

  await openFolder(app, second, folderB.folder)
  await expect(second.locator('.vault-sidebar .vault-file', { hasText: 'B.md' })).toBeVisible()
  await expect(primary.locator('.vault-sidebar .vault-file', { hasText: 'A.md' })).toBeVisible()
  await expect(primary.locator('.vault-sidebar .vault-file', { hasText: 'B.md' })).toHaveCount(0)
  await expect
    .poll(() => primary.evaluate(() => window.hypora.getSettings().then((settings) => settings.lastFolder)))
    .toBe(folderA.folder)
  await expect
    .poll(() => second.evaluate(() => window.hypora.getSettings().then((settings) => settings.lastFolder)))
    .toBe(folderA.folder)

  const secondaryId = await secondaryWindowId(app, primaryId)
  expect(secondaryId).not.toBeNull()
  await closeWindowById(app, secondaryId!)
  await expect.poll(() => app.windows().length).toBe(1)
  await app.close()

  const restarted = await launchAppWithUserData(userData)
  const restored = await restarted.firstWindow()
  await expect(restored.locator('#app')).toBeVisible()
  await expect(restored.locator('.vault-sidebar .vault-file', { hasText: 'A.md' })).toBeVisible()
  await expect(restored.locator('.vault-sidebar .vault-file', { hasText: 'B.md' })).toHaveCount(0)
  await expect
    .poll(() => restored.evaluate(() => window.hypora.getSettings().then((settings) => settings.lastFolder)))
    .toBe(folderA.folder)
  await restarted.close()
})

test('两个窗口打开同一文件时外部修改同步且关闭窗口不影响另一方监听', async () => {
  const { file } = await createNoteFolder('shared.md', '# 共享文档\n\n初始内容\n')
  const app = await launchApp(file)
  const primary = await app.firstWindow()
  await expect(primary).toHaveTitle('shared - Hypora')
  const primaryId = await primaryWindowId(app)

  // 关闭自动保存，确保脏文档冲突提示是确定性的；重新载入让渲染进程读取到该设置。
  await primary.evaluate(() => window.hypora.updateSettings({ autoSave: false }))
  await primary.reload()
  await expect(primary).toHaveTitle('shared - Hypora')

  const second = await createSecondWindow(app, () => primary.evaluate(() => window.hypora.newWindow()))
  await expect.poll(() => app.windows().length).toBe(2)
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
  }, file)
  await second.keyboard.press('Control+O')
  await expect(second).toHaveTitle('shared - Hypora')
  await expect(second.locator('#app .ProseMirror')).toContainText('初始内容')

  // A 修改并保存，B（干净）自动重新载入新内容，不显示冲突提示。
  await primary.locator('#app .ProseMirror').click()
  await primary.keyboard.press('Control+End')
  await primary.keyboard.insertText('A保存内容')
  await expect(primary).toHaveTitle('shared * - Hypora')
  await primary.keyboard.press('Control+S')
  await expect(primary).toHaveTitle('shared - Hypora')
  expect(await fs.readFile(file, 'utf8')).toContain('A保存内容')
  await expect(second.locator('#app .ProseMirror')).toContainText('A保存内容')
  await expect(second).toHaveTitle('shared - Hypora')
  await expect(second.getByText('文件已被其他程序修改')).toHaveCount(0)

  // B 修改但不保存，A 再次保存后 B 提示外部修改冲突且本地内容未丢。
  await second.locator('#app .ProseMirror').click()
  await second.keyboard.press('Control+End')
  await second.keyboard.insertText('B未保存内容')
  await expect(second).toHaveTitle('shared * - Hypora')
  await primary.locator('#app .ProseMirror').click()
  await primary.keyboard.press('Control+End')
  await primary.keyboard.insertText('A再次保存')
  await expect(primary).toHaveTitle('shared * - Hypora')
  await primary.keyboard.press('Control+S')
  await expect(primary).toHaveTitle('shared - Hypora')
  expect(await fs.readFile(file, 'utf8')).toContain('A再次保存')

  await expect(second.getByText('文件已被其他程序修改')).toBeVisible()
  await expect(second.locator('#app .ProseMirror')).toContainText('B未保存内容')
  await second.getByRole('button', { name: '保留我的版本' }).click()
  await expect(second.getByText('文件已被其他程序修改')).toHaveCount(0)
  await expect(second.locator('#app .ProseMirror')).toContainText('B未保存内容')

  // 关闭 B 后 A 仍可编辑保存，且 A 的文件监听仍然有效。
  const secondaryId = await secondaryWindowId(app, primaryId)
  expect(secondaryId).not.toBeNull()
  await closeWindowById(app, secondaryId!)
  await expect.poll(() => app.windows().length).toBe(1)
  await expect(primary).toHaveTitle('shared - Hypora')

  await primary.locator('#app .ProseMirror').click()
  await primary.keyboard.press('Control+End')
  await primary.keyboard.insertText('关闭B后保存')
  await expect(primary).toHaveTitle('shared * - Hypora')
  await primary.keyboard.press('Control+S')
  await expect(primary).toHaveTitle('shared - Hypora')
  expect(await fs.readFile(file, 'utf8')).toContain('关闭B后保存')

  await fs.writeFile(file, '# 关闭后外部写入\n', 'utf8')
  await expect(primary.locator('#app h1')).toHaveText('关闭后外部写入')
  await app.close()
})

test('多窗口图片分别写入各自文档 assets，媒体根目录并集随窗口关闭收回', async () => {
  const userData = tmpDir()
  const folderA = await createNoteFolder(
    'A.md',
    '# A\n\n主窗口文档内容\n\n![outside](C:/Windows/win.ini)\n',
  )
  const folderB = await createNoteFolder('B.md', '# B\n\n次级窗口文档内容\n')
  const keepA = path.join(folderA.folder, 'keep.txt')
  const secretB = path.join(folderB.folder, 'secret.txt')
  await fs.writeFile(keepA, 'from-a', 'utf8')
  await fs.writeFile(secretB, 'from-b', 'utf8')
  const outsideDir = tmpDir()
  const outsideFile = path.join(outsideDir, 'outside.txt')
  await fs.writeFile(outsideFile, 'outside', 'utf8')

  const app = await launchAppWithUserData(userData)
  const primary = await app.firstWindow()
  await expect(primary.locator('#app')).toBeVisible()
  const primaryId = await primaryWindowId(app)

  await openFolder(app, primary, folderA.folder)
  await expect(primary.locator('.vault-sidebar .vault-file', { hasText: 'A.md' })).toBeVisible()
  await primary.locator('.vault-sidebar .vault-file', { hasText: 'A.md' }).click()
  await expect(primary).toHaveTitle('A - Hypora')
  // 所有活动根目录之外的绝对路径图片显示占位与路径文本。
  await expect(primary.locator('#app .hypora-image-placeholder')).toHaveText('C:/Windows/win.ini')

  const second = await createSecondWindow(app, () => primary.keyboard.press('Control+Shift+N'))
  await expect.poll(() => app.windows().length).toBe(2)
  await openFolder(app, second, folderB.folder)
  await expect(second.locator('.vault-sidebar .vault-file', { hasText: 'B.md' })).toBeVisible()
  await second.locator('.vault-sidebar .vault-file', { hasText: 'B.md' }).click()
  await expect(second).toHaveTitle('B - Hypora')

  // 两个窗口各自粘贴图片，分别落到自己文档目录的 assets/。
  await pasteImage(primary)
  await pasteImage(second)
  await expect
    .poll(async () => (await fs.readdir(path.join(folderA.folder, 'assets')).catch(() => [])).length)
    .toBe(1)
  await expect
    .poll(async () => (await fs.readdir(path.join(folderB.folder, 'assets')).catch(() => [])).length)
    .toBe(1)
  const assetsA = await fs.readdir(path.join(folderA.folder, 'assets'))
  const assetsB = await fs.readdir(path.join(folderB.folder, 'assets'))
  expect(assetsA[0]).toMatch(/\.png$/)
  expect(assetsB[0]).toMatch(/\.png$/)

  // 各自文档引用本窗口 assets 下的相对路径图片并正常显示。
  for (const [page, asset] of [
    [primary, assetsA[0]],
    [second, assetsB[0]],
  ] as const) {
    await expect
      .poll(() => page.evaluate(() => (window as any).__editor.getMarkdown() as string))
      .toContain(`assets/${asset}`)
    const markdown = await page.evaluate(() => (window as any).__editor.getMarkdown() as string)
    expect(markdown).not.toContain('pending-assets/')
    const img = page.locator('#app .hypora-image-node img')
    await expect(img).toHaveCount(1)
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0)
  }
  await primary.keyboard.press('Control+S')
  await expect(primary).toHaveTitle('A - Hypora')
  await second.keyboard.press('Control+S')
  await expect(second).toHaveTitle('B - Hypora')
  expect(await fs.readFile(folderA.file, 'utf8')).toContain(`assets/${assetsA[0]}`)
  expect(await fs.readFile(folderB.file, 'utf8')).toContain(`assets/${assetsB[0]}`)

  // 媒体协议允许所有活跃窗口根目录的并集：A 可读取 B 文件夹根目录内的文件，但拒绝所有根目录之外的路径。
  const protocolUrls = {
    keepA: 'hypora-file://local/' + encodeURIComponent(keepA),
    secretB: 'hypora-file://local/' + encodeURIComponent(secretB),
    outside: 'hypora-file://local/' + encodeURIComponent(outsideFile),
    traversal: 'hypora-file://local-root/' + encodeURIComponent('../../Windows/win.png'),
  }
  const fetchStatuses = (page: Page) =>
    page.evaluate(async (urls) => {
      const status = async (url: string) => (await fetch(url)).status
      return {
        keepA: await status(urls.keepA),
        secretB: await status(urls.secretB),
        outside: await status(urls.outside),
        traversal: await status(urls.traversal),
      }
    }, protocolUrls)
  expect(await fetchStatuses(primary)).toEqual({
    keepA: 200,
    secretB: 200,
    outside: 403,
    traversal: 403,
  })

  // 关闭次级窗口后，它的根目录立即从协议允许集合中收回，主窗口根目录仍可用。
  const secondaryId = await secondaryWindowId(app, primaryId)
  expect(secondaryId).not.toBeNull()
  await closeWindowById(app, secondaryId!)
  await expect.poll(() => app.windows().length).toBe(1)
  expect(await fetchStatuses(primary)).toEqual({
    keepA: 200,
    secretB: 403,
    outside: 403,
    traversal: 403,
  })
  const remainingImg = primary.locator('#app .hypora-image-node img')
  await expect(remainingImg).toHaveCount(1)
  await expect.poll(() => remainingImg.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0)
  await app.close()
})

test('共享设置在一个窗口修改后即时同步到其他窗口', async () => {
  const userData = tmpDir()
  const { folder } = await createVaultFolder()
  const app = await launchAppWithUserData(userData)
  const primary = await app.firstWindow()
  await expect(primary.locator('#app')).toBeVisible()
  const primaryId = await primaryWindowId(app)

  await openFolder(app, primary, folder)
  await expect(primary.locator('.vault-sidebar .vault-file', { hasText: 'A.md' })).toBeVisible()

  const second = await createSecondWindow(app, () => primary.evaluate(() => window.hypora.newWindow()))
  await expect.poll(() => app.windows().length).toBe(2)
  const secondaryId = await secondaryWindowId(app, primaryId)
  expect(secondaryId).not.toBeNull()
  await expect(second.locator('.left-sidebar')).toBeVisible()

  await focusWindow(app, primaryId)
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('preferences')?.click())
  const primaryDialog = primary.getByRole('dialog', { name: '首选项' })
  await expect(primaryDialog).toBeVisible()

  await primaryDialog.getByRole('radio', { name: '深色' }).check()
  await primaryDialog.getByRole('button', { name: '增大字号' }).click()
  await primaryDialog.getByRole('button', { name: '增大字号' }).click()
  await setRange(primaryDialog.getByLabel('内容最大宽度'), '1200')
  await setRange(primaryDialog.getByLabel('行距'), '2')
  const codeFont = primaryDialog.getByLabel('代码字体')
  await codeFont.fill('Cascadia Code')
  await codeFont.blur()
  await setRange(primaryDialog.getByLabel('侧边栏宽度'), '320')
  await primaryDialog.getByRole('checkbox', { name: '自动保存' }).uncheck()

  await expect.poll(() => second.evaluate(() => document.documentElement.dataset.theme)).toBe('dark')
  await expect
    .poll(() =>
      second.evaluate(() => document.documentElement.style.getPropertyValue('--hypora-editor-font-size')),
    )
    .toBe('18px')
  await expect
    .poll(() =>
      second.evaluate(() => document.documentElement.style.getPropertyValue('--hypora-editor-content-width')),
    )
    .toBe('1200px')
  await expect
    .poll(() =>
      second.evaluate(() => document.documentElement.style.getPropertyValue('--hypora-editor-line-height')),
    )
    .toBe('2')
  await expect
    .poll(() => second.evaluate(() => document.documentElement.style.getPropertyValue('--hypora-code-font')))
    .toBe('Cascadia Code')
  await expect
    .poll(() => second.locator('.left-sidebar').boundingBox().then((box) => Math.round(box?.width ?? 0)))
    .toBe(320)
  await expect
    .poll(() => second.evaluate(() => window.hypora.getSettings().then((settings) => settings.autoSave)))
    .toBe(false)

  // 次级窗口打开首选项应看到同步后的值。
  await focusWindow(app, secondaryId!)
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('preferences')?.click())
  const secondaryDialog = second.getByRole('dialog', { name: '首选项' })
  await expect(secondaryDialog).toBeVisible()
  await expect(secondaryDialog.getByRole('radio', { name: '深色' })).toBeChecked()
  await expect(secondaryDialog.locator('.preferences-font-size')).toHaveText('18px')
  await expect(secondaryDialog.getByLabel('内容最大宽度')).toHaveValue('1200')
  await expect(secondaryDialog.getByLabel('行距')).toHaveValue('2')
  await expect(secondaryDialog.getByLabel('代码字体')).toHaveValue('Cascadia Code')
  await expect(secondaryDialog.getByLabel('侧边栏宽度')).toHaveValue('320')
  await expect(secondaryDialog.getByRole('checkbox', { name: '自动保存' })).not.toBeChecked()

  // 次级窗口修改设置同样广播到主窗口，且不影响次级窗口本地侧边栏状态。
  await secondaryDialog.getByRole('radio', { name: '浅色' }).check()
  await secondaryDialog.getByRole('button', { name: '增大字号' }).click()
  await secondaryDialog.getByRole('checkbox', { name: '自动保存' }).check()
  await expect.poll(() => primary.evaluate(() => document.documentElement.dataset.theme)).toBe('light')
  await expect
    .poll(() =>
      primary.evaluate(() => document.documentElement.style.getPropertyValue('--hypora-editor-font-size')),
    )
    .toBe('19px')
  await expect(primaryDialog.getByRole('checkbox', { name: '自动保存' })).toBeChecked()
  await expect
    .poll(() => primary.evaluate(() => window.hypora.getSettings().then((settings) => settings.sidebarVisible)))
    .toBe(true)
  await expect(second.locator('.left-sidebar')).toBeVisible()

  await secondaryDialog.getByRole('button', { name: '完成' }).click()
  await expect(secondaryDialog).toHaveCount(0)
  await primaryDialog.getByRole('button', { name: '完成' }).click()
  await expect(primaryDialog).toHaveCount(0)
  await app.close()
})

test('聚焦窗口的快捷键与菜单只作用于聚焦窗口，次级侧边栏独立且全局仅记录主窗口状态', async () => {
  const userData = tmpDir()
  const { folder } = await createVaultFolder()
  const app = await launchAppWithUserData(userData)
  const primary = await app.firstWindow()
  await expect(primary.locator('#app')).toBeVisible()
  const primaryId = await primaryWindowId(app)

  await openFolder(app, primary, folder)
  await expect(primary.locator('.vault-sidebar .vault-file', { hasText: 'A.md' })).toBeVisible()

  const second = await createSecondWindow(app, () =>
    app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('new-window')?.click()),
  )
  await expect.poll(() => app.windows().length).toBe(2)
  const secondaryId = await secondaryWindowId(app, primaryId)
  expect(secondaryId).not.toBeNull()
  await expect(second.locator('.left-sidebar')).toBeVisible()
  await expect(second.locator('.vault-sidebar .vault-file', { hasText: 'A.md' })).toBeVisible()

  // 聚焦次级窗口按 Ctrl+N 只在次级窗口新建标签。
  await focusWindow(app, secondaryId!)
  await second.keyboard.press('Control+N')
  await expect(second.locator('.tab')).toHaveCount(1)
  await expect(second.locator('#app .ProseMirror')).toBeVisible()
  await expect(primary.locator('.tab')).toHaveCount(0)
  await expect(primary.locator('.welcome-page')).toBeVisible()

  // 聚焦主窗口按 Ctrl+N 只在主窗口新建标签。
  await focusWindow(app, primaryId)
  await primary.keyboard.press('Control+N')
  await expect(primary.locator('.tab')).toHaveCount(1)
  await expect(primary.locator('#app .ProseMirror')).toBeVisible()
  await expect(second.locator('.tab')).toHaveCount(1)

  // 聚焦次级窗口按 Ctrl+, 只在次级窗口打开首选项。
  await focusWindow(app, secondaryId!)
  await second.keyboard.press('Control+,')
  const secondDialog = second.getByRole('dialog', { name: '首选项' })
  await expect(secondDialog).toBeVisible()
  await expect(primary.getByRole('dialog', { name: '首选项' })).toHaveCount(0)
  await second.keyboard.press('Escape')
  await expect(secondDialog).toHaveCount(0)

  // 聚焦主窗口按 Ctrl+, 只在主窗口打开首选项。
  await focusWindow(app, primaryId)
  await primary.keyboard.press('Control+,')
  const primaryDialog = primary.getByRole('dialog', { name: '首选项' })
  await expect(primaryDialog).toBeVisible()
  await expect(second.getByRole('dialog', { name: '首选项' })).toHaveCount(0)
  await primary.keyboard.press('Escape')
  await expect(primaryDialog).toHaveCount(0)

  // 聚焦次级窗口点击菜单“显示侧边栏”只隐藏次级窗口侧边栏，主窗口与全局设置不受影响。
  await focusWindow(app, secondaryId!)
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('toggle-sidebar')?.click())
  await expect(second.locator('.left-sidebar')).toHaveCount(0)
  await expect(primary.locator('.left-sidebar')).toBeVisible()
  await expect
    .poll(() => primary.evaluate(() => window.hypora.getSettings().then((settings) => settings.sidebarVisible)))
    .toBe(true)

  // 次级窗口重新显示侧边栏，随后主窗口隐藏侧边栏：全局更新并广播，但次级窗口本地可见状态不被覆盖。
  await focusWindow(app, secondaryId!)
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('toggle-sidebar')?.click())
  await expect(second.locator('.left-sidebar')).toBeVisible()
  await expect(second.locator('.vault-sidebar .vault-file', { hasText: 'A.md' })).toBeVisible()
  await expect
    .poll(() => second.evaluate(() => window.hypora.getSettings().then((settings) => settings.sidebarVisible)))
    .toBe(true)

  await focusWindow(app, primaryId)
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('toggle-sidebar')?.click())
  await expect(primary.locator('.left-sidebar')).toHaveCount(0)
  await expect
    .poll(() => primary.evaluate(() => window.hypora.getSettings().then((settings) => settings.sidebarVisible)))
    .toBe(false)
  await second.waitForTimeout(150)
  await expect(second.locator('.left-sidebar')).toBeVisible()
  await expect(second.locator('.vault-sidebar .vault-file', { hasText: 'A.md' })).toBeVisible()
  await expect
    .poll(() => second.evaluate(() => window.hypora.getSettings().then((settings) => settings.sidebarVisible)))
    .toBe(false)

  // 次级窗口隐藏侧边栏仍只改本地，不把主窗口已保存的全局状态从 false 改回 true。
  await focusWindow(app, secondaryId!)
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('toggle-sidebar')?.click())
  await expect(second.locator('.left-sidebar')).toHaveCount(0)
  await expect(primary.locator('.left-sidebar')).toHaveCount(0)
  await expect
    .poll(() => primary.evaluate(() => window.hypora.getSettings().then((settings) => settings.sidebarVisible)))
    .toBe(false)

  // 聚焦次级窗口点击菜单“自动保存”切换全局设置并同步到主窗口。
  await focusWindow(app, secondaryId!)
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('toggle-autosave')?.click())
  await expect
    .poll(() => primary.evaluate(() => window.hypora.getSettings().then((settings) => settings.autoSave)))
    .toBe(false)
  await expect
    .poll(() => app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('toggle-autosave')?.checked ?? null))
    .toBe(false)
  // 窗口获得焦点时会按最新全局设置同步菜单勾选状态。
  await app.evaluate(({ Menu }) => {
    const item = Menu.getApplicationMenu()?.getMenuItemById('toggle-autosave')
    if (item) item.checked = true
  })
  await focusWindow(app, primaryId)
  await expect
    .poll(() => app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('toggle-autosave')?.checked ?? null))
    .toBe(false)
  await primary.keyboard.press('Control+,')
  await expect(primaryDialog).toBeVisible()
  await expect(primaryDialog.getByRole('checkbox', { name: '自动保存' })).not.toBeChecked()
  await primary.keyboard.press('Escape')
  await expect(primaryDialog).toHaveCount(0)

  // 聚焦主窗口点击菜单“自动保存”再切回开启。
  await focusWindow(app, primaryId)
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('toggle-autosave')?.click())
  await expect
    .poll(() => primary.evaluate(() => window.hypora.getSettings().then((settings) => settings.autoSave)))
    .toBe(true)
  await expect
    .poll(() => app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('toggle-autosave')?.checked ?? null))
    .toBe(true)

  await app.close()
})

test('恢复副本按窗口归属隔离：各自只列出并可清理自己的条目', async () => {
  const userData = tmpDir()
  const folder = tmpDir()
  const fileA = path.join(folder, 'A.md')
  const fileB = path.join(folder, 'B.md')
  await fs.writeFile(fileA, '# A\n', 'utf8')
  await fs.writeFile(fileB, '# B\n', 'utf8')
  const primaryUntitledId = 'untitled-e2e-primary-1'
  const app = await launchAppWithUserData(userData)
  const primary = await app.firstWindow()
  await expect(primary.locator('#app')).toBeVisible()
  const second = await createSecondWindow(app, () => primary.evaluate(() => window.hypora.newWindow()))
  await expect.poll(() => app.windows().length).toBe(2)
  const primaryId = await primaryWindowId(app)
  const secondaryId = await secondaryWindowId(app, primaryId)
  expect(secondaryId).not.toBeNull()

  expect(
    await primary.evaluate((p) => window.hypora.writeRecovery(p), fileRecoveryPayload(fileA, '主窗口恢复内容')),
  ).toBe(true)
  expect(
    await primary.evaluate((p) => window.hypora.writeRecovery(p), untitledRecoveryPayload(primaryUntitledId, '主窗口未命名恢复')),
  ).toBe(true)
  expect(
    await second.evaluate((p) => window.hypora.writeRecovery(p), fileRecoveryPayload(fileB, '次级窗口恢复内容')),
  ).toBe(true)

  const primaryList = await primary.evaluate(() => window.hypora.listRecoveries())
  const secondList = await second.evaluate(() => window.hypora.listRecoveries())
  expect(primaryList).toHaveLength(2)
  expect(secondList).toHaveLength(1)
  const primaryFile = primaryList.find((entry) => entry.kind === 'file')
  const primaryUntitled = primaryList.find((entry) => entry.kind === 'untitled')
  const secondFile = secondList[0]
  expect(primaryFile?.filePath?.toLowerCase()).toBe(fileA.toLowerCase())
  expect(primaryUntitled?.id).toBe(primaryUntitledId)
  expect(secondFile.filePath?.toLowerCase()).toBe(fileB.toLowerCase())
  expect(primaryFile?.owner).toBeTruthy()
  expect(primaryUntitled?.owner).toBe(primaryFile?.owner)
  expect(secondFile.owner).toBeTruthy()
  expect(secondFile.owner).not.toBe(primaryFile?.owner)

  // 次级窗口不能读取或清理主窗口的文件/未命名恢复副本。
  expect(await second.evaluate((id) => window.hypora.readRecovery(id), primaryFile!.id)).toBeNull()
  expect(await second.evaluate((id) => window.hypora.readRecovery(id), primaryUntitledId)).toBeNull()
  await second.evaluate((id) => window.hypora.discardRecovery(id), primaryUntitledId)
  await second.evaluate((p) => window.hypora.deleteRecovery(p), { kind: 'file', filePath: fileA })
  // 主窗口不能读取或清理仍存活的其他窗口恢复副本。
  expect(await primary.evaluate((id) => window.hypora.readRecovery(id), secondFile.id)).toBeNull()
  await primary.evaluate((id) => window.hypora.discardRecovery(id), secondFile.id)
  await primary.evaluate((p) => window.hypora.deleteRecovery(p), { kind: 'file', filePath: fileB })
  expect(await primary.evaluate(() => window.hypora.listRecoveries())).toHaveLength(2)
  expect(await second.evaluate(() => window.hypora.listRecoveries())).toHaveLength(1)

  // 各窗口可清理自己的条目，且清理自己不影响对方。
  await second.evaluate((p) => window.hypora.deleteRecovery(p), { kind: 'file', filePath: fileB })
  await expect
    .poll(() => second.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)))
    .toBe(0)
  const afterSecondaryDelete = await primary.evaluate(() => window.hypora.listRecoveries())
  expect(afterSecondaryDelete).toHaveLength(2)

  await primary.evaluate((p) => window.hypora.deleteRecovery(p), { kind: 'file', filePath: fileA })
  await expect
    .poll(() => primary.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)))
    .toBe(1)
  expect((await primary.evaluate(() => window.hypora.listRecoveries()))[0].id).toBe(primaryUntitledId)
  expect(
    await primary.evaluate((id) => window.hypora.readRecovery(id), primaryUntitledId).then((entry) => entry?.markdown),
  ).toBe('主窗口未命名恢复')
  await primary.evaluate((id) => window.hypora.discardRecovery(id), primaryUntitledId)
  await expect
    .poll(() => primary.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)))
    .toBe(0)
  expect(await second.evaluate(() => window.hypora.listRecoveries())).toEqual([])
  await app.close()
})

test('同一文件在两窗口都有未保存修改时恢复副本独立且清理互不影响', async () => {
  const userData = tmpDir()
  const { file } = await createNoteFolder('shared.md', '# 共享文档\n\n初始内容\n')
  const app = await launchAppWithUserData(userData, file)
  const primary = await app.firstWindow()
  await expect(primary).toHaveTitle('shared - Hypora')
  await primary.evaluate(() => window.hypora.updateSettings({ autoSave: false }))
  await primary.reload()
  await expect(primary).toHaveTitle('shared - Hypora')
  await expect(primary.locator('#app .ProseMirror')).toContainText('初始内容')

  const second = await createSecondWindow(app, () => primary.evaluate(() => window.hypora.newWindow()))
  await expect.poll(() => app.windows().length).toBe(2)
  await app.evaluate(({ dialog }, target) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [target] })
  }, file)
  await second.keyboard.press('Control+O')
  await expect(second).toHaveTitle('shared - Hypora')
  await expect(second.locator('#app .ProseMirror')).toContainText('初始内容')

  await primary.locator('#app .ProseMirror').click()
  await primary.keyboard.press('Control+End')
  await primary.keyboard.insertText('主窗口未保存修改')
  await expect(primary).toHaveTitle('shared * - Hypora')
  await second.locator('#app .ProseMirror').click()
  await second.keyboard.press('Control+End')
  await second.keyboard.insertText('次级窗口未保存修改')
  await expect(second).toHaveTitle('shared * - Hypora')

  await expect
    .poll(() => primary.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)), { timeout: 15000 })
    .toBe(1)
  await expect
    .poll(() => second.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)), { timeout: 15000 })
    .toBe(1)
  const [primaryEntry] = await primary.evaluate(() => window.hypora.listRecoveries())
  const [secondEntry] = await second.evaluate(() => window.hypora.listRecoveries())
  expect(primaryEntry.id).toMatch(/^file-[0-9a-f]{16}$/)
  expect(secondEntry.id).toMatch(/^file-[0-9a-f]{16}$/)
  expect(primaryEntry.id).not.toBe(secondEntry.id)
  expect(primaryEntry.filePath?.toLowerCase()).toBe(file.toLowerCase())
  expect(secondEntry.filePath?.toLowerCase()).toBe(file.toLowerCase())
  expect(primaryEntry.owner).toBeTruthy()
  expect(secondEntry.owner).toBeTruthy()
  expect(primaryEntry.owner).not.toBe(secondEntry.owner)
  const primaryContent = await primary.evaluate((id) => window.hypora.readRecovery(id), primaryEntry.id)
  const secondContent = await second.evaluate((id) => window.hypora.readRecovery(id), secondEntry.id)
  expect(primaryContent?.markdown).toContain('主窗口未保存修改')
  expect(primaryContent?.markdown).not.toContain('次级窗口未保存修改')
  expect(secondContent?.markdown).toContain('次级窗口未保存修改')
  expect(secondContent?.markdown).not.toContain('主窗口未保存修改')

  // 次级窗口清理同一文件的恢复副本只删除自己 owner 的条目，不影响主窗口副本。
  await second.evaluate((p) => window.hypora.deleteRecovery(p), { kind: 'file', filePath: file })
  await expect
    .poll(() => second.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)))
    .toBe(0)
  const remaining = await primary.evaluate(() => window.hypora.listRecoveries())
  expect(remaining).toHaveLength(1)
  expect(remaining[0].id).toBe(primaryEntry.id)
  expect(
    await primary.evaluate((id) => window.hypora.readRecovery(id), primaryEntry.id).then((entry) => entry?.markdown),
  ).toContain('主窗口未保存修改')
  await app.close()
})

test('一个窗口保存同文件后，另一窗口仍保留并可在重启后恢复其恢复副本', async () => {
  const userData = tmpDir()
  const { file } = await createNoteFolder('shared.md', '# 共享文档\n\n初始内容\n')
  const app1 = await launchAppWithUserData(userData, file)
  const primary = await app1.firstWindow()
  await expect(primary).toHaveTitle('shared - Hypora')
  await primary.evaluate(() => window.hypora.updateSettings({ autoSave: false }))
  await primary.reload()
  await expect(primary).toHaveTitle('shared - Hypora')
  await expect(primary.locator('#app .ProseMirror')).toContainText('初始内容')

  const second = await createSecondWindow(app1, () => primary.evaluate(() => window.hypora.newWindow()))
  await expect.poll(() => app1.windows().length).toBe(2)
  await app1.evaluate(({ dialog }, target) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [target] })
  }, file)
  await second.keyboard.press('Control+O')
  await expect(second).toHaveTitle('shared - Hypora')
  await expect(second.locator('#app .ProseMirror')).toContainText('初始内容')

  await primary.locator('#app .ProseMirror').click()
  await primary.keyboard.press('Control+End')
  await primary.keyboard.insertText('主窗口保存内容')
  await expect(primary).toHaveTitle('shared * - Hypora')
  await second.locator('#app .ProseMirror').click()
  await second.keyboard.press('Control+End')
  await second.keyboard.insertText('次级窗口崩溃前未保存内容')
  await expect(second).toHaveTitle('shared * - Hypora')

  await expect
    .poll(() => primary.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)), { timeout: 15000 })
    .toBe(1)
  await expect
    .poll(() => second.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)), { timeout: 15000 })
    .toBe(1)
  const [secondEntry] = await second.evaluate(() => window.hypora.listRecoveries())
  expect(secondEntry.owner).toBeTruthy()

  // 等待一个时钟刻度，确保主窗口保存后的磁盘 mtime 严格晚于次级窗口的恢复快照。
  await second.waitForTimeout(50)
  await primary.keyboard.press('Control+S')
  await expect(primary).toHaveTitle('shared - Hypora')
  const savedContent = await fs.readFile(file, 'utf8')
  expect(savedContent).toContain('主窗口保存内容')
  expect(savedContent).not.toContain('次级窗口崩溃前未保存内容')
  expect((await fs.stat(file)).mtimeMs).toBeGreaterThan(secondEntry.updatedAt)

  // 主窗口清理自己的副本后，不能把磁盘更新误判为次级窗口存活副本过期而删除。
  expect(await primary.evaluate(() => window.hypora.listRecoveries())).toEqual([])
  const liveEntries = await second.evaluate(() => window.hypora.listRecoveries())
  expect(liveEntries).toHaveLength(1)
  expect(liveEntries[0].id).toBe(secondEntry.id)
  const liveContent = await second.evaluate((id) => window.hypora.readRecovery(id), secondEntry.id)
  expect(liveContent?.markdown).toContain('次级窗口崩溃前未保存内容')
  expect(liveContent?.markdown).not.toContain('主窗口保存内容')

  app1.process().kill()
  await app1.close().catch(() => undefined)

  const app2 = await launchAppWithUserData(userData)
  const restarted = await app2.firstWindow()
  await expect(restarted.locator('#app')).toBeVisible()
  await expect
    .poll(() => restarted.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)))
    .toBe(1)
  const orphanEntries = await restarted.evaluate(() => window.hypora.listRecoveries())
  expect(orphanEntries[0].id).toBe(secondEntry.id)
  expect(orphanEntries[0].owner).toBe(secondEntry.owner)
  const orphanContent = await restarted.evaluate((id) => window.hypora.readRecovery(id), secondEntry.id)
  expect(orphanContent?.markdown).toContain('次级窗口崩溃前未保存内容')
  await expect(restarted.locator('.recovery-item')).toHaveCount(1)
  await app2.close()
})

test('重启后主窗口保存同文件不会删除其他遗留恢复副本', async () => {
  const userData = tmpDir()
  const { file } = await createNoteFolder('shared.md', '# 共享文档\n\n初始内容\n')
  const app1 = await launchAppWithUserData(userData, file)
  const primary = await app1.firstWindow()
  await expect(primary).toHaveTitle('shared - Hypora')
  await primary.evaluate(() => window.hypora.updateSettings({ autoSave: false }))
  await primary.reload()
  await expect(primary).toHaveTitle('shared - Hypora')
  await expect(primary.locator('#app .ProseMirror')).toContainText('初始内容')

  const second = await createSecondWindow(app1, () => primary.evaluate(() => window.hypora.newWindow()))
  await expect.poll(() => app1.windows().length).toBe(2)
  await app1.evaluate(({ dialog }, target) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [target] })
  }, file)
  await second.keyboard.press('Control+O')
  await expect(second).toHaveTitle('shared - Hypora')
  await expect(second.locator('#app .ProseMirror')).toContainText('初始内容')

  await primary.locator('#app .ProseMirror').click()
  await primary.keyboard.press('Control+End')
  await primary.keyboard.insertText('旧主窗口未保存内容')
  await expect(primary).toHaveTitle('shared * - Hypora')
  await second.locator('#app .ProseMirror').click()
  await second.keyboard.press('Control+End')
  await second.keyboard.insertText('旧次级窗口未保存内容')
  await expect(second).toHaveTitle('shared * - Hypora')

  await expect
    .poll(() => primary.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)), { timeout: 15000 })
    .toBe(1)
  await expect
    .poll(() => second.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)), { timeout: 15000 })
    .toBe(1)
  const [oldPrimaryEntry] = await primary.evaluate(() => window.hypora.listRecoveries())
  const [oldSecondEntry] = await second.evaluate(() => window.hypora.listRecoveries())
  expect(oldPrimaryEntry.id).not.toBe(oldSecondEntry.id)

  app1.process().kill()
  await app1.close().catch(() => undefined)

  const app2 = await launchAppWithUserData(userData, file)
  const restarted = await app2.firstWindow()
  await expect(restarted).toHaveTitle('shared - Hypora')
  await expect(restarted.locator('#app .ProseMirror')).toContainText('初始内容')
  await expect
    .poll(() => restarted.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)))
    .toBe(2)
  const orphans = await restarted.evaluate(() => window.hypora.listRecoveries())
  expect(orphans.map((entry) => entry.id).sort()).toEqual([oldPrimaryEntry.id, oldSecondEntry.id].sort())
  expect(orphans.every((entry) => entry.owner !== undefined)).toBe(true)

  // 主窗口编辑并保存同文件：只清理自己的恢复副本，两条旧窗口遗留副本都必须保留。
  await restarted.locator('#app .ProseMirror').click()
  await restarted.keyboard.press('Control+End')
  await restarted.keyboard.insertText('新主窗口保存内容')
  await expect(restarted).toHaveTitle('shared * - Hypora')
  await expect
    .poll(() => restarted.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)), { timeout: 15000 })
    .toBe(3)
  await restarted.keyboard.press('Control+S')
  await expect(restarted).toHaveTitle('shared - Hypora')
  await expect
    .poll(() => restarted.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)))
    .toBe(2)
  const remaining = await restarted.evaluate(() => window.hypora.listRecoveries())
  expect(remaining.map((entry) => entry.id).sort()).toEqual([oldPrimaryEntry.id, oldSecondEntry.id].sort())
  expect(
    await restarted
      .evaluate((id) => window.hypora.readRecovery(id), oldPrimaryEntry.id)
      .then((entry) => entry?.markdown),
  ).toContain('旧主窗口未保存内容')
  expect(
    await restarted
      .evaluate((id) => window.hypora.readRecovery(id), oldSecondEntry.id)
      .then((entry) => entry?.markdown),
  ).toContain('旧次级窗口未保存内容')
  await expect(restarted.locator('.recovery-item')).toHaveCount(2)
  await app2.close()
})

test('主窗口恢复遗留副本后保存只清理该条目，其他遗留副本保留', async () => {
  const userData = tmpDir()
  const { file } = await createNoteFolder('shared.md', '# 共享文档\n\n初始内容\n')
  const app1 = await launchAppWithUserData(userData, file)
  const primary = await app1.firstWindow()
  await expect(primary).toHaveTitle('shared - Hypora')
  await primary.evaluate(() => window.hypora.updateSettings({ autoSave: false }))
  await primary.reload()
  await expect(primary).toHaveTitle('shared - Hypora')
  await expect(primary.locator('#app .ProseMirror')).toContainText('初始内容')

  const second = await createSecondWindow(app1, () => primary.evaluate(() => window.hypora.newWindow()))
  await expect.poll(() => app1.windows().length).toBe(2)
  await app1.evaluate(({ dialog }, target) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [target] })
  }, file)
  await second.keyboard.press('Control+O')
  await expect(second).toHaveTitle('shared - Hypora')
  await expect(second.locator('#app .ProseMirror')).toContainText('初始内容')

  await primary.locator('#app .ProseMirror').click()
  await primary.keyboard.press('Control+End')
  await primary.keyboard.insertText('旧主窗口未保存内容')
  await expect(primary).toHaveTitle('shared * - Hypora')
  await second.locator('#app .ProseMirror').click()
  await second.keyboard.press('Control+End')
  await second.keyboard.insertText('旧次级窗口未保存内容')
  await expect(second).toHaveTitle('shared * - Hypora')
  await expect
    .poll(() => primary.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)), { timeout: 15000 })
    .toBe(1)
  await expect
    .poll(() => second.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)), { timeout: 15000 })
    .toBe(1)

  app1.process().kill()
  await app1.close().catch(() => undefined)

  const app2 = await launchAppWithUserData(userData, file)
  const restarted = await app2.firstWindow()
  await expect(restarted).toHaveTitle('shared - Hypora')
  await expect(restarted.locator('#app .ProseMirror')).toContainText('初始内容')
  await expect
    .poll(() => restarted.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)))
    .toBe(2)
  const orphans = await restarted.evaluate(() => window.hypora.listRecoveries())
  const orphanContent = new Map<string, string>()
  for (const entry of orphans) {
    const content = await restarted.evaluate((id) => window.hypora.readRecovery(id), entry.id)
    orphanContent.set(entry.id, content?.markdown ?? '')
  }
  await expect(restarted.locator('.recovery-item')).toHaveCount(2)
  await restarted.locator('.recovery-item button', { hasText: '恢复' }).first().click()
  await expect(restarted.locator('#app .ProseMirror')).toContainText(/旧主窗口未保存内容|旧次级窗口未保存内容/)
  const editorText = await restarted.locator('#app .ProseMirror').innerText()
  const restoredMarker = editorText.includes('旧主窗口未保存内容')
    ? '旧主窗口未保存内容'
    : '旧次级窗口未保存内容'
  const remainingMarker =
    restoredMarker === '旧主窗口未保存内容' ? '旧次级窗口未保存内容' : '旧主窗口未保存内容'
  const restoredEntry = orphans.find((entry) => orphanContent.get(entry.id)?.includes(restoredMarker))
  const remainingEntry = orphans.find((entry) => entry.id !== restoredEntry?.id)
  expect(restoredEntry).toBeDefined()
  expect(remainingEntry).toBeDefined()
  await expect(restarted.locator('#app .status-dirty')).toBeVisible()
  await expect(restarted.locator('.recovery-item')).toHaveCount(1)

  await restarted.keyboard.press('Control+S')
  await expect(restarted).toHaveTitle('shared - Hypora')
  await expect
    .poll(() => restarted.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)))
    .toBe(1)
  const remaining = await restarted.evaluate(() => window.hypora.listRecoveries())
  expect(remaining[0].id).toBe(remainingEntry!.id)
  expect(
    await restarted
      .evaluate((id) => window.hypora.readRecovery(id), remainingEntry!.id)
      .then((content) => content?.markdown),
  ).toContain(remainingMarker)
  expect(await fs.readFile(file, 'utf8')).toContain(restoredMarker)
  await expect(restarted.locator('.recovery-item')).toHaveCount(1)
  await app2.close()

  const app3 = await launchAppWithUserData(userData)
  const page3 = await app3.firstWindow()
  await expect(page3).toHaveTitle('shared - Hypora')
  await expect(page3.locator('.recovery-item')).toHaveCount(1)
  expect(
    await page3.evaluate(() => window.hypora.listRecoveries().then((list) => list.map((entry) => entry.id))),
  ).toEqual([remainingEntry!.id])
  await page3.locator('.recovery-item button', { hasText: '丢弃' }).click()
  await expect
    .poll(() => page3.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)))
    .toBe(0)
  await app3.close()
})

test('主窗口连续恢复同路径多个遗留副本不会互相覆盖，保存只清理当前恢复条目', async () => {
  const userData = tmpDir()
  const { file } = await createNoteFolder('shared.md', '# 共享文档\n\n初始内容\n')
  const app1 = await launchAppWithUserData(userData, file)
  const primary = await app1.firstWindow()
  await expect(primary).toHaveTitle('shared - Hypora')
  await primary.evaluate(() => window.hypora.updateSettings({ autoSave: false }))
  await primary.reload()
  await expect(primary).toHaveTitle('shared - Hypora')
  await expect(primary.locator('#app .ProseMirror')).toContainText('初始内容')

  const second = await createSecondWindow(app1, () => primary.evaluate(() => window.hypora.newWindow()))
  await expect.poll(() => app1.windows().length).toBe(2)
  await app1.evaluate(({ dialog }, target) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [target] })
  }, file)
  await second.keyboard.press('Control+O')
  await expect(second).toHaveTitle('shared - Hypora')
  await second.locator('#app .ProseMirror').click()
  await second.keyboard.press('Control+End')
  await second.keyboard.insertText('旧次级窗口恢复内容')
  await expect(second).toHaveTitle('shared * - Hypora')

  await primary.locator('#app .ProseMirror').click()
  await primary.keyboard.press('Control+End')
  await primary.keyboard.insertText('旧主窗口恢复内容')
  await expect(primary).toHaveTitle('shared * - Hypora')
  await expect
    .poll(() => primary.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)), { timeout: 15000 })
    .toBe(1)
  await expect
    .poll(() => second.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)), { timeout: 15000 })
    .toBe(1)

  app1.process().kill()
  await app1.close().catch(() => undefined)

  const app2 = await launchAppWithUserData(userData, file)
  const restarted = await app2.firstWindow()
  await expect(restarted).toHaveTitle('shared - Hypora')
  await expect(restarted.locator('#app .ProseMirror')).toContainText('初始内容')
  await expect
    .poll(() => restarted.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)))
    .toBe(2)
  const orphans = await restarted.evaluate(() => window.hypora.listRecoveries())
  expect(orphans).toHaveLength(2)
  expect(orphans.every((entry) => typeof entry.owner === 'string' && entry.owner.length > 0)).toBe(true)
  expect(new Set(orphans.map((entry) => entry.owner)).size).toBe(2)
  const markerOf = async (page: Page, id: string): Promise<string> => {
    const content = await page.evaluate((target) => window.hypora.readRecovery(target), id)
    return content?.markdown ?? ''
  }
  const markers = await Promise.all(orphans.map((entry) => markerOf(restarted, entry.id)))
  const indexOfPrimary = markers.findIndex((markdown) => markdown.includes('旧主窗口恢复内容'))
  const indexOfSecond = markers.findIndex((markdown) => markdown.includes('旧次级窗口恢复内容'))
  expect(indexOfPrimary).toBeGreaterThanOrEqual(0)
  expect(indexOfSecond).toBeGreaterThanOrEqual(0)
  expect(indexOfPrimary).not.toBe(indexOfSecond)
  const primaryEntry = orphans[indexOfPrimary]
  const secondEntry = orphans[indexOfSecond]
  const markerFor = (entry: typeof primaryEntry): string =>
    entry.id === primaryEntry.id ? '旧主窗口恢复内容' : '旧次级窗口恢复内容'

  // 恢复第一条后条目仍在磁盘上；再恢复同路径第二条时第一条也不能被覆盖或删除。
  await expect(restarted.locator('.recovery-item')).toHaveCount(2)
  await restarted.locator('.recovery-item button', { hasText: '恢复' }).first().click()
  await expect(restarted.locator('#app .status-dirty')).toBeVisible()
  await expect(restarted.locator('#app .ProseMirror')).toContainText(/旧主窗口恢复内容|旧次级窗口恢复内容/)
  const firstRestored = await restarted.locator('#app .ProseMirror').innerText()
  const firstEntry = firstRestored.includes('旧主窗口恢复内容') ? primaryEntry : secondEntry
  const secondRestoreEntry = firstEntry.id === primaryEntry.id ? secondEntry : primaryEntry
  expect(await markerOf(restarted, primaryEntry.id)).toContain('旧主窗口恢复内容')
  expect(await markerOf(restarted, secondEntry.id)).toContain('旧次级窗口恢复内容')
  await expect(restarted.locator('.recovery-item')).toHaveCount(1)

  await restarted.locator('.recovery-item button', { hasText: '恢复' }).click()
  await expect(restarted.locator('#app .ProseMirror')).toContainText(markerFor(secondRestoreEntry))
  expect(await markerOf(restarted, primaryEntry.id)).toContain('旧主窗口恢复内容')
  expect(await markerOf(restarted, secondEntry.id)).toContain('旧次级窗口恢复内容')
  await expect(restarted.locator('.recovery-item')).toHaveCount(1)

  // 恢复两条后、保存前崩溃：两条遗留副本都必须仍可恢复。
  app2.process().kill()
  await app2.close().catch(() => undefined)
  const app3 = await launchAppWithUserData(userData, file)
  const restarted3 = await app3.firstWindow()
  await expect(restarted3).toHaveTitle('shared - Hypora')
  await expect(restarted3.locator('#app .ProseMirror')).toContainText('初始内容')
  await expect
    .poll(() =>
      restarted3
        .evaluate(() => window.hypora.listRecoveries().then((list) => list.map((entry) => entry.id).sort())),
    )
    .toEqual([primaryEntry.id, secondEntry.id].sort())
  expect(await markerOf(restarted3, primaryEntry.id)).toContain('旧主窗口恢复内容')
  expect(await markerOf(restarted3, secondEntry.id)).toContain('旧次级窗口恢复内容')
  await expect(restarted3.locator('.recovery-item')).toHaveCount(2)

  await restarted3.locator('.recovery-item button', { hasText: '恢复' }).first().click()
  await expect(restarted3.locator('#app .status-dirty')).toBeVisible()
  await expect(restarted3.locator('#app .ProseMirror')).toContainText(/旧主窗口恢复内容|旧次级窗口恢复内容/)
  const restored3Text = await restarted3.locator('#app .ProseMirror').innerText()
  const restored3Entry = restored3Text.includes('旧主窗口恢复内容') ? primaryEntry : secondEntry
  const remaining3Entry = restored3Entry.id === primaryEntry.id ? secondEntry : primaryEntry
  await expect(restarted3.locator('.recovery-item')).toHaveCount(1)

  await restarted3.keyboard.press('Control+S')
  await expect(restarted3).toHaveTitle('shared - Hypora')
  await expect
    .poll(() => restarted3.evaluate(() => window.hypora.listRecoveries().then((list) => list.map((entry) => entry.id))))
    .toEqual([remaining3Entry.id])
  expect(await markerOf(restarted3, remaining3Entry.id)).toContain(markerFor(remaining3Entry))
  expect(await fs.readFile(file, 'utf8')).toContain(markerFor(restored3Entry))
  await expect(restarted3.locator('.recovery-item')).toHaveCount(1)
  await app3.close()

  const app4 = await launchAppWithUserData(userData)
  const page4 = await app4.firstWindow()
  await expect(page4.locator('.recovery-item')).toHaveCount(1)
  expect(
    await page4.evaluate(() => window.hypora.listRecoveries().then((list) => list.map((entry) => entry.id))),
  ).toEqual([remaining3Entry.id])
  await app4.close()
})

test('保存进行中先后恢复两个遗留来源再恢复原来源时不会删除该来源', async () => {
  const userData = tmpDir()
  const { file } = await createNoteFolder('shared.md', '# 共享文档\n\n初始内容\n')
  const app1 = await launchAppWithUserData(userData, file)
  const primary = await app1.firstWindow()
  await expect(primary).toHaveTitle('shared - Hypora')
  await primary.evaluate(() => window.hypora.updateSettings({ autoSave: false }))
  await primary.reload()
  await expect(primary).toHaveTitle('shared - Hypora')
  await expect(primary.locator('#app .ProseMirror')).toContainText('初始内容')
  const second = await createSecondWindow(app1, () => primary.evaluate(() => window.hypora.newWindow()))
  await expect.poll(() => app1.windows().length).toBe(2)
  await app1.evaluate(({ dialog }, target) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [target] })
  }, file)
  await second.keyboard.press('Control+O')
  await expect(second).toHaveTitle('shared - Hypora')
  await expect(second.locator('#app .ProseMirror')).toContainText('初始内容')

  await primary.locator('#app .ProseMirror').click()
  await primary.keyboard.press('Control+End')
  await primary.keyboard.insertText('旧主窗口来源A')
  await expect(primary).toHaveTitle('shared * - Hypora')
  await second.locator('#app .ProseMirror').click()
  await second.keyboard.press('Control+End')
  await second.keyboard.insertText('旧次级窗口来源B')
  await expect(second).toHaveTitle('shared * - Hypora')
  await expect
    .poll(() => primary.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)), { timeout: 15000 })
    .toBe(1)
  await expect
    .poll(() => second.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)), { timeout: 15000 })
    .toBe(1)
  app1.process().kill()
  await app1.close().catch(() => undefined)

  const app2 = await launchAppWithUserData(userData, file)
  const restarted = await app2.firstWindow()
  await expect(restarted).toHaveTitle('shared - Hypora')
  await expect(restarted.locator('#app .ProseMirror')).toContainText('初始内容')
  await expect
    .poll(() => restarted.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)))
    .toBe(2)
  const orphans = await restarted.evaluate(() => window.hypora.listRecoveries())
  const markerOf = async (id: string): Promise<string> => {
    const content = await restarted.evaluate((target) => window.hypora.readRecovery(target), id)
    return content?.markdown ?? ''
  }
  const markers = new Map<string, string>()
  for (const entry of orphans) markers.set(entry.id, await markerOf(entry.id))
  await expect(restarted.locator('.recovery-item')).toHaveCount(2)
  await restarted.locator('.recovery-item button', { hasText: '恢复' }).first().click()
  await expect(restarted.locator('#app .status-dirty')).toBeVisible()
  await expect(restarted.locator('#app .ProseMirror')).toContainText(/旧主窗口来源A|旧次级窗口来源B/)
  const firstText = await restarted.locator('#app .ProseMirror').innerText()
  const markerA = firstText.includes('旧主窗口来源A') ? '旧主窗口来源A' : '旧次级窗口来源B'
  const markerB = markerA === '旧主窗口来源A' ? '旧次级窗口来源B' : '旧主窗口来源A'
  const sourceA = orphans.find((entry) => markers.get(entry.id)?.includes(markerA))
  expect(sourceA).toBeDefined()

  await restarted.locator('#app .ProseMirror').click()
  await restarted.keyboard.press('Control+End')
  await restarted.keyboard.insertText('_已编辑')
  await expect(restarted.locator('#app .ProseMirror')).toContainText(`${markerA}_已编辑`)
  await app2.evaluate(({ ipcMain }) => {
    const g = globalThis as unknown as {
      __writeStarted: boolean
      __releaseWrite: (() => void) | null
    }
    g.__writeStarted = false
    g.__releaseWrite = null
    ipcMain.removeHandler('document:write')
    ipcMain.handle('document:write', async (_event, filePath: string, content: string) => {
      g.__writeStarted = true
      await new Promise<void>((resolve) => {
        g.__releaseWrite = resolve
      })
      const fs = process.getBuiltinModule('node:fs') as typeof import('node:fs')
      fs.writeFileSync(filePath, content, 'utf8')
      return { ok: true, content }
    })
  })
  await restarted.keyboard.press('Control+S')
  await expect
    .poll(() => app2.evaluate(() => (globalThis as unknown as { __writeStarted?: boolean }).__writeStarted === true))
    .toBe(true)

  // 保存写入挂起期间先恢复另一条遗留副本，再恢复回原来源 A。
  await restarted.locator('.recovery-item button', { hasText: '恢复' }).click()
  await expect(restarted.locator('#app .ProseMirror')).toContainText(markerB)
  await expect(restarted.locator('.recovery-item')).toHaveCount(1)
  await restarted.locator('.recovery-item button', { hasText: '恢复' }).click()
  await expect(restarted.locator('#app .ProseMirror')).toContainText(markerA)
  await expect(restarted.locator('#app .ProseMirror')).not.toContainText(markerB)

  await app2.evaluate(() => {
    ;(globalThis as unknown as { __releaseWrite?: (() => void) | null }).__releaseWrite?.()
  })
  await expect.poll(() => fs.readFile(file, 'utf8'), { timeout: 5000 }).toContain(`${markerA}_已编辑`)
  await expect(restarted.locator('#app .status-dirty')).toBeVisible()
  await expect
    .poll(
      () =>
        restarted.evaluate(
          (id) => window.hypora.readRecovery(id).then((content) => content?.markdown ?? ''),
          sourceA!.id,
        ),
    )
    .toContain(markerA)
  expect(await markerOf(sourceA!.id)).not.toContain('_已编辑')

  app2.process().kill()
  await app2.close().catch(() => undefined)
  const app3 = await launchAppWithUserData(userData, file)
  const page3 = await app3.firstWindow()
  await expect(page3).toHaveTitle('shared - Hypora')
  await expect
    .poll(() =>
      page3.evaluate(
        (id) => window.hypora.readRecovery(id).then((content) => content?.markdown ?? ''),
        sourceA!.id,
      ),
    )
    .toContain(markerA)
  await app3.close()
})

test('主窗口存在当前窗口未保存快照时恢复遗留副本，两者都保留直到保存', async () => {
  const userData = tmpDir()
  const { file } = await createNoteFolder('shared.md', '# 共享文档\n\n初始内容\n')
  const app1 = await launchAppWithUserData(userData, file)
  const oldWindow = await app1.firstWindow()
  await expect(oldWindow).toHaveTitle('shared - Hypora')
  await oldWindow.evaluate(() => window.hypora.updateSettings({ autoSave: false }))
  await oldWindow.reload()
  await expect(oldWindow.locator('#app .ProseMirror')).toContainText('初始内容')
  await oldWindow.locator('#app .ProseMirror').click()
  await oldWindow.keyboard.press('Control+End')
  await oldWindow.keyboard.insertText('旧窗口恢复来源内容')
  await expect(oldWindow).toHaveTitle('shared * - Hypora')
  await expect
    .poll(() => oldWindow.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)), { timeout: 15000 })
    .toBe(1)
  const [oldEntry] = await oldWindow.evaluate(() => window.hypora.listRecoveries())
  app1.process().kill()
  await app1.close().catch(() => undefined)

  const app2 = await launchAppWithUserData(userData, file)
  const restarted = await app2.firstWindow()
  await expect(restarted).toHaveTitle('shared - Hypora')
  await expect(restarted.locator('#app .ProseMirror')).toContainText('初始内容')
  await expect(restarted.locator('.recovery-item')).toHaveCount(1)
  await restarted.locator('#app .ProseMirror').click()
  await restarted.keyboard.press('Control+End')
  await restarted.keyboard.insertText('新窗口当前未保存内容')
  await expect(restarted).toHaveTitle('shared * - Hypora')
  await expect
    .poll(() => restarted.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)), { timeout: 15000 })
    .toBe(2)
  const entries = await restarted.evaluate(() => window.hypora.listRecoveries())
  const currentEntry = entries.find((entry) => entry.id !== oldEntry.id)
  expect(currentEntry).toBeDefined()
  const read = async (id: string): Promise<string> => {
    const content = await restarted.evaluate((target) => window.hypora.readRecovery(target), id)
    return content?.markdown ?? ''
  }
  expect(await read(oldEntry.id)).toContain('旧窗口恢复来源内容')
  expect(await read(currentEntry!.id)).toContain('新窗口当前未保存内容')

  await restarted.locator('.recovery-item button', { hasText: '恢复' }).click()
  await expect(restarted.locator('#app .ProseMirror')).toContainText('旧窗口恢复来源内容')
  await expect(restarted.locator('#app .status-dirty')).toBeVisible()
  // 恢复不能覆盖当前窗口的旧快照，也不能删除遗留副本。
  expect(await read(oldEntry.id)).toContain('旧窗口恢复来源内容')
  expect(await read(currentEntry!.id)).toContain('新窗口当前未保存内容')
  expect(await restarted.evaluate(() => window.hypora.listRecoveries().then((list) => list.length))).toBe(2)

  await restarted.keyboard.press('Control+S')
  await expect(restarted).toHaveTitle('shared - Hypora')
  await expect
    .poll(() => restarted.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)))
    .toBe(0)
  expect(await fs.readFile(file, 'utf8')).toContain('旧窗口恢复来源内容')
  await app2.close()
})

test('重启后遗留恢复副本仅主窗口可见，次级窗口不可见也不可清理', async () => {
  const userData = tmpDir()
  const folder = tmpDir()
  const file = path.join(folder, 'orphan.md')
  await fs.writeFile(file, '# 旧内容\n', 'utf8')
  const untitledId = 'untitled-e2e-orphan-1'
  const app1 = await launchAppWithUserData(userData)
  const page1 = await app1.firstWindow()
  await expect(page1.locator('#app')).toBeVisible()
  expect(
    await page1.evaluate((p) => window.hypora.writeRecovery(p), fileRecoveryPayload(file, '崩溃前文件恢复内容')),
  ).toBe(true)
  expect(
    await page1.evaluate((p) => window.hypora.writeRecovery(p), untitledRecoveryPayload(untitledId, '崩溃前未命名恢复内容')),
  ).toBe(true)
  await expect
    .poll(() => page1.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)))
    .toBe(2)
  app1.process().kill()
  await app1.close().catch(() => undefined)

  const app2 = await launchAppWithUserData(userData)
  const primary = await app2.firstWindow()
  await expect(primary.locator('#app')).toBeVisible()
  await expect
    .poll(() => primary.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)))
    .toBe(2)
  const orphanEntries = await primary.evaluate(() => window.hypora.listRecoveries())
  const orphanFile = orphanEntries.find((entry) => entry.kind === 'file')
  const orphanUntitled = orphanEntries.find((entry) => entry.kind === 'untitled')
  expect(orphanFile?.filePath?.toLowerCase()).toBe(file.toLowerCase())
  expect(orphanUntitled?.id).toBe(untitledId)
  expect(orphanFile?.owner).toBeTruthy()
  expect(orphanUntitled?.owner).toBe(orphanFile?.owner)
  await expect(primary.locator('.recovery-item')).toHaveCount(2)

  const second = await createSecondWindow(app2, () => primary.evaluate(() => window.hypora.newWindow()))
  await expect.poll(() => app2.windows().length).toBe(2)
  await expect(second.locator('.recovery-banner')).toHaveCount(0)
  expect(await second.evaluate(() => window.hypora.listRecoveries())).toEqual([])

  // 次级窗口不能读取或清理无人认领的遗留条目。
  expect(await second.evaluate((id) => window.hypora.readRecovery(id), orphanFile!.id)).toBeNull()
  expect(await second.evaluate((id) => window.hypora.readRecovery(id), untitledId)).toBeNull()
  await second.evaluate((id) => window.hypora.discardRecovery(id), untitledId)
  await second.evaluate((p) => window.hypora.deleteRecovery(p), { kind: 'file', filePath: file })
  expect(await primary.evaluate(() => window.hypora.listRecoveries())).toHaveLength(2)

  expect(
    await primary.evaluate((id) => window.hypora.readRecovery(id), orphanFile!.id).then((entry) => entry?.markdown),
  ).toBe('崩溃前文件恢复内容')
  expect(
    await primary.evaluate((id) => window.hypora.readRecovery(id), untitledId).then((entry) => entry?.markdown),
  ).toBe('崩溃前未命名恢复内容')

  // 主窗口按文件路径清理只能删除自己的条目；其他窗口遗留的 owner 条目必须按 id 逐条丢弃。
  await primary.evaluate((p) => window.hypora.deleteRecovery(p), { kind: 'file', filePath: file })
  expect(await primary.evaluate(() => window.hypora.listRecoveries())).toHaveLength(2)
  await primary.evaluate((id) => window.hypora.discardRecovery(id), orphanFile!.id)
  await expect
    .poll(() => primary.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)))
    .toBe(1)
  expect((await primary.evaluate(() => window.hypora.listRecoveries()))[0].id).toBe(untitledId)
  await primary.evaluate((id) => window.hypora.discardRecovery(id), untitledId)
  await expect
    .poll(() => primary.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)))
    .toBe(0)
  expect(await second.evaluate(() => window.hypora.listRecoveries())).toEqual([])
  await app2.close()
})

test('旧版无 owner 恢复副本仅主窗口可见并可按路径清理', async () => {
  const userData = tmpDir()
  const folder = tmpDir()
  const file = path.join(folder, 'legacy.md')
  await fs.writeFile(file, '# 磁盘内容\n', 'utf8')
  const normalized = file.replace(/\\/g, '/').toLowerCase()
  const id = `file-${createHash('sha1').update(normalized).digest('hex').slice(0, 16)}`
  const recoveryDir = path.join(userData, 'recovery')
  await fs.mkdir(recoveryDir, { recursive: true })
  const meta = {
    id,
    kind: 'file' as const,
    filePath: file,
    title: 'legacy.md',
    encoding: 'utf8' as const,
    lineEnding: 'lf' as const,
  }
  const updatedAt = Date.now() + 10000
  await fs.writeFile(path.join(recoveryDir, `${id}.md`), '旧版无窗口归属的恢复内容', 'utf8')
  await fs.writeFile(path.join(recoveryDir, `${id}.json`), JSON.stringify(meta, null, 2), 'utf8')
  await fs.writeFile(
    path.join(recoveryDir, 'index.json'),
    JSON.stringify({ version: 1, entries: [{ ...meta, updatedAt }] }, null, 2),
    'utf8',
  )

  const app = await launchAppWithUserData(userData)
  const primary = await app.firstWindow()
  await expect(primary.locator('#app')).toBeVisible()
  await expect
    .poll(() => primary.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)))
    .toBe(1)
  const [entry] = await primary.evaluate(() => window.hypora.listRecoveries())
  expect(entry.id).toBe(id)
  expect(entry.owner).toBeUndefined()
  expect(
    await primary.evaluate((target) => window.hypora.readRecovery(target), id).then((content) => content?.markdown),
  ).toBe('旧版无窗口归属的恢复内容')

  const second = await createSecondWindow(app, () => primary.evaluate(() => window.hypora.newWindow()))
  await expect.poll(() => app.windows().length).toBe(2)
  expect(await second.evaluate(() => window.hypora.listRecoveries())).toEqual([])
  expect(await second.evaluate((target) => window.hypora.readRecovery(target), id)).toBeNull()
  await second.evaluate((target) => window.hypora.discardRecovery(target), id)
  await second.evaluate((p) => window.hypora.deleteRecovery(p), { kind: 'file', filePath: file })
  expect(await primary.evaluate(() => window.hypora.listRecoveries())).toHaveLength(1)

  // 旧版无 owner 同路径条目只有一个，主窗口按路径清理可迁移删除它。
  await primary.evaluate((p) => window.hypora.deleteRecovery(p), { kind: 'file', filePath: file })
  await expect
    .poll(() => primary.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)))
    .toBe(0)
  await app.close()
})

test('有未保存修改的窗口关闭时逐个确认，取消保留、确认关闭不影响其他窗口', async () => {
  const userData = tmpDir()
  const noteA = await createNoteFolder('A.md', '# A\n\n主窗口文档内容\n')
  const noteB = await createNoteFolder('B.md', '# B\n\n次级窗口文档内容\n')
  const app = await launchAppWithUserData(userData, noteA.file)
  const primary = await app.firstWindow()
  await expect(primary).toHaveTitle('A - Hypora')
  // 关闭自动保存，确保关闭窗口前文档保持未保存状态。
  await primary.evaluate(() => window.hypora.updateSettings({ autoSave: false }))
  await primary.reload()
  await expect(primary).toHaveTitle('A - Hypora')
  await expect(primary.locator('#app .ProseMirror')).toContainText('主窗口文档内容')
  const primaryId = await primaryWindowId(app)

  const second = await createSecondWindow(app, () => primary.evaluate(() => window.hypora.newWindow()))
  await expect.poll(() => app.windows().length).toBe(2)
  const secondaryId = await secondaryWindowId(app, primaryId)
  expect(secondaryId).not.toBeNull()
  await app.evaluate(({ dialog }, target) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [target] })
  }, noteB.file)
  await second.keyboard.press('Control+O')
  await expect(second).toHaveTitle('B - Hypora')
  await expect(second.locator('#app .ProseMirror')).toContainText('次级窗口文档内容')
  await installCloseDialogRecorder(app)

  // 次级窗口有未保存修改：取消关闭后窗口保留，主窗口不受影响。
  await second.locator('#app .ProseMirror').click()
  await second.keyboard.press('Control+End')
  await second.keyboard.insertText('次级窗口未保存修改')
  await expect(second).toHaveTitle('B * - Hypora')
  await setCloseDialogChoice(app, 0)
  await closeWindowById(app, secondaryId!)
  await expect.poll(async () => (await getCloseDialogCalls(app)).length).toBe(1)
  let calls = await getCloseDialogCalls(app)
  expect(calls[0].windowId).toBe(secondaryId)
  expect(calls[0].message).toContain('尚未保存')
  await expect.poll(() => app.windows().length).toBe(2)
  await expect(second.locator('#app .ProseMirror')).toBeVisible()
  await expect(second).toHaveTitle('B * - Hypora')
  await expect(second.locator('#app .ProseMirror')).toContainText('次级窗口未保存修改')
  await expect(primary).toHaveTitle('A - Hypora')
  await expect(primary.locator('#app .ProseMirror')).toContainText('主窗口文档内容')
  expect(await fs.readFile(noteB.file, 'utf8')).not.toContain('次级窗口未保存修改')

  // 确认关闭只关闭次级窗口，主窗口保持原文档与状态。
  await setCloseDialogChoice(app, 1)
  await closeWindowById(app, secondaryId!)
  await expect.poll(() => app.windows().length).toBe(1)
  calls = await getCloseDialogCalls(app)
  expect(calls).toHaveLength(2)
  expect(calls[1].windowId).toBe(secondaryId)
  await expect(primary).toHaveTitle('A - Hypora')
  await expect(primary.locator('.tab')).toHaveCount(1)
  await expect(primary.locator('.tab')).toContainText('A')
  await expect(primary.locator('#app .ProseMirror')).toContainText('主窗口文档内容')
  expect(await fs.readFile(noteA.file, 'utf8')).toContain('主窗口文档内容')

  // 主窗口有未保存修改时关闭仍会提示；取消后保留窗口与修改。
  await primary.locator('#app .ProseMirror').click()
  await primary.keyboard.press('Control+End')
  await primary.keyboard.insertText('主窗口未保存修改')
  await expect(primary).toHaveTitle('A * - Hypora')
  await setCloseDialogChoice(app, 0)
  await closeWindowById(app, primaryId)
  await expect.poll(async () => (await getCloseDialogCalls(app)).length).toBe(3)
  calls = await getCloseDialogCalls(app)
  expect(calls[2].windowId).toBe(primaryId)
  expect(calls[2].message).toContain('尚未保存')
  await expect.poll(() => app.windows().length).toBe(1)
  await expect(primary.locator('#app .ProseMirror')).toBeVisible()
  await expect(primary).toHaveTitle('A * - Hypora')
  await expect(primary.locator('#app .ProseMirror')).toContainText('主窗口未保存修改')

  // 保存主窗口修改后再正常关闭。
  await primary.locator('#app .ProseMirror').click()
  await primary.keyboard.press('Control+S')
  await expect(primary).toHaveTitle('A - Hypora')
  expect(await fs.readFile(noteA.file, 'utf8')).toContain('主窗口未保存修改')
  await setCloseDialogChoice(app, 1)
  await app.close()
})

test('关闭主窗口后次级窗口仍可继续使用与保存，全部窗口关闭应用退出', async () => {
  const userData = tmpDir()
  const noteA = await createNoteFolder('A.md', '# A\n\n主窗口文档内容\n')
  const noteB = await createNoteFolder('B.md', '# B\n\n次级窗口文档内容\n')
  const app = await launchAppWithUserData(userData, noteA.file)
  const primary = await app.firstWindow()
  await expect(primary).toHaveTitle('A - Hypora')
  await primary.evaluate(() => window.hypora.updateSettings({ autoSave: false }))
  await primary.reload()
  await expect(primary).toHaveTitle('A - Hypora')
  const primaryId = await primaryWindowId(app)

  const second = await createSecondWindow(app, () => primary.evaluate(() => window.hypora.newWindow()))
  await expect.poll(() => app.windows().length).toBe(2)
  const secondaryId = await secondaryWindowId(app, primaryId)
  expect(secondaryId).not.toBeNull()
  await app.evaluate(({ dialog }, target) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [target] })
  }, noteB.file)
  await second.keyboard.press('Control+O')
  await expect(second).toHaveTitle('B - Hypora')

  // 关闭主窗口后应用不退出，次级窗口仍可编辑并保存。
  await closeWindowById(app, primaryId)
  await expect.poll(() => app.windows().length).toBe(1)
  await expect(second.locator('#app .ProseMirror')).toBeVisible()
  await expect(second).toHaveTitle('B - Hypora')
  await second.locator('#app .ProseMirror').click()
  await second.keyboard.press('Control+End')
  await second.keyboard.insertText('主窗口关闭后保存')
  await expect(second).toHaveTitle('B * - Hypora')
  await second.keyboard.press('Control+S')
  await expect(second).toHaveTitle('B - Hypora')
  expect(await fs.readFile(noteB.file, 'utf8')).toContain('主窗口关闭后保存')
  await expect
    .poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length))
    .toBe(1)

  // 关闭最后一个窗口后应用进程退出。
  const appClosed = app.waitForEvent('close')
  await closeWindowById(app, secondaryId!)
  await appClosed
  await app.close().catch(() => undefined)
})

test('重启只恢复主窗口标签会话，不恢复次级窗口标签且只有一个窗口', async () => {
  const userData = tmpDir()
  const noteA = await createNoteFolder('A.md', '# A\n\n主窗口文档内容\n')
  const noteB = await createNoteFolder('B.md', '# B\n\n次级窗口文档内容\n')
  const app = await launchAppWithUserData(userData, noteA.file)
  const primary = await app.firstWindow()
  await expect(primary).toHaveTitle('A - Hypora')
  await expect(primary.locator('.tab')).toHaveCount(1)
  await expect
    .poll(() => primary.evaluate(() => window.hypora.getSettings().then((settings) => settings.session)))
    .toEqual({ files: [noteA.file], activeFile: noteA.file, pinnedFiles: [] })
  const primaryId = await primaryWindowId(app)

  const second = await createSecondWindow(app, () => primary.evaluate(() => window.hypora.newWindow()))
  await expect.poll(() => app.windows().length).toBe(2)
  const secondaryId = await secondaryWindowId(app, primaryId)
  expect(secondaryId).not.toBeNull()
  await app.evaluate(({ dialog }, target) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [target] })
  }, noteB.file)
  await second.keyboard.press('Control+O')
  await expect(second).toHaveTitle('B - Hypora')
  await expect(second.locator('.tab')).toHaveCount(1)
  await expect(second.locator('#app .ProseMirror')).toContainText('次级窗口文档内容')

  // 次级窗口打开并激活自己的标签，也不改写主窗口会话。
  await second.waitForTimeout(800)
  await expect
    .poll(() => primary.evaluate(() => window.hypora.getSettings().then((settings) => settings.session)))
    .toEqual({ files: [noteA.file], activeFile: noteA.file, pinnedFiles: [] })
  await expect(primary).toHaveTitle('A - Hypora')
  await expect(primary.locator('.tab')).toHaveCount(1)

  await closeWindowById(app, secondaryId!)
  await expect.poll(() => app.windows().length).toBe(1)
  await app.close()

  const restarted = await launchAppWithUserData(userData)
  const restored = await restarted.firstWindow()
  await expect(restored.locator('#app')).toBeVisible()
  await expect.poll(() => restarted.windows().length).toBe(1)
  await expect(restored).toHaveTitle('A - Hypora')
  await expect(restored.locator('.tab')).toHaveCount(1)
  await expect(restored.locator('.tab')).toContainText('A')
  await expect(restored.locator('#app .ProseMirror')).toContainText('主窗口文档内容')
  await restored.waitForTimeout(800)
  await expect.poll(() => restarted.windows().length).toBe(1)
  await expect(restored.locator('.tab')).toHaveCount(1)
  await expect(restored.locator('.tab')).not.toContainText('B')
  await expect
    .poll(() => restored.evaluate(() => window.hypora.getSettings().then((settings) => settings.session)))
    .toEqual({ files: [noteA.file], activeFile: noteA.file, pinnedFiles: [] })
  await restarted.close()
})

test('主窗口位置与大小跨重启保持，次级窗口移动缩放不覆盖保存值', async () => {
  const userData = tmpDir()
  const target = { x: 60, y: 60, width: 800, height: 560 }
  const secondaryTarget = { x: 220, y: 160, width: 700, height: 500 }
  const app = await launchAppWithUserData(userData)
  const primary = await app.firstWindow()
  await expect(primary.locator('#app')).toBeVisible()
  const primaryId = await primaryWindowId(app)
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
  const secondaryId = await secondaryWindowId(app, primaryId)
  expect(secondaryId).not.toBeNull()

  // 移动并缩放次级窗口，等待超过窗口位置防抖时间后仍不覆盖主窗口保存值。
  await app.evaluate(({ BrowserWindow }, { id, rect }) => {
    BrowserWindow.getAllWindows().find((candidate) => candidate.id !== id)?.setBounds(rect)
  }, { id: primaryId, rect: secondaryTarget })
  await expect
    .poll(() =>
      app.evaluate(({ BrowserWindow }, id) => {
        const secondary = BrowserWindow.getAllWindows().find((candidate) => candidate.id !== id)
        return secondary?.getNormalBounds() ?? null
      }, primaryId),
    )
    .toMatchObject(secondaryTarget)
  await second.waitForTimeout(700)
  await expect
    .poll(() => primary.evaluate(() => window.hypora.getSettings().then((settings) => settings.windowBounds)))
    .toEqual({ ...target, maximized: false })

  await closeWindowById(app, secondaryId!)
  await expect.poll(() => app.windows().length).toBe(1)
  await expect
    .poll(() => primary.evaluate(() => window.hypora.getSettings().then((settings) => settings.windowBounds)))
    .toEqual({ ...target, maximized: false })
  await app.close()

  const restarted = await launchAppWithUserData(userData)
  const restored = await restarted.firstWindow()
  await expect(restored.locator('#app')).toBeVisible()
  const restoredBounds = await restarted.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].getNormalBounds(),
  )
  expect(restoredBounds).toMatchObject(target)
  await expect
    .poll(() => restored.evaluate(() => window.hypora.getSettings().then((settings) => settings.windowBounds)))
    .toEqual({ ...target, maximized: false })
  await restarted.close()
})
