import { existsSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { expect, test } from '@playwright/test'
import { copyFixture, launchApp, tmpDir } from './helpers'

test('文件菜单包含另存为、最近打开与退出', async () => {
  const app = await launchApp()
  const info = await app.evaluate(({ Menu }) => {
    const menu = Menu.getApplicationMenu()
    const file = menu?.items.find((item) => item.label === '文件')
    return {
      labels: file?.submenu?.items.filter((item) => item.type !== 'separator').map((item) => item.label) ?? [],
      saveAsAccelerator: menu?.getMenuItemById('save-as')?.accelerator ?? null,
      recentLabel: menu?.getMenuItemById('recent-documents')?.label ?? null,
      quitLabel: menu?.getMenuItemById('app-quit')?.label ?? null,
    }
  })
  expect(info.labels).toEqual(expect.arrayContaining(['另存为…', '最近打开', '退出']))
  expect(info.saveAsAccelerator).toContain('Shift+S')
  expect(info.recentLabel).toBe('最近打开')
  expect(info.quitLabel).toBe('退出')
  await app.close()
})

test('另存为菜单与 Ctrl+Shift+S 将当前文档保存到新路径', async () => {
  const app = await launchApp(await copyFixture('basic.md'))
  const page = await app.firstWindow()
  await expect(page.locator('#app .ProseMirror')).toBeVisible()

  const firstTarget = join(tmpDir(), '另存为菜单.md')
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target })
  }, firstTarget)
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('save-as')?.click())
  await expect.poll(() => existsSync(firstTarget)).toBe(true)
  await expect(page).toHaveTitle('另存为菜单 - Hypora')
  expect(readFileSync(firstTarget, 'utf8')).toContain('表格上一段')

  const editor = page.locator('#app .ProseMirror')
  await editor.click()
  await page.keyboard.press('Control+End')
  await page.keyboard.type('快捷键另存')
  await expect(page).toHaveTitle('另存为菜单 * - Hypora')

  const secondTarget = join(tmpDir(), '另存为快捷键.md')
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target })
  }, secondTarget)
  await page.keyboard.press('Control+Shift+S')
  await expect.poll(() => existsSync(secondTarget)).toBe(true)
  await expect(page).toHaveTitle('另存为快捷键 - Hypora')
  expect(readFileSync(secondTarget, 'utf8')).toContain('快捷键另存')
  await app.close()
})

test('最近打开菜单随打开的文档更新，点击可重新打开最近文件', async () => {
  const filePath = await copyFixture('basic.md')
  const app = await launchApp()
  const page = await app.firstWindow()
  await expect(page.locator('#app')).toBeVisible()
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('toggle-autosave')?.click())
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('theme-dark')?.click())
  await expect
    .poll(() => page.evaluate(() => window.hypora.getSettings().then((settings) => settings.autoSave)))
    .toBe(false)
  await expect
    .poll(() => page.evaluate(() => window.hypora.getSettings().then((settings) => settings.theme)))
    .toBe('dark')
  await app.evaluate(({ dialog }, target) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [target] })
  }, filePath)
  await page.keyboard.press('Control+O')
  await expect(page).toHaveTitle('basic - Hypora')

  await expect
    .poll(() =>
      app.evaluate(({ Menu }) => {
        const recent = Menu.getApplicationMenu()?.getMenuItemById('recent-documents')
        return recent?.submenu?.items.map((item) => item.label) ?? []
      }),
    )
    .toContain(basename(filePath))
  const checks = await app.evaluate(({ Menu }) => {
    const menu = Menu.getApplicationMenu()
    return {
      autoSave: menu?.getMenuItemById('toggle-autosave')?.checked,
      sidebar: menu?.getMenuItemById('toggle-sidebar')?.checked,
      dark: menu?.getMenuItemById('theme-dark')?.checked,
    }
  })
  expect(checks).toEqual({ autoSave: false, sidebar: true, dark: true })

  await page.keyboard.press('Control+N')
  await expect(page).toHaveTitle('未命名 - Hypora')
  await app.evaluate(({ Menu }, name) => {
    const recent = Menu.getApplicationMenu()?.getMenuItemById('recent-documents')
    recent?.submenu?.items.find((item) => item.label === name)?.click()
  }, basename(filePath))
  await expect(page).toHaveTitle('basic - Hypora')
  await app.close()
})

test('退出菜单会关闭应用', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await expect(page.locator('#app')).toBeVisible()
  const exited = new Promise<void>((resolve) => {
    app.process().once('exit', () => resolve())
  })
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('app-quit')?.click())
  await exited
})
