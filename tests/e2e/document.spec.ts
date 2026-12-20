import { promises as fs } from 'node:fs'
import * as path from 'node:path'
import { expect, test } from '@playwright/test'
import { copyFixture, launchApp, tmpDir } from './helpers'

test('打开后不做修改直接保存，文件字节不变', async () => {
  const file = await copyFixture('basic.md')
  const before = await fs.readFile(file)
  const app = await launchApp(file)
  const page = await app.firstWindow()
  await expect(page).toHaveTitle('basic - Hypora')
  await page.keyboard.press('Control+S')
  await page.waitForTimeout(1000)
  expect(await fs.readFile(file)).toEqual(before)
  await app.close()
})

test('修改后保存，文件内容更新，未保存标记消失', async () => {
  const file = await copyFixture('basic.md')
  const app = await launchApp(file)
  const page = await app.firstWindow()
  await expect(page.locator('#app .ProseMirror')).toBeVisible()
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('新增的一段')
  await expect(page).toHaveTitle('basic * - Hypora')
  await page.keyboard.press('Control+S')
  await expect(page).toHaveTitle('basic - Hypora')
  expect(await fs.readFile(file, 'utf8')).toContain('新增的一段')
  await app.close()
})

test('保存 CRLF 文件后不会出现混合换行', async () => {
  const file = path.join(tmpDir(), 'crlf.md')
  await fs.writeFile(file, '第一行\r\n第二行\r\n', 'utf8')
  const app = await launchApp(file)
  const page = await app.firstWindow()
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('第三行')
  await page.keyboard.press('Control+S')
  await expect(page).toHaveTitle('crlf - Hypora')
  const text = await fs.readFile(file, 'utf8')
  expect(text).toContain('第三行')
  expect(text.replace(/\r\n/g, '')).not.toContain('\n')
  await app.close()
})

test('保存失败时显示错误并保持未保存标记', async () => {
  const file = await copyFixture('basic.md')
  const app = await launchApp(file)
  const page = await app.firstWindow()
  await app.evaluate(({ ipcMain }, f) => {
    ipcMain.removeHandler('document:write')
    ipcMain.handle('document:write', () => ({ ok: false, code: 'io', message: '文件被占用' }))
  }, file)
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.type('改动')
  await page.keyboard.press('Control+S')
  await expect(page.locator('#app')).toContainText('保存失败：文件被占用')
  await expect(page).toHaveTitle('basic * - Hypora')
  await app.close()
})

test('新建文档并首次保存', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  const target = path.join(tmpDir(), '新建.md')
  await app.evaluate(({ dialog }, t) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: t }) }, target)
  // 等欢迎页渲染完成再发快捷键，避免按键早于渲染进程就绪而丢失。
  await expect(page.getByRole('button', { name: '新建文档' })).toBeVisible()
  await page.keyboard.press('Control+N')
  await expect(page).toHaveTitle('未命名 - Hypora')
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.type('第一篇')
  await page.keyboard.press('Control+S')
  await expect(page).toHaveTitle('新建 - Hypora')
  expect(await fs.readFile(target, 'utf8')).toContain('第一篇')
  await app.close()
})

test('打开非 UTF-8 文件时显示提示', async () => {
  const file = path.join(tmpDir(), 'gbk.md')
  await fs.writeFile(file, Buffer.from([0xd6, 0xd0]))
  const app = await launchApp(file)
  const page = await app.firstWindow()
  await expect(page.locator('#app')).toContainText('不是 UTF-8')
  await app.close()
})

test('有未保存修改时关闭窗口会先询问', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await expect(page.locator('#app')).toBeVisible()
  await page.keyboard.press('Control+N')
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.type('没保存的内容')
  await expect(page).toHaveTitle('未命名 * - Hypora')
  await app.evaluate(({ BrowserWindow, dialog }) => {
    const g = globalThis as unknown as { __msgCalls: unknown[]; __msgChoice: number }
    g.__msgCalls = []
    g.__msgChoice = 0
    dialog.showMessageBoxSync = ((_win: unknown, options: unknown) => {
      g.__msgCalls.push(options)
      return g.__msgChoice
    }) as typeof dialog.showMessageBoxSync
    BrowserWindow.getAllWindows()[0].close()
  })
  await expect(page.locator('#app .ProseMirror')).toBeVisible()
  await expect(page).toHaveTitle('未命名 * - Hypora')
  const cancelled = await app.evaluate(({ BrowserWindow }) => {
    const g = globalThis as unknown as { __msgCalls: Array<{ message?: string }> }
    return { calls: g.__msgCalls, windowCount: BrowserWindow.getAllWindows().length }
  })
  expect(cancelled.calls).toHaveLength(1)
  expect(cancelled.calls[0]?.message).toContain('尚未保存')
  expect(cancelled.windowCount).toBe(1)

  // 取消 app.quit() 时窗口同样保持打开。
  await app.evaluate(({ app }) => {
    app.quit()
  })
  await page.waitForTimeout(300)
  await expect(page.locator('#app .ProseMirror')).toBeVisible()
  const afterQuitCancel = await app.evaluate(({ BrowserWindow }) => {
    const g = globalThis as unknown as { __msgCalls: Array<{ message?: string }> }
    return { count: g.__msgCalls.length, windowCount: BrowserWindow.getAllWindows().length }
  })
  expect(afterQuitCancel.count).toBe(2)
  expect(afterQuitCancel.windowCount).toBe(1)

  const closed = page.waitForEvent('close')
  await app.evaluate(({ BrowserWindow }) => {
    const g = globalThis as unknown as { __msgCalls: unknown[]; __msgChoice: number }
    g.__msgChoice = 1
    BrowserWindow.getAllWindows()[0].close()
  })
  await closed
  await expect
    .poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length))
    .toBe(0)
  await app.close()
})

test('新建标签不打断当前标签的未保存修改，空未命名标签会被复用', async () => {
  const file = await copyFixture('basic.md')
  const app = await launchApp(file)
  const page = await app.firstWindow()
  // 关掉自动保存，保证当前标签保持未保存状态。
  await page.evaluate(() => window.hypora.updateSettings({ autoSave: false }))
  await page.reload()
  await expect(page.locator('#app .ProseMirror')).toBeVisible()
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('改动')
  await expect(page).toHaveTitle('basic * - Hypora')
  await page.evaluate(() => {
    ;(window as unknown as { __confirmCalls: number }).__confirmCalls = 0
    window.confirm = () => {
      ;(window as unknown as { __confirmCalls: number }).__confirmCalls += 1
      return false
    }
  })
  await page.keyboard.press('Control+N')
  await expect(page).toHaveTitle('未命名 - Hypora')
  expect(await page.evaluate(() => (window as unknown as { __confirmCalls: number }).__confirmCalls)).toBe(0)
  expect(await fs.readFile(file, 'utf8')).not.toContain('改动')
  // 当前已经是空未命名标签，再按 Ctrl+N 复用它，而不是堆叠空白标签。
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+N')
  await expect(page).toHaveTitle('未命名 - Hypora')
  await page.keyboard.type('第二篇')
  await expect(page).toHaveTitle('未命名 * - Hypora')
  await page.keyboard.press('Control+N')
  await expect(page).toHaveTitle('未命名 - Hypora')
  await app.close()
})

test('打开文件在新标签中进行，不打断当前标签的未保存修改', async () => {
  const basic = await copyFixture('basic.md')
  const table = await copyFixture('table.md')
  const app = await launchApp(basic)
  const page = await app.firstWindow()
  await page.evaluate(() => window.hypora.updateSettings({ autoSave: false }))
  await page.reload()
  await expect(page.locator('#app .ProseMirror')).toBeVisible()
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('改动')
  await expect(page).toHaveTitle('basic * - Hypora')
  await app.evaluate(({ dialog }, t) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [t] })
  }, table)
  await page.evaluate(() => {
    ;(window as unknown as { __confirmCalls: number }).__confirmCalls = 0
    window.confirm = () => {
      ;(window as unknown as { __confirmCalls: number }).__confirmCalls += 1
      return false
    }
  })
  await page.keyboard.press('Control+O')
  await expect(page).toHaveTitle('table - Hypora')
  await expect(page.locator('#app table tr')).toHaveCount(3)
  expect(await page.evaluate(() => (window as unknown as { __confirmCalls: number }).__confirmCalls)).toBe(0)
  expect(await fs.readFile(basic, 'utf8')).not.toContain('改动')
  await app.close()
})
