import { promises as fs } from 'node:fs'
import * as path from 'node:path'
import { expect, test } from '@playwright/test'
import { copyFixtureDir, launchApp, launchAppWithUserData, tmpDir } from './helpers'

test('打开文件夹后显示文件树，点击文件打开', async () => {
  const dir = await copyFixtureDir('vault')
  const app = await launchApp()
  const page = await app.firstWindow()
  await app.evaluate(({ dialog }, d) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [d] })
  }, dir)
  await page.keyboard.press('Control+Shift+O')
  await expect(page.getByText('笔记一.md')).toBeVisible()
  await expect(page.getByText('子目录')).toBeVisible()
  await page.getByText('子目录').click()
  await page.getByText('笔记二.md').click()
  await expect(page).toHaveTitle('笔记二 - Hypora')
  await expect(page.locator('.vault-sidebar .vault-file-active')).toHaveText('笔记二.md')
  await app.close()
})

test('文件列表未超出时不显示滚动条，超出时可滚动', async () => {
  const dir = await copyFixtureDir('vault')
  const app = await launchApp()
  const page = await app.firstWindow()
  await app.evaluate(({ dialog }, d) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [d] })
  }, dir)
  await page.keyboard.press('Control+Shift+O')
  const tree = page.locator('.vault-sidebar .vault-tree')
  await expect(tree).toBeVisible()
  await expect
    .poll(() => tree.evaluate((el) => el.scrollHeight <= el.clientHeight))
    .toBe(true)

  for (let index = 0; index < 60; index += 1) {
    await fs.writeFile(path.join(dir, `批量-${index}.md`), `# ${index}\n`, 'utf8')
  }
  await expect
    .poll(() => tree.evaluate((el) => el.scrollHeight > el.clientHeight))
    .toBe(true)
  const scrolled = await tree.evaluate((el) => {
    el.scrollTop = 200
    return el.scrollTop
  })
  expect(scrolled).toBeGreaterThan(0)
  await app.close()
})

test('顶部不显示文章名，可右键标签或文件树打开所在文件夹', async () => {
  const dir = await copyFixtureDir('vault')
  const app = await launchApp()
  const page = await app.firstWindow()
  await app.evaluate(({ dialog, shell }, d) => {
    ;(globalThis as any).__revealed = []
    shell.showItemInFolder = (filePath) => {
      ;(globalThis as any).__revealed.push(filePath)
    }
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [d] })
  }, dir)
  await page.keyboard.press('Control+Shift+O')
  await page.getByText('笔记一.md').click()
  await expect(page).toHaveTitle('笔记一 - Hypora')
  await expect(page.locator('.status-file')).toHaveCount(0)
  await expect(page.locator('.status-bar')).toHaveCount(0)

  await page.locator('.tab', { hasText: '笔记一' }).click({ button: 'right' })
  await page.locator('.tab-menu').getByRole('menuitem', { name: '在文件夹中显示' }).click()
  await expect
    .poll(() => app.evaluate(() => ((globalThis as any).__revealed as string[]).slice()))
    .toEqual([path.join(dir, '笔记一.md')])

  await page.getByText('子目录').click()
  await page.locator('.vault-file', { hasText: '笔记二.md' }).click({ button: 'right' })
  await page.locator('.vault-menu').getByRole('menuitem', { name: '在文件夹中显示' }).click()
  await expect
    .poll(() => app.evaluate(() => ((globalThis as any).__revealed as string[]).slice()))
    .toEqual([path.join(dir, '笔记一.md'), path.join(dir, '子目录', '笔记二.md')])
  await app.close()
})

test('外部新建文件后文件树自动刷新', async () => {
  const dir = await copyFixtureDir('vault')
  const app = await launchApp()
  const page = await app.firstWindow()
  await app.evaluate(({ dialog }, d) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [d] })
  }, dir)
  await page.keyboard.press('Control+Shift+O')
  await expect(page.getByText('笔记一.md')).toBeVisible()
  await fs.writeFile(path.join(dir, '新笔记.md'), '# 新')
  await expect(page.getByText('新笔记.md')).toBeVisible({ timeout: 5000 })
  await app.close()
})

test('文件夹被删除后停止监听且不崩溃', async () => {
  const dir = await copyFixtureDir('vault')
  const app = await launchApp()
  const page = await app.firstWindow()
  await app.evaluate(({ dialog }, d) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [d] })
  }, dir)
  await page.keyboard.press('Control+Shift+O')
  await expect(page.getByText('笔记一.md')).toBeVisible()
  await fs.rm(dir, { recursive: true, force: true })
  await expect(page.getByText('笔记一.md')).toHaveCount(0, { timeout: 5000 })
  await page.keyboard.press('Control+N')
  await expect(page).toHaveTitle('未命名 - Hypora')
  await app.close()
})

test('文件菜单的打开文件夹同样能打开文件夹', async () => {
  const dir = await copyFixtureDir('vault')
  const app = await launchApp()
  const page = await app.firstWindow()
  await app.evaluate(({ dialog }, d) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [d] })
  }, dir)
  const clicked = await app.evaluate(({ Menu }) => {
    const item = Menu.getApplicationMenu()
      ?.items.find((entry) => entry.label === '文件')
      ?.submenu?.items.find((entry) => entry.label === '打开文件夹')
    if (!item) return false
    item.click()
    return true
  })
  expect(clicked).toBe(true)
  await expect(page.getByText('笔记一.md')).toBeVisible()
  await app.close()
})

test('会话恢复与标签切换后，上次打开的文档跟随当前标签', async () => {
  const dir = await copyFixtureDir('vault')
  const userData = tmpDir()
  const first = path.join(dir, '笔记一.md')
  const second = path.join(dir, '子目录', '笔记二.md')
  const app1 = await launchAppWithUserData(userData)
  const page1 = await app1.firstWindow()
  await app1.evaluate(({ dialog }, d) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [d] })
  }, dir)
  await page1.keyboard.press('Control+Shift+O')
  await page1.locator('.vault-file', { hasText: '笔记一.md' }).click()
  await expect(page1).toHaveTitle('笔记一 - Hypora')
  await page1.getByText('子目录').click()
  await page1.locator('.vault-file', { hasText: '笔记二.md' }).click()
  await expect(page1).toHaveTitle('笔记二 - Hypora')
  await page1.locator('.tab', { hasText: '笔记一' }).click()
  await expect(page1).toHaveTitle('笔记一 - Hypora')
  await expect
    .poll(() => page1.evaluate(() => window.hypora.getSettings().then((settings) => settings.session)))
    .toEqual({ files: [first, second], activeFile: first, pinnedFiles: [] })
  await app1.close()

  const app2 = await launchAppWithUserData(userData)
  const page2 = await app2.firstWindow()
  await expect(page2.locator('.tab')).toHaveCount(2)
  await expect(page2).toHaveTitle('笔记一 - Hypora')
  await expect
    .poll(() =>
      page2.evaluate(() => window.hypora.getSettings().then((settings) => settings.lastFileByFolder[settings.lastFolder ?? ''])),
    )
    .toBe(first)
  await page2.locator('.tab', { hasText: '笔记二' }).click()
  await expect(page2).toHaveTitle('笔记二 - Hypora')
  await expect
    .poll(() =>
      page2.evaluate(() => window.hypora.getSettings().then((settings) => settings.lastFileByFolder[settings.lastFolder ?? ''])),
    )
    .toBe(second)
  await page2.locator('.tab', { hasText: '笔记一' }).click()
  await expect(page2).toHaveTitle('笔记一 - Hypora')
  await expect
    .poll(() =>
      page2.evaluate(() => window.hypora.getSettings().then((settings) => settings.lastFileByFolder[settings.lastFolder ?? ''])),
    )
    .toBe(first)
  await app2.close()
})

test('重新打开文件夹时恢复上次打开的文档', async () => {
  const dir = await copyFixtureDir('vault')
  const app = await launchApp()
  const page = await app.firstWindow()
  await app.evaluate(({ dialog }, d) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [d] })
  }, dir)
  await page.keyboard.press('Control+Shift+O')
  await page.getByText('子目录').click()
  await page.getByText('笔记二.md').click()
  await expect(page).toHaveTitle('笔记二 - Hypora')
  await page.reload()
  await expect(page).toHaveTitle('笔记二 - Hypora')
  await app.close()
})

async function openVaultAndPrepareDeepNote(): Promise<string> {
  const dir = await copyFixtureDir('vault')
  await fs.mkdir(path.join(dir, '子目录', '深层'), { recursive: true })
  await fs.writeFile(path.join(dir, '子目录', '深层', '笔记三.md'), '# 笔记三\n', 'utf8')
  return dir
}

async function openVaultFolder(
  app: import('@playwright/test').ElectronApplication,
  page: import('@playwright/test').Page,
  dir: string,
): Promise<void> {
  await app.evaluate(({ dialog }, d) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [d] })
  }, dir)
  await page.keyboard.press('Control+Shift+O')
  await expect(page.locator('.vault-sidebar .vault-file', { hasText: '笔记一.md' })).toBeVisible()
}

test('打开子目录深层文件后，文件树自动展开祖先且切换标签保持正确', async () => {
  const dir = await openVaultAndPrepareDeepNote()
  const app = await launchApp()
  const page = await app.firstWindow()
  await openVaultFolder(app, page, dir)

  const subDir = page.locator('.vault-dir', { hasText: '子目录' })
  const deepDir = page.locator('.vault-dir', { hasText: '深层' })
  await expect(subDir).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByText('笔记三.md')).toHaveCount(0)

  await subDir.click()
  await expect(deepDir).toHaveAttribute('aria-expanded', 'false')
  await deepDir.click()
  await page.locator('.vault-file', { hasText: '笔记三.md' }).click()
  await expect(page).toHaveTitle('笔记三 - Hypora')

  await page.locator('.vault-file', { hasText: '笔记一.md' }).click()
  await expect(page).toHaveTitle('笔记一 - Hypora')
  await expect(subDir).toHaveAttribute('aria-expanded', 'true')
  await expect(deepDir).toHaveAttribute('aria-expanded', 'true')
  await expect(page.locator('.vault-file', { hasText: '笔记三.md' })).toBeVisible()

  await page.locator('.tab', { hasText: '笔记三' }).click()
  await expect(page).toHaveTitle('笔记三 - Hypora')
  await expect(page.locator('.vault-file', { hasText: '笔记三.md' })).toBeVisible()
  await app.close()
})

test('手动折叠含当前文件的目录不会被强行展开', async () => {
  const dir = await openVaultAndPrepareDeepNote()
  await fs.mkdir(path.join(dir, '其他'), { recursive: true })
  await fs.writeFile(path.join(dir, '其他', '无关.md'), '# 无关\n', 'utf8')
  const app = await launchApp()
  const page = await app.firstWindow()
  await openVaultFolder(app, page, dir)

  const subDir = page.locator('.vault-dir', { hasText: '子目录' })
  const deepDir = page.locator('.vault-dir', { hasText: '深层' })
  const otherDir = page.locator('.vault-dir', { hasText: '其他' })
  await subDir.click()
  await deepDir.click()
  await page.locator('.vault-file', { hasText: '笔记三.md' }).click()
  await expect(page).toHaveTitle('笔记三 - Hypora')

  await page.locator('.vault-file', { hasText: '笔记一.md' }).click()
  await expect(page).toHaveTitle('笔记一 - Hypora')
  await page.locator('.tab', { hasText: '笔记三' }).click()
  await expect(page).toHaveTitle('笔记三 - Hypora')

  await deepDir.click()
  await expect(deepDir).toHaveAttribute('aria-expanded', 'false')
  await expect(page.locator('.vault-file', { hasText: '笔记三.md' })).toHaveCount(0)
  await page.waitForTimeout(300)
  await expect(deepDir).toHaveAttribute('aria-expanded', 'false')
  await expect(page.locator('.vault-file', { hasText: '笔记三.md' })).toHaveCount(0)

  await otherDir.click()
  await expect(otherDir).toHaveAttribute('aria-expanded', 'true')
  await expect(page.locator('.vault-file', { hasText: '无关.md' })).toBeVisible()

  await page.locator('.tab', { hasText: '笔记一' }).click()
  await expect(page).toHaveTitle('笔记一 - Hypora')
  await page.locator('.tab', { hasText: '笔记三' }).click()
  await expect(page).toHaveTitle('笔记三 - Hypora')
  await expect(deepDir).toHaveAttribute('aria-expanded', 'true')
  await expect(page.locator('.vault-file', { hasText: '笔记三.md' })).toBeVisible()
  await expect(otherDir).toHaveAttribute('aria-expanded', 'true')
  await expect(page.locator('.vault-file', { hasText: '无关.md' })).toBeVisible()
  await app.close()
})

test('展开状态写入设置并在重启后恢复', async () => {
  const dir = await copyFixtureDir('vault')
  const userData = tmpDir()
  const first = await launchAppWithUserData(userData)
  const firstPage = await first.firstWindow()
  await openVaultFolder(first, firstPage, dir)

  const subDir = firstPage.locator('.vault-dir', { hasText: '子目录' })
  await expect(subDir).toHaveAttribute('aria-expanded', 'false')
  await subDir.click()
  await expect(subDir).toHaveAttribute('aria-expanded', 'true')
  await expect
    .poll(() =>
      firstPage.evaluate(async (folder) => {
        const settings = await window.hypora.getSettings()
        return settings.vaultExpandedByFolder[folder] ?? []
      }, dir),
    )
    .toContain('子目录')
  await first.close()

  const second = await launchAppWithUserData(userData)
  const secondPage = await second.firstWindow()
  await expect(secondPage.locator('.vault-sidebar .vault-file', { hasText: '笔记一.md' })).toBeVisible()
  await expect(secondPage.locator('.vault-dir', { hasText: '子目录' })).toHaveAttribute('aria-expanded', 'true')
  await expect(secondPage.locator('.vault-file', { hasText: '笔记二.md' })).toBeVisible()
  await expect
    .poll(() =>
      secondPage.evaluate(async () => {
        const settings = await window.hypora.getSettings()
        return Object.keys(settings.vaultExpandedByFolder)
      }),
    )
    .toEqual([dir])
  await second.close()
})

test('设置写入失败时不阻断展开', async () => {
  const dir = await copyFixtureDir('vault')
  const app = await launchApp()
  const page = await app.firstWindow()
  await openVaultFolder(app, page, dir)

  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('settings:update')
    ipcMain.handle('settings:update', async () => {
      throw new Error('settings write failed')
    })
  })

  const subDir = page.locator('.vault-dir', { hasText: '子目录' })
  await expect(subDir).toHaveAttribute('aria-expanded', 'false')
  await subDir.click()
  await expect(subDir).toHaveAttribute('aria-expanded', 'true')
  await page.waitForTimeout(200)
  await expect(subDir).toHaveAttribute('aria-expanded', 'true')
  await subDir.click()
  await expect(subDir).toHaveAttribute('aria-expanded', 'false')
  await expect(page.locator('.vault-sidebar .vault-file', { hasText: '笔记一.md' })).toBeVisible()
  await app.close()
})

test('以不同大小写路径打开文件时仍自动展开对应目录', async () => {
  const dir = tmpDir()
  await fs.mkdir(path.join(dir, 'SubDir'), { recursive: true })
  await fs.writeFile(path.join(dir, 'SubDir', 'Note.md'), '# Note\n', 'utf8')
  const app = await launchApp()
  const page = await app.firstWindow()
  await app.evaluate(({ dialog }, d) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [d] })
  }, dir)
  await page.keyboard.press('Control+Shift+O')
  const subDir = page.locator('.vault-dir', { hasText: 'SubDir' })
  await expect(subDir).toHaveAttribute('aria-expanded', 'false')

  await app.evaluate(({ dialog }, f) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] })
  }, path.join(dir, 'SUBDIR', 'Note.md'))
  await page.keyboard.press('Control+O')
  await expect(page).toHaveTitle('Note - Hypora')
  await expect(subDir).toHaveAttribute('aria-expanded', 'true')
  await expect(page.locator('.vault-sidebar .vault-file', { hasText: 'Note.md' })).toBeVisible()
  await app.close()
})

test('靠右/靠下的文件树菜单完整留在视口内', async () => {
  const dir = await copyFixtureDir('vault')
  const app = await launchApp()
  const page = await app.firstWindow()
  await app.evaluate(({ dialog, BrowserWindow }, d) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [d] })
    BrowserWindow.getAllWindows()[0].setSize(500, 300)
  }, dir)
  await page.keyboard.press('Control+Shift+O')
  await expect(page.locator('.vault-sidebar .vault-file', { hasText: '笔记一.md' })).toBeVisible()
  await page.waitForTimeout(200)
  const viewport = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }))
  await page.locator('.vault-file').first().evaluate((element) => {
    element.dispatchEvent(
      new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: window.innerWidth - 2,
        clientY: window.innerHeight - 2,
      }),
    )
  })
  const menu = page.locator('.vault-menu')
  await expect(menu).toBeVisible()
  const box = await menu.boundingBox()
  expect(box).not.toBeNull()
  if (box !== null) {
    expect(box.x).toBeGreaterThanOrEqual(7.5)
    expect(box.y).toBeGreaterThanOrEqual(7.5)
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width - 7.5)
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height - 7.5)
  }
  await app.close()
})
