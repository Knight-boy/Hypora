import { promises as fs } from 'node:fs'
import { expect, test } from '@playwright/test'
import { copyFixture, launchApp } from './helpers'

test('开启自动保存时，停止输入约 1 秒后文件被写入', async () => {
  const file = await copyFixture('basic.md')
  const app = await launchApp(file)
  const page = await app.firstWindow()
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('自动保存的内容')
  await expect.poll(() => fs.readFile(file, 'utf8'), { timeout: 5000 }).toContain('自动保存的内容')
  await expect(page).toHaveTitle('basic - Hypora') // 保存后不再有未保存标记
  await app.close()
})

test('自动保存开启时，在 1 秒内切换文档也会先保存', async () => {
  const file = await copyFixture('basic.md')
  const app = await launchApp(file)
  const page = await app.firstWindow()
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('切换前的内容')
  await page.keyboard.press('Control+N') // 不等 1 秒
  await expect.poll(() => fs.readFile(file, 'utf8')).toContain('切换前的内容')
  await app.close()
})

test('关闭自动保存后不写入，Ctrl+S 才保存', async () => {
  const file = await copyFixture('basic.md')
  const app = await launchApp(file)
  const page = await app.firstWindow()
  await page.evaluate(() => window.hypora.updateSettings({ autoSave: false }))
  await page.reload()
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('手动保存的内容')
  await page.waitForTimeout(2000)
  expect(await fs.readFile(file, 'utf8')).not.toContain('手动保存的内容')
  await expect(page).toHaveTitle('basic * - Hypora')
  await page.keyboard.press('Control+S')
  await expect.poll(() => fs.readFile(file, 'utf8')).toContain('手动保存的内容')
  await expect(page).toHaveTitle('basic - Hypora')
  await app.close()
})

test('自动保存失败时显示错误且不循环重试，Ctrl+S 才再次尝试', async () => {
  const file = await copyFixture('basic.md')
  const app = await launchApp(file)
  const page = await app.firstWindow()
  await app.evaluate(({ ipcMain }) => {
    const g = globalThis as unknown as { __writes: number }
    g.__writes = 0
    ipcMain.removeHandler('document:write')
    ipcMain.handle('document:write', () => {
      g.__writes += 1
      return { ok: false, code: 'io', message: '磁盘已满' }
    })
  })
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('自动保存失败的内容')
  await expect(page.locator('#app')).toContainText('保存失败：磁盘已满')
  await expect(page).toHaveTitle('basic * - Hypora')
  await page.waitForTimeout(1500)
  const writes = await app.evaluate(() => (globalThis as unknown as { __writes: number }).__writes)
  expect(writes).toBe(1)
  await page.keyboard.press('Control+S')
  await expect
    .poll(() => app.evaluate(() => (globalThis as unknown as { __writes: number }).__writes))
    .toBe(2)
  await app.close()
})

test('文件菜单的自动保存是勾选项，切换会更新设置并同步勾选状态', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await expect
    .poll(() =>
      app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('toggle-autosave')?.checked ?? null),
    )
    .toBe(true)
  await app.evaluate(({ Menu }) => {
    Menu.getApplicationMenu()?.getMenuItemById('toggle-autosave')?.click()
  })
  await expect.poll(() => page.evaluate(() => window.hypora.getSettings().then((settings) => settings.autoSave))).toBe(
    false,
  )
  await expect
    .poll(() => app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('toggle-autosave')?.checked))
    .toBe(false)
  await app.evaluate(({ Menu }) => {
    Menu.getApplicationMenu()?.getMenuItemById('toggle-autosave')?.click()
  })
  await expect
    .poll(() => page.evaluate(() => window.hypora.getSettings().then((settings) => settings.autoSave)))
    .toBe(true)
  await expect
    .poll(() => app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('toggle-autosave')?.checked))
    .toBe(true)
  await app.close()
})
