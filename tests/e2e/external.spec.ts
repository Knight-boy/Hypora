import { promises as fs } from 'node:fs'
import * as path from 'node:path'
import { expect, test } from '@playwright/test'
import { copyFixture, launchApp, tmpDir } from './helpers'

test('外部修改未保存的文档时自动重新载入', async () => {
  const file = await copyFixture('basic.md')
  const app = await launchApp(file)
  const page = await app.firstWindow()
  await expect(page).toHaveTitle('basic - Hypora')
  await fs.writeFile(file, '# 外部写入\n', 'utf8')
  await expect(page.locator('#app h1')).toHaveText('外部写入')
  await app.close()
})

test('有未保存修改时外部修改会提示，保留我的版本不丢内容', async () => {
  const file = await copyFixture('basic.md')
  const app = await launchApp(file)
  const page = await app.firstWindow()
  // 关掉自动保存，保证外部写入与本地修改的竞争是确定的（任务 3 之后依然成立）
  await page.evaluate(() => window.hypora.updateSettings({ autoSave: false }))
  await page.reload()
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('我的修改')
  await expect(page.locator('#app .ProseMirror')).toContainText('我的修改')
  await fs.writeFile(file, '# 外部写入\n', 'utf8')
  await expect(page.getByText('文件已被其他程序修改')).toBeVisible()
  await page.getByRole('button', { name: '保留我的版本' }).click()
  await expect(page.locator('#app .ProseMirror')).toContainText('我的修改')
  await app.close()
})

test('当前文档在外部被删除时显示提示而不是崩溃', async () => {
  const file = await copyFixture('basic.md')
  const app = await launchApp(file)
  const page = await app.firstWindow()
  await expect(page).toHaveTitle('basic - Hypora')
  await fs.unlink(file)
  await expect(page.getByText('文件已被删除')).toBeVisible()
  await app.close()
})

test('未修改的文档外部修改后状态栏显示已重新载入', async () => {
  const file = await copyFixture('basic.md')
  const app = await launchApp(file)
  const page = await app.firstWindow()
  await expect(page).toHaveTitle('basic - Hypora')
  await fs.writeFile(file, '# 外部写入\n', 'utf8')
  await expect(page.locator('#app h1')).toHaveText('外部写入')
  await expect(page.getByText('文件已在外部修改，已重新载入')).toBeVisible()
  await expect(page.getByText('文件已被其他程序修改')).toHaveCount(0)
  await app.close()
})

test('自动保存开启时外部修改不会被自动保存覆盖，提示保持可见', async () => {
  const file = await copyFixture('basic.md')
  const app = await launchApp(file)
  const page = await app.firstWindow()
  await expect(page).toHaveTitle('basic - Hypora')
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('我的修改')
  await expect(page).toHaveTitle('basic * - Hypora')
  await fs.writeFile(file, '# 外部写入\n', 'utf8')
  await expect(page.getByText('文件已被其他程序修改')).toBeVisible()
  // 等待超过 1 秒自动保存延迟：外部内容不能被本地内容覆盖，提示横幅也不能消失。
  await page.waitForTimeout(1600)
  expect(await fs.readFile(file, 'utf8')).toBe('# 外部写入\n')
  await expect(page.getByText('文件已被其他程序修改')).toBeVisible()
  // 有待处理的外部修改时，新建标签只把旧标签留在后台，不弹确认、不写盘。
  await page.evaluate(() => {
    ;(window as unknown as { __confirmCalls: number }).__confirmCalls = 0
    window.confirm = () => {
      ;(window as unknown as { __confirmCalls: number }).__confirmCalls += 1
      return false
    }
  })
  await page.keyboard.press('Control+N')
  await expect(page).toHaveTitle('未命名 - Hypora')
  await expect(page.getByText('文件已被其他程序修改')).toHaveCount(0)
  expect(await page.evaluate(() => (window as unknown as { __confirmCalls: number }).__confirmCalls)).toBe(0)
  expect(await fs.readFile(file, 'utf8')).toBe('# 外部写入\n')
  // 切回 basic 标签时横幅与本地修改仍在，磁盘仍是外部内容。
  await page.locator('.tab', { hasText: 'basic' }).click()
  await expect(page).toHaveTitle('basic * - Hypora')
  await expect(page.getByText('文件已被其他程序修改')).toBeVisible()
  await expect(page.locator('#app .ProseMirror')).toContainText('我的修改')
  expect(await fs.readFile(file, 'utf8')).toBe('# 外部写入\n')
  await app.close()
})

test('外部内容改回已保存内容后挂起的提示消失', async () => {
  const file = await copyFixture('basic.md')
  const original = await fs.readFile(file, 'utf8')
  const app = await launchApp(file)
  const page = await app.firstWindow()
  await page.evaluate(() => window.hypora.updateSettings({ autoSave: false }))
  await page.reload()
  await expect(page).toHaveTitle('basic - Hypora')
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('我的修改')
  await expect(page).toHaveTitle('basic * - Hypora')
  await fs.writeFile(file, '# 外部写入\n', 'utf8')
  await expect(page.getByText('文件已被其他程序修改')).toBeVisible()
  await fs.writeFile(file, original, 'utf8')
  await expect(page.getByText('文件已被其他程序修改')).toHaveCount(0)
  await expect(page.locator('#app .ProseMirror')).toContainText('我的修改')
  expect(await fs.readFile(file, 'utf8')).toBe(original)
  await app.close()
})

test('有未保存修改时选择载入磁盘版本会丢弃本地修改', async () => {
  const file = await copyFixture('basic.md')
  const app = await launchApp(file)
  const page = await app.firstWindow()
  // 关掉自动保存，保证本地修改不会在 1 秒后自动写入磁盘。
  await page.evaluate(() => window.hypora.updateSettings({ autoSave: false }))
  await page.reload()
  await expect(page).toHaveTitle('basic - Hypora')
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('我的修改')
  await expect(page).toHaveTitle('basic * - Hypora')
  await expect(page.locator('#app .ProseMirror')).toContainText('我的修改')
  await fs.writeFile(file, '# 外部写入\n', 'utf8')
  await expect(page.getByText('文件已被其他程序修改')).toBeVisible()
  await page.getByRole('button', { name: '载入磁盘版本' }).click()
  await expect(page.locator('#app h1')).toHaveText('外部写入')
  await expect(page.locator('#app .ProseMirror')).not.toContainText('我的修改')
  await expect(page).toHaveTitle('basic - Hypora')
  await expect(page.getByText('文件已被其他程序修改')).toHaveCount(0)
  await app.close()
})

test('保留我的版本后相同外部内容不再提示，后续变化仍提示', async () => {
  const file = await copyFixture('basic.md')
  const app = await launchApp(file)
  const page = await app.firstWindow()
  // 关掉自动保存，保证本地修改不会在 1 秒后自动写入磁盘。
  await page.evaluate(() => window.hypora.updateSettings({ autoSave: false }))
  await page.reload()
  await expect(page).toHaveTitle('basic - Hypora')
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('我的修改')
  await expect(page).toHaveTitle('basic * - Hypora')
  await expect(page.locator('#app .ProseMirror')).toContainText('我的修改')
  await fs.writeFile(file, '# 外部写入\n', 'utf8')
  await expect(page.getByText('文件已被其他程序修改')).toBeVisible()
  await page.getByRole('button', { name: '保留我的版本' }).click()
  await expect(page.getByText('文件已被其他程序修改')).toHaveCount(0)
  await expect(page.locator('#app .ProseMirror')).toContainText('我的修改')
  // 同一份外部内容再次到达时不重复提示。
  await app.evaluate(({ BrowserWindow }, f) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send('document:external-changed', {
          kind: 'content',
          filePath: f,
          content: '# 外部写入\n',
          encoding: 'utf8',
          lineEnding: 'lf',
        })
      }
    }
  }, file)
  await page.waitForTimeout(300)
  await expect(page.getByText('文件已被其他程序修改')).toHaveCount(0)
  // 之后的外部变化仍然提示。
  await fs.writeFile(file, '# 再次外部写入\n', 'utf8')
  await expect(page.getByText('文件已被其他程序修改')).toBeVisible()
  await expect(page.locator('#app .ProseMirror')).toContainText('我的修改')
  await app.close()
})

test('当前文档被删除后另存为会写入新位置', async () => {
  const file = await copyFixture('basic.md')
  const app = await launchApp(file)
  const page = await app.firstWindow()
  await expect(page).toHaveTitle('basic - Hypora')
  await fs.unlink(file)
  await expect(page.getByText('文件已被删除')).toBeVisible()
  const target = path.join(tmpDir(), '另存的笔记.md')
  await app.evaluate(({ dialog }, t) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: t })
  }, target)
  await page.getByRole('button', { name: '另存为' }).click()
  await expect(page).toHaveTitle('另存的笔记 - Hypora')
  await expect(page.getByText('文件已被删除')).toHaveCount(0)
  expect(await fs.readFile(target, 'utf8')).toContain('列表项')
  await app.close()
})

test('当前文档被删除后可以关闭文档回到欢迎页', async () => {
  const file = await copyFixture('basic.md')
  const app = await launchApp(file)
  const page = await app.firstWindow()
  await expect(page).toHaveTitle('basic - Hypora')
  await fs.unlink(file)
  await expect(page.getByText('文件已被删除')).toBeVisible()
  await page.getByRole('button', { name: '关闭文档' }).click()
  await expect(page).toHaveTitle('Hypora')
  await expect(page.getByRole('heading', { name: 'Hypora' })).toBeVisible()
  await expect(page.getByText('文件已被删除')).toHaveCount(0)
  await app.close()
})

test('切换文档后忽略旧文档的外部修改事件', async () => {
  const basic = await copyFixture('basic.md')
  const table = await copyFixture('table.md')
  const app = await launchApp(basic)
  const page = await app.firstWindow()
  await expect(page).toHaveTitle('basic - Hypora')
  await app.evaluate(({ dialog }, t) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [t] })
  }, table)
  await page.keyboard.press('Control+O')
  await expect(page).toHaveTitle('table - Hypora')
  await app.evaluate(({ BrowserWindow }, f) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send('document:external-changed', {
          kind: 'content',
          filePath: f,
          content: '# 旧文档\n',
          encoding: 'utf8',
          lineEnding: 'lf',
        })
      }
    }
  }, basic)
  await page.waitForTimeout(300)
  await expect(page).toHaveTitle('table - Hypora')
  await expect(page.locator('#app table')).toBeVisible()
  await expect(page.getByText('文件已被其他程序修改')).toHaveCount(0)
  await app.close()
})

test('自己的保存不触发外部修改提示，之后的外部修改仍会被监听', async () => {
  const file = await copyFixture('basic.md')
  const app = await launchApp(file)
  const page = await app.firstWindow()
  await expect(page.locator('#app .ProseMirror')).toBeVisible()
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('保存内容')
  await expect(page).toHaveTitle('basic * - Hypora')
  await page.keyboard.press('Control+S')
  await expect(page).toHaveTitle('basic - Hypora')
  expect(await fs.readFile(file, 'utf8')).toContain('保存内容')
  await page.waitForTimeout(500)
  await expect(page.getByText('文件已被其他程序修改')).toHaveCount(0)
  await expect(page.getByText('文件已在外部修改，已重新载入')).toHaveCount(0)
  await fs.writeFile(file, '# 保存后外部写入\n', 'utf8')
  await expect(page.locator('#app h1')).toHaveText('保存后外部写入')
  await app.close()
})

test('保存时磁盘已被外部修改则不覆盖，提示后仍可载入磁盘版本', async () => {
  const file = await copyFixture('basic.md')
  const app = await launchApp(file)
  const page = await app.firstWindow()
  await page.evaluate(() => window.hypora.updateSettings({ autoSave: false }))
  await page.reload()
  await expect(page).toHaveTitle('basic - Hypora')
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('我的修改')
  await expect(page).toHaveTitle('basic * - Hypora')
  // 停止 watcher，模拟“外部刚改完、提示还没到达就按 Ctrl+S”的竞争窗口。
  await page.evaluate((f) => window.hypora.unwatchDocument(f), file)
  await fs.writeFile(file, '# 外部写入\n', 'utf8')
  await page.keyboard.press('Control+S')
  await expect(page.getByText('文件已被其他程序修改')).toBeVisible()
  await expect(page).toHaveTitle('basic * - Hypora')
  expect(await fs.readFile(file, 'utf8')).toBe('# 外部写入\n')
  await page.getByRole('button', { name: '载入磁盘版本' }).click()
  await expect(page.locator('#app h1')).toHaveText('外部写入')
  await expect(page.locator('#app .ProseMirror')).not.toContainText('我的修改')
  await expect(page).toHaveTitle('basic - Hypora')
  await app.close()
})
