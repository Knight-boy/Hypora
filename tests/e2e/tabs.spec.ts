import { existsSync, promises as fs } from 'node:fs'
import * as path from 'node:path'
import { expect, test } from '@playwright/test'
import { copyFixture, copyFixtureDir, launchApp, launchAppWithUserData, tmpDir } from './helpers'

async function writeSecond(): Promise<string> {
  const second = path.join(tmpDir(), '第二篇.md')
  await fs.writeFile(second, '# 第二篇\n\n正文\n', 'utf8')
  return second
}

async function mockOpenFile(app: Awaited<ReturnType<typeof launchApp>>, filePath: string): Promise<void> {
  await app.evaluate(({ dialog }, f) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] })
  }, filePath)
}

test('打开两个文件出现两个标签并可切换', async () => {
  const first = await copyFixture('basic.md')
  const second = await writeSecond()
  const app = await launchApp(first)
  const page = await app.firstWindow()
  await expect(page.locator('.tab')).toHaveCount(1)
  await expect(page).toHaveTitle('basic - Hypora')
  await mockOpenFile(app, second)
  await page.keyboard.press('Control+O')
  await expect(page.locator('.tab')).toHaveCount(2)
  await expect(page).toHaveTitle('第二篇 - Hypora')
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('第二篇')
  await page.locator('.tab', { hasText: 'basic' }).click()
  await expect(page).toHaveTitle('basic - Hypora')
  await expect(page.locator('#app .ProseMirror')).toContainText('列表项')
  await page.locator('.tab', { hasText: '第二篇' }).click()
  await expect(page).toHaveTitle('第二篇 - Hypora')
  await expect(page.locator('#app h1')).toHaveText('第二篇')
  await app.close()
})

test('标签页过多时用下拉菜单收纳，不出现横向滚动条', async () => {
  const dir = tmpDir()
  const files: string[] = []
  for (let index = 1; index <= 10; index += 1) {
    const name = `article-${String(index).padStart(2, '0')}-long-name`
    const file = path.join(dir, `${name}.md`)
    await fs.writeFile(file, `# ${name}\n`, 'utf8')
    files.push(file)
  }
  const app = await launchApp(files[0])
  const page = await app.firstWindow()
  await expect(page.locator('.tab')).toHaveCount(1)
  for (const file of files.slice(1)) {
    await mockOpenFile(app, file)
    await page.keyboard.press('Control+O')
    await expect(page).toHaveTitle(`${path.basename(file, '.md')} - Hypora`)
  }

  const bar = page.locator('.tab-bar')
  expect(await bar.evaluate((element) => getComputedStyle(element).overflowX)).toBe('hidden')
  const metrics = await bar.evaluate((element) => ({
    scrollWidth: element.scrollWidth,
    clientWidth: element.clientWidth,
  }))
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth)

  const overflowButton = page.locator('.tab-overflow')
  await expect(overflowButton).toBeVisible()
  const overflowCount = Number((await overflowButton.textContent())?.match(/\d+/)?.[0] ?? '0')
  expect(overflowCount).toBeGreaterThan(0)
  const visibleCount = await page.locator('.tab').count()
  expect(visibleCount + overflowCount).toBe(files.length)

  await overflowButton.click()
  const menu = page.locator('.tab-overflow-menu')
  await expect(menu).toBeVisible()
  const items = menu.getByRole('menuitem')
  await expect(items).toHaveCount(overflowCount)
  const targetTitle = (await items.first().locator('.tab-overflow-item-title').textContent())?.trim() ?? ''
  expect(targetTitle.length).toBeGreaterThan(0)
  await items.first().click()
  await expect(menu).toHaveCount(0)
  await expect(page).toHaveTitle(`${targetTitle} - Hypora`)
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText(targetTitle)
  await app.close()
})

test('切标签保留未保存修改和脏标记，切回后内容仍在', async () => {
  const first = await copyFixture('basic.md')
  const second = await writeSecond()
  const app = await launchApp(first)
  const page = await app.firstWindow()
  await page.evaluate(() => window.hypora.updateSettings({ autoSave: false }))
  await page.reload()
  await expect(page.locator('#app .ProseMirror')).toBeVisible()
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('未保存的改动')
  await expect(page).toHaveTitle('basic * - Hypora')
  await mockOpenFile(app, second)
  await page.keyboard.press('Control+O')
  await expect(page).toHaveTitle('第二篇 - Hypora')
  const basicTab = page.locator('.tab', { hasText: 'basic' })
  await expect(basicTab.locator('.tab-dirty')).toBeVisible()
  await basicTab.click()
  await expect(page).toHaveTitle('basic * - Hypora')
  await expect(page.locator('#app .ProseMirror')).toContainText('未保存的改动')
  await expect(page.locator('.tab[aria-selected="true"] .tab-dirty')).toBeVisible()
  expect(await fs.readFile(first, 'utf8')).not.toContain('未保存的改动')
  await app.close()
})

test('切换标签后光标位置保留并可直接继续输入', async () => {
  const first = await copyFixture('basic.md')
  const second = await writeSecond()
  const app = await launchApp(first)
  const page = await app.firstWindow()
  await page.evaluate(() => window.hypora.updateSettings({ autoSave: false }))
  await page.reload()
  await expect(page.locator('#app .ProseMirror')).toBeVisible()
  await mockOpenFile(app, second)
  await page.keyboard.press('Control+O')
  await expect(page).toHaveTitle('第二篇 - Hypora')
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('X')
  await expect(page.locator('#app .ProseMirror')).toContainText('正文X')
  await page.locator('.tab', { hasText: 'basic' }).click()
  await expect(page).toHaveTitle('basic - Hypora')
  await page.locator('.tab', { hasText: '第二篇' }).click()
  await expect(page).toHaveTitle('第二篇 * - Hypora')
  await expect(page.locator('#app .ProseMirror')).toContainText('正文X')
  await expect(page.locator('#app .ProseMirror')).toBeFocused()
  await page.keyboard.type('Y')
  await expect(page.locator('#app .ProseMirror')).toContainText('正文XY')
  await app.close()
})

test('切换标签后恢复滚动位置', async () => {
  const dir = tmpDir()
  const long = path.join(dir, 'long.md')
  const lines: string[] = ['# 长文']
  for (let index = 1; index <= 200; index += 1) lines.push(`第 ${index} 段内容。`)
  await fs.writeFile(long, `${lines.join('\n\n')}\n`, 'utf8')
  const second = await writeSecond()
  const app = await launchApp(long)
  const page = await app.firstWindow()
  await expect(page.locator('#app .ProseMirror')).toBeVisible()
  const scroll = page.locator('.hypora-editor-scroll')
  await scroll.evaluate((element) => {
    element.scrollTop = 900
  })
  const before = await scroll.evaluate((element) => element.scrollTop)
  expect(before).toBeGreaterThan(500)
  await mockOpenFile(app, second)
  await page.keyboard.press('Control+O')
  await expect(page).toHaveTitle('第二篇 - Hypora')
  await page.locator('.tab', { hasText: 'long' }).click()
  await expect(page).toHaveTitle('long - Hypora')
  await expect.poll(() => scroll.evaluate((element) => element.scrollTop)).toBe(before)
  await app.close()
})

test('重复打开同一文件只激活已有标签', async () => {
  const first = await copyFixture('basic.md')
  const app = await launchApp(first)
  const page = await app.firstWindow()
  await expect(page.locator('.tab')).toHaveCount(1)
  await mockOpenFile(app, first)
  await page.keyboard.press('Control+O')
  await page.waitForTimeout(200)
  await expect(page.locator('.tab')).toHaveCount(1)
  await expect(page).toHaveTitle('basic - Hypora')
  await app.close()
})

test('Ctrl+W 关闭当前标签并激活邻居，关最后一个回到欢迎页', async () => {
  const first = await copyFixture('basic.md')
  const second = await writeSecond()
  const app = await launchApp(first)
  const page = await app.firstWindow()
  await expect(page.locator('.tab')).toHaveCount(1)
  await mockOpenFile(app, second)
  await page.keyboard.press('Control+O')
  await expect(page.locator('.tab')).toHaveCount(2)
  await expect(page).toHaveTitle('第二篇 - Hypora')
  await page.keyboard.press('Control+W')
  await expect(page.locator('.tab')).toHaveCount(1)
  await expect(page).toHaveTitle('basic - Hypora')
  await page.keyboard.press('Control+W')
  await expect(page.locator('.tab')).toHaveCount(0)
  await expect(page).toHaveTitle('Hypora')
  await expect(page.getByRole('heading', { name: 'Hypora' })).toBeVisible()
  await app.close()
})

test('Ctrl+Tab 与 Ctrl+Shift+Tab 循环切换标签', async () => {
  const first = await copyFixture('basic.md')
  const second = await writeSecond()
  const app = await launchApp(first)
  const page = await app.firstWindow()
  await expect(page.locator('.tab')).toHaveCount(1)
  await mockOpenFile(app, second)
  await page.keyboard.press('Control+O')
  await expect(page).toHaveTitle('第二篇 - Hypora')
  await page.keyboard.press('Control+Tab')
  await expect(page).toHaveTitle('basic - Hypora')
  await page.keyboard.press('Control+Tab')
  await expect(page).toHaveTitle('第二篇 - Hypora')
  await page.keyboard.press('Control+Shift+Tab')
  await expect(page).toHaveTitle('basic - Hypora')
  await page.keyboard.press('Control+Shift+Tab')
  await expect(page).toHaveTitle('第二篇 - Hypora')
  await app.close()
})

test('文件树单击在新标签打开，右键可在当前标签打开', async () => {
  const dir = await copyFixtureDir('vault')
  const app = await launchApp()
  const page = await app.firstWindow()
  await app.evaluate(({ dialog }, d) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [d] })
  }, dir)
  await page.keyboard.press('Control+Shift+O')
  await expect(page.getByText('笔记一.md')).toBeVisible()
  await page.getByText('笔记一.md').click()
  await expect(page.locator('.tab')).toHaveCount(1)
  await expect(page).toHaveTitle('笔记一 - Hypora')
  await page.getByText('子目录').click()
  await expect(page.getByText('笔记二.md')).toBeVisible()
  await page.getByText('笔记二.md').click({ button: 'right' })
  await expect(page.locator('.vault-menu')).toBeVisible()
  await page.getByRole('menuitem', { name: '在当前标签页打开' }).click()
  await expect(page.locator('.tab')).toHaveCount(1)
  await expect(page).toHaveTitle('笔记二 - Hypora')
  await page.getByText('笔记一.md').click()
  await expect(page.locator('.tab')).toHaveCount(2)
  await expect(page).toHaveTitle('笔记一 - Hypora')
  await app.close()
})

test('自动保存开启时，编辑后 1 秒内点另一个标签会先保存', async () => {
  const first = await copyFixture('basic.md')
  const second = await writeSecond()
  const app = await launchApp(first)
  const page = await app.firstWindow()
  await expect(page.locator('.tab')).toHaveCount(1)
  await mockOpenFile(app, second)
  await page.keyboard.press('Control+O')
  await expect(page).toHaveTitle('第二篇 - Hypora')
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('切换标签前保存')
  await page.locator('.tab', { hasText: 'basic' }).click()
  await expect(page).toHaveTitle('basic - Hypora')
  await expect.poll(() => fs.readFile(second, 'utf8')).toContain('切换标签前保存')
  await page.locator('.tab', { hasText: '第二篇' }).click()
  await expect(page).toHaveTitle('第二篇 - Hypora')
  await expect(page.locator('#app .ProseMirror')).toContainText('切换标签前保存')
  await app.close()
})

test('空未命名标签按 Ctrl+N 复用，已有内容时再按 Ctrl+N 新建标签', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await expect(page.locator('#app')).toBeVisible()
  await page.keyboard.press('Control+N')
  await expect(page.locator('.tab')).toHaveCount(1)
  await expect(page).toHaveTitle('未命名 - Hypora')
  await page.keyboard.press('Control+N')
  await expect(page.locator('.tab')).toHaveCount(1)
  await expect(page).toHaveTitle('未命名 - Hypora')
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.insertText('有内容')
  await expect(page).toHaveTitle('未命名 * - Hypora')
  await page.keyboard.press('Control+N')
  await expect(page.locator('.tab')).toHaveCount(2)
  await expect(page).toHaveTitle('未命名 - Hypora')
  await expect(page.locator('.tab').first().locator('.tab-dirty')).toBeVisible()
  await app.close()
})

test('源码模式下切换标签保持源码模式并显示目标标签内容', async () => {
  const first = await copyFixture('basic.md')
  const second = await writeSecond()
  const app = await launchApp(first)
  const page = await app.firstWindow()
  await expect(page.locator('.tab')).toHaveCount(1)
  await mockOpenFile(app, second)
  await page.keyboard.press('Control+O')
  await expect(page).toHaveTitle('第二篇 - Hypora')
  await page.keyboard.press('Control+/')
  await expect(page.locator('.status-mode')).toHaveText('源码模式')
  const textarea = page.locator('textarea.hypora-source-editor')
  await expect(textarea).toHaveValue('# 第二篇\n\n正文\n')
  await page.locator('.tab', { hasText: 'basic' }).click()
  await expect(page).toHaveTitle('basic - Hypora')
  await expect(page.locator('.status-mode')).toHaveText('源码模式')
  await expect(textarea).toContainText('列表项')
  await page.locator('.tab', { hasText: '第二篇' }).click()
  await expect(page).toHaveTitle('第二篇 - Hypora')
  await expect(textarea).toHaveValue('# 第二篇\n\n正文\n')
  await app.close()
})

test('重启后恢复上次打开的标签和当前标签，缺失文件被跳过', async () => {
  const userData = tmpDir()
  const first = await copyFixture('basic.md')
  const second = await writeSecond()
  const third = path.join(tmpDir(), '第三篇.md')
  await fs.writeFile(third, '# 第三篇\n\n正文\n', 'utf8')
  const app1 = await launchAppWithUserData(userData, first)
  const page1 = await app1.firstWindow()
  await expect(page1.locator('.tab')).toHaveCount(1)
  await mockOpenFile(app1, second)
  await page1.keyboard.press('Control+O')
  await expect(page1.locator('.tab')).toHaveCount(2)
  await mockOpenFile(app1, third)
  await page1.keyboard.press('Control+O')
  await expect(page1.locator('.tab')).toHaveCount(3)
  await page1.locator('.tab', { hasText: '第二篇' }).click()
  await expect(page1).toHaveTitle('第二篇 - Hypora')
  await expect
    .poll(() => page1.evaluate(() => window.hypora.getSettings().then((settings) => settings.session)))
    .toEqual({ files: [first, second, third], activeFile: second, pinnedFiles: [] })
  await app1.close()

  await fs.rm(third)
  const app2 = await launchAppWithUserData(userData)
  const page2 = await app2.firstWindow()
  await expect(page2.locator('.tab')).toHaveCount(2)
  await expect(page2).toHaveTitle('第二篇 - Hypora')
  await page2.locator('.tab', { hasText: 'basic' }).click()
  await expect(page2).toHaveTitle('basic - Hypora')
  await expect(page2.locator('#app .ProseMirror')).toContainText('列表项')
  await expect(page2.locator('#app .ProseMirror')).toBeFocused()
  await page2.keyboard.type('Z')
  await expect(page2.locator('#app .ProseMirror')).toContainText('Z')
  await expect
    .poll(() =>
      page2.evaluate(() => window.hypora.getSettings().then((settings) => settings.session?.files ?? [])),
    )
    .not.toContain(third)
  await app2.close()
})

test('未命名标签首次保存后，重启恢复到新路径', async () => {
  const userData = tmpDir()
  const target = path.join(tmpDir(), 'saved.md')
  const app = await launchAppWithUserData(userData)
  const page = await app.firstWindow()
  await expect(page.locator('#app')).toBeVisible()
  await page.keyboard.press('Control+N')
  await expect(page).toHaveTitle('未命名 - Hypora')
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.insertText('首次保存内容')
  await app.evaluate(({ dialog }, t) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: t })
  }, target)
  await page.keyboard.press('Control+S')
  await expect(page).toHaveTitle('saved - Hypora')
  await expect
    .poll(() =>
      page.evaluate(() => window.hypora.getSettings().then((settings) => settings.session?.files ?? [])),
    )
    .toContain(target)
  await app.close()

  const app2 = await launchAppWithUserData(userData)
  const page2 = await app2.firstWindow()
  await expect(page2.locator('.tab')).toHaveCount(1)
  await expect(page2).toHaveTitle('saved - Hypora')
  await expect(page2.locator('#app .ProseMirror')).toContainText('首次保存内容')
  await app2.close()
})

test('后台标签被外部修改时静默更新，切过去看到新内容且不弹横幅', async () => {
  const first = await copyFixture('basic.md')
  const second = await writeSecond()
  const app = await launchApp(first)
  const page = await app.firstWindow()
  await expect(page.locator('.tab')).toHaveCount(1)
  await mockOpenFile(app, second)
  await page.keyboard.press('Control+O')
  await expect(page).toHaveTitle('第二篇 - Hypora')
  await fs.writeFile(first, '# 后台外部修改\n\n正文\n', 'utf8')
  await page.waitForTimeout(400)
  await expect(page.locator('.external-banner')).toHaveCount(0)
  await expect(page).toHaveTitle('第二篇 - Hypora')
  await page.locator('.tab', { hasText: 'basic' }).click()
  await expect(page.locator('#app h1')).toHaveText('后台外部修改')
  await expect(page.locator('.external-banner')).toHaveCount(0)
  await expect(page).toHaveTitle('basic - Hypora')
  await app.close()
})

test('后台标签有未保存修改时外部修改等切过去才提示且不写盘', async () => {
  const first = await copyFixture('basic.md')
  const second = await writeSecond()
  const app = await launchApp(first)
  const page = await app.firstWindow()
  await page.evaluate(() => window.hypora.updateSettings({ autoSave: false }))
  await page.reload()
  await expect(page).toHaveTitle('basic - Hypora')
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('我的修改')
  await expect(page).toHaveTitle('basic * - Hypora')
  await mockOpenFile(app, second)
  await page.keyboard.press('Control+O')
  await expect(page).toHaveTitle('第二篇 - Hypora')
  await fs.writeFile(first, '# 外部写入\n', 'utf8')
  await page.waitForTimeout(1600)
  await expect(page.locator('.external-banner')).toHaveCount(0)
  expect(await fs.readFile(first, 'utf8')).toBe('# 外部写入\n')
  await page.locator('.tab', { hasText: 'basic' }).click()
  await expect(page).toHaveTitle('basic * - Hypora')
  await expect(page.getByText('文件已被其他程序修改')).toBeVisible()
  await expect(page.locator('#app .ProseMirror')).toContainText('我的修改')
  await app.close()
})

test('自动保存开启时关闭标签保存失败则保留标签并显示错误', async () => {
  const file = await copyFixture('basic.md')
  const app = await launchApp(file)
  const page = await app.firstWindow()
  await expect(page).toHaveTitle('basic - Hypora')
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('document:write')
    ipcMain.handle('document:write', () => ({ ok: false, code: 'io', message: '磁盘已满' }))
  })
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('待保存内容')
  await expect(page).toHaveTitle('basic * - Hypora')
  await page.keyboard.press('Control+W')
  await expect(page.locator('.tab')).toHaveCount(1)
  await expect(page.locator('.status-error')).toContainText('保存失败：磁盘已满')
  await expect(page).toHaveTitle('basic * - Hypora')
  await app.close()
})

test('另存为到另一标签已打开的文件被拒绝', async () => {
  const basic = await copyFixture('basic.md')
  const before = await fs.readFile(basic)
  const app = await launchApp(basic)
  const page = await app.firstWindow()
  await expect(page.locator('.tab')).toHaveCount(1)
  await page.keyboard.press('Control+N')
  await expect(page).toHaveTitle('未命名 - Hypora')
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.insertText('冲突内容')
  await expect(page).toHaveTitle('未命名 * - Hypora')
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target })
  }, basic)
  await page.keyboard.press('Control+S')
  await expect(page.locator('.status-notice')).toHaveText('该文件已在另一个标签页打开，请先关闭那个标签')
  await expect(page).toHaveTitle('未命名 * - Hypora')
  expect(await fs.readFile(basic)).toEqual(before)
  await app.close()
})

test('切换标签后粘贴的图片保存到当前标签所在目录', async () => {
  const dirA = tmpDir()
  const dirB = tmpDir()
  const a = path.join(dirA, 'noteA.md')
  const b = path.join(dirB, 'noteB.md')
  await fs.writeFile(a, '# A\n\n正文\n', 'utf8')
  await fs.writeFile(b, '# B\n\n正文\n', 'utf8')
  const app = await launchApp(a)
  const page = await app.firstWindow()
  await expect(page.locator('.tab')).toHaveCount(1)
  await mockOpenFile(app, b)
  await page.keyboard.press('Control+O')
  await expect(page).toHaveTitle('noteB - Hypora')
  await page.locator('.tab', { hasText: 'noteA' }).click()
  await expect(page).toHaveTitle('noteA - Hypora')
  await page.locator('#app .ProseMirror').click()
  await page.evaluate((b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
    const dt = new DataTransfer()
    dt.items.add(new File([bytes], 'shot.png', { type: 'image/png' }))
    const ev = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(ev, 'clipboardData', { value: dt })
    document.querySelector('.ProseMirror')!.dispatchEvent(ev)
  }, 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==')
  await expect
    .poll(async () => (await fs.readdir(path.join(dirA, 'assets')).catch(() => [])).length)
    .toBe(1)
  const bAssetsDir = path.join(dirB, 'assets')
  const bAssets = existsSync(bAssetsDir) ? await fs.readdir(bAssetsDir) : []
  expect(bAssets).toEqual([])
  await app.close()
})

test('保存进行中关闭标签会等待写入完成再关闭，且内容写入正确文件', async () => {
  const basic = await copyFixture('basic.md')
  const originalBasic = await fs.readFile(basic, 'utf8')
  const second = await writeSecond()
  const app = await launchApp(basic)
  const page = await app.firstWindow()
  await expect(page.locator('.tab')).toHaveCount(1)
  await mockOpenFile(app, second)
  await page.keyboard.press('Control+O')
  await expect(page).toHaveTitle('第二篇 - Hypora')
  await app.evaluate(({ ipcMain }) => {
    const g = globalThis as unknown as { __writes: Array<{ filePath: string; content: string }> }
    g.__writes = []
    ipcMain.removeHandler('document:write')
    ipcMain.handle('document:write', async (_event, filePath: string, content: string) => {
      g.__writes.push({ filePath, content })
      await new Promise((resolve) => setTimeout(resolve, 500))
      const fs = process.getBuiltinModule('node:fs') as typeof import('node:fs')
      fs.writeFileSync(filePath, content, 'utf8')
      return { ok: true, content }
    })
  })
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('关闭前保存')
  await expect(page).toHaveTitle('第二篇 * - Hypora')
  await page.keyboard.press('Control+W')
  await page.waitForTimeout(150)
  await expect(page.locator('.tab')).toHaveCount(2)
  await expect(page.locator('.tab')).toHaveCount(1)
  await expect(page).toHaveTitle('basic - Hypora')
  await expect.poll(() => fs.readFile(second, 'utf8')).toContain('关闭前保存')
  expect(await fs.readFile(basic, 'utf8')).toBe(originalBasic)
  const writes = await app.evaluate(() => (globalThis as unknown as { __writes: Array<{ filePath: string }> }).__writes)
  expect(writes).toHaveLength(1)
  expect(writes[0]?.filePath).toBe(second)
  await app.close()
})

test('后台脏标签也会写入恢复副本', async () => {
  const basic = await copyFixture('basic.md')
  const second = await writeSecond()
  const third = path.join(tmpDir(), '第三篇.md')
  await fs.writeFile(third, '# 第三篇\n\n正文\n', 'utf8')
  const app = await launchApp(basic)
  const page = await app.firstWindow()
  await page.evaluate(() => window.hypora.updateSettings({ autoSave: false }))
  await page.reload()
  await expect(page).toHaveTitle('basic - Hypora')
  await mockOpenFile(app, second)
  await page.keyboard.press('Control+O')
  await expect(page).toHaveTitle('第二篇 - Hypora')
  await page.locator('.tab', { hasText: 'basic' }).click()
  await expect(page).toHaveTitle('basic - Hypora')
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('后台脏内容')
  await expect(page).toHaveTitle('basic * - Hypora')
  await mockOpenFile(app, third)
  await page.keyboard.press('Control+O')
  await expect(page).toHaveTitle('第三篇 - Hypora')
  await expect
    .poll(
      () =>
        page.evaluate(
          (p) =>
            window.hypora
              .listRecoveries()
              .then((list) =>
                list.some(
                  (entry) =>
                    entry.kind === 'file' &&
                    entry.filePath !== null &&
                    entry.filePath.toLowerCase() === p.toLowerCase(),
                ),
              ),
          basic,
        ),
      { timeout: 15000 },
    )
    .toBe(true)
  expect(await fs.readFile(basic, 'utf8')).not.toContain('后台脏内容')
  await page.locator('.tab', { hasText: 'basic' }).click()
  await expect(page).toHaveTitle('basic * - Hypora')
  await expect(page.locator('#app .ProseMirror')).toContainText('后台脏内容')
  const recoveryId = await page.evaluate(
    (p) =>
      window.hypora
        .listRecoveries()
        .then((list) => list.find((entry) => entry.kind === 'file' && entry.filePath?.toLowerCase() === p.toLowerCase())?.id ?? null),
    basic,
  )
  expect(recoveryId).not.toBeNull()
  await page.evaluate((id) => window.hypora.discardRecovery(id), recoveryId!)
  await expect
    .poll(() => page.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)))
    .toBe(0)
  await app.close()
})

test('保存进行中切换标签不会把新标签内容写进旧文件', async () => {
  const basic = await copyFixture('basic.md')
  const second = await writeSecond()
  const app = await launchApp(basic)
  const page = await app.firstWindow()
  await expect(page.locator('.tab')).toHaveCount(1)
  await page.evaluate(() => window.hypora.updateSettings({ autoSave: false }))
  await page.reload()
  await expect(page.locator('.tab')).toHaveCount(1)
  await mockOpenFile(app, second)
  await page.keyboard.press('Control+O')
  await expect(page).toHaveTitle('第二篇 - Hypora')
  await page.locator('.tab', { hasText: 'basic' }).click()
  await expect(page).toHaveTitle('basic - Hypora')
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('document:write')
    ipcMain.handle('document:write', async (_event, filePath: string, content: string) => {
      await new Promise((resolve) => setTimeout(resolve, 500))
      const fs = process.getBuiltinModule('node:fs') as typeof import('node:fs')
      fs.writeFileSync(filePath, content, 'utf8')
      return { ok: true, content }
    })
  })
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('A修改')
  await page.keyboard.press('Control+S')
  await page.locator('.tab', { hasText: '第二篇' }).click()
  await expect(page).toHaveTitle('第二篇 - Hypora')
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('B修改')
  await expect.poll(() => fs.readFile(basic, 'utf8'), { timeout: 5000 }).toContain('A修改')
  await page.waitForTimeout(700)
  expect(await fs.readFile(basic, 'utf8')).not.toContain('B修改')
  await page.locator('.tab', { hasText: 'basic' }).click()
  await expect(page).toHaveTitle('basic - Hypora')
  await expect(page.locator('#app .ProseMirror')).toContainText('A修改')
  await expect(page.locator('#app .ProseMirror')).not.toContainText('B修改')
  await expect(page.locator('.tab', { hasText: '第二篇' }).locator('.tab-dirty')).toBeVisible()
  await app.close()
})

async function openOverflowTabs(
  app: Awaited<ReturnType<typeof launchApp>>,
  page: Awaited<ReturnType<typeof app.firstWindow>>,
): Promise<void> {
  const dir = tmpDir()
  const files: string[] = []
  for (let index = 1; index <= 10; index += 1) {
    const name = `article-${String(index).padStart(2, '0')}-long-name`
    const file = path.join(dir, `${name}.md`)
    await fs.writeFile(file, `# ${name}\n`, 'utf8')
    files.push(file)
  }
  await mockOpenFile(app, files[0])
  await page.keyboard.press('Control+O')
  await expect(page).toHaveTitle('article-01-long-name - Hypora')
  for (const file of files.slice(1)) {
    await mockOpenFile(app, file)
    await page.keyboard.press('Control+O')
    await expect(page).toHaveTitle(`${path.basename(file, '.md')} - Hypora`)
  }
  await expect(page.locator('.tab-overflow')).toBeVisible()
}

test('溢出下拉支持键盘导航与 Esc 回焦', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await expect(page.locator('#app')).toBeVisible()
  await openOverflowTabs(app, page)

  const overflowButton = page.locator('.tab-overflow')
  await overflowButton.click()
  const menu = page.locator('.tab-overflow-menu')
  await expect(menu).toBeVisible()
  const buttons = menu.locator('button')
  await expect(buttons.first()).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(buttons.nth(1)).toBeFocused()
  await page.keyboard.press('End')
  await expect(buttons.last()).toBeFocused()
  await page.keyboard.press('Home')
  await expect(buttons.first()).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await expect(overflowButton).toBeFocused()

  await overflowButton.click()
  await expect(menu).toBeVisible()
  await expect(buttons.first()).toBeFocused()
  const targetTitle = (await menu.locator('.tab-overflow-item-title').first().textContent())?.trim() ?? ''
  await page.keyboard.press('Enter')
  await expect(page.locator('.tab-overflow-menu')).toHaveCount(0)
  await expect(page).toHaveTitle(`${targetTitle} - Hypora`)
  await app.close()
})

test('溢出项 × 直接关闭而不切换标签', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await expect(page.locator('#app')).toBeVisible()
  await openOverflowTabs(app, page)
  const currentTitle = await page.title()
  expect(currentTitle).toBe('article-10-long-name - Hypora')

  const overflowButton = page.locator('.tab-overflow')
  const visibleBefore = await page.locator('.tab').count()
  const overflowBefore = Number((await overflowButton.textContent())?.match(/\d+/)?.[0] ?? '0')
  await overflowButton.click()
  const menu = page.locator('.tab-overflow-menu')
  await expect(menu).toBeVisible()
  const firstRow = menu.locator('.tab-overflow-item-row').first()
  const closedTitle = (await firstRow.locator('.tab-overflow-item-title').textContent())?.trim() ?? ''
  expect(closedTitle.length).toBeGreaterThan(0)
  await firstRow.getByRole('button', { name: '关闭标签页' }).click()

  await expect(page).toHaveTitle(currentTitle)
  const visibleAfter = await page.locator('.tab').count()
  const overflowAfter = Number((await overflowButton.textContent())?.match(/\d+/)?.[0] ?? '0')
  expect(visibleAfter + overflowAfter).toBe(visibleBefore + overflowBefore - 1)
  expect(overflowAfter).toBe(overflowBefore - 1)
  if (overflowAfter > 0) await expect(menu).toBeVisible()
  await expect(page.locator('.tab', { hasText: closedTitle })).toHaveCount(0)
  await app.close()
})

test('关闭全部溢出项后下拉关闭，再次溢出时不会自动弹出', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await expect(page.locator('#app')).toBeVisible()
  await openOverflowTabs(app, page)

  const overflowButton = page.locator('.tab-overflow')
  const overflowCount = Number((await overflowButton.textContent())?.match(/\d+/)?.[0] ?? '0')
  expect(overflowCount).toBeGreaterThan(0)
  await overflowButton.click()
  const menu = page.locator('.tab-overflow-menu')
  await expect(menu).toBeVisible()
  for (let index = 0; index < overflowCount; index += 1) {
    await menu.locator('.tab-overflow-close').first().click()
  }
  await expect(menu).toHaveCount(0)
  await expect(overflowButton).toHaveCount(0)

  const extraDir = tmpDir()
  for (let index = 1; index <= 2; index += 1) {
    const extraFile = path.join(extraDir, `extra-${index}-very-long-name.md`)
    await fs.writeFile(extraFile, `# extra-${index}\n`, 'utf8')
    await mockOpenFile(app, extraFile)
    await page.keyboard.press('Control+O')
    await expect(page).toHaveTitle(`extra-${index}-very-long-name - Hypora`)
  }
  await expect(overflowButton).toBeVisible()
  await expect(overflowButton).toHaveAttribute('aria-expanded', 'false')
  await expect(page.locator('.tab-overflow-menu')).toHaveCount(0)
  await app.close()
})

test('溢出下拉与标签右键菜单互斥', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await expect(page.locator('#app')).toBeVisible()
  await openOverflowTabs(app, page)

  const overflowButton = page.locator('.tab-overflow')
  const visibleTab = page.locator('.tab').first()
  await overflowButton.click()
  await expect(page.locator('.tab-overflow-menu')).toBeVisible()
  await visibleTab.click({ button: 'right' })
  await expect(page.locator('.tab-menu')).toBeVisible()
  await expect(page.locator('.tab-overflow-menu')).toHaveCount(0)

  await overflowButton.click()
  await expect(page.locator('.tab-overflow-menu')).toBeVisible()
  await expect(page.locator('.tab-menu')).toHaveCount(0)

  await visibleTab.click({ button: 'right' })
  await expect(page.locator('.tab-menu')).toBeVisible()
  await expect(page.locator('.tab-overflow-menu')).toHaveCount(0)
  await app.close()
})

test('靠右/靠下的菜单完整留在视口内', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await expect(page.locator('#app')).toBeVisible()
  await openOverflowTabs(app, page)

  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].setSize(500, 300)
  })
  await page.waitForTimeout(200)
  const viewport = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }))

  await page.locator('.tab-overflow').click()
  const overflowMenu = page.locator('.tab-overflow-menu')
  await expect(overflowMenu).toBeVisible()
  const overflowBox = await overflowMenu.boundingBox()
  expect(overflowBox).not.toBeNull()
  if (overflowBox !== null) {
    expect(overflowBox.x).toBeGreaterThanOrEqual(7.5)
    expect(overflowBox.y).toBeGreaterThanOrEqual(7.5)
    expect(overflowBox.x + overflowBox.width).toBeLessThanOrEqual(viewport.width - 7.5)
    expect(overflowBox.y + overflowBox.height).toBeLessThanOrEqual(viewport.height - 7.5)
  }

  await page.keyboard.press('Escape')
  const lastTab = page.locator('.tab').last()
  const lastBox = await lastTab.boundingBox()
  expect(lastBox).not.toBeNull()
  if (lastBox !== null) {
    await lastTab.click({ button: 'right', position: { x: lastBox.width - 2, y: lastBox.height - 2 } })
  }
  const tabMenu = page.locator('.tab-menu')
  await expect(tabMenu).toBeVisible()
  const tabMenuBox = await tabMenu.boundingBox()
  expect(tabMenuBox).not.toBeNull()
  if (tabMenuBox !== null) {
    expect(tabMenuBox.x).toBeGreaterThanOrEqual(7.5)
    expect(tabMenuBox.y).toBeGreaterThanOrEqual(7.5)
    expect(tabMenuBox.x + tabMenuBox.width).toBeLessThanOrEqual(viewport.width - 7.5)
    expect(tabMenuBox.y + tabMenuBox.height).toBeLessThanOrEqual(viewport.height - 7.5)
  }
  await app.close()
})
