import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { launchApp, tmpDir } from './helpers'

test('视图菜单包含专注模式、打字机模式与全屏', async () => {
  const app = await launchApp()
  const info = await app.evaluate(({ Menu }) => {
    const menu = Menu.getApplicationMenu()
    const view = menu?.items.find((item) => item.label === '视图')
    return {
      labels: view?.submenu?.items.filter((item) => item.type !== 'separator').map((item) => item.label) ?? [],
      focusAccelerator: menu?.getMenuItemById('toggle-focus-mode')?.accelerator ?? null,
      typewriterAccelerator: menu?.getMenuItemById('toggle-typewriter-mode')?.accelerator ?? null,
      fullscreenAccelerator: menu?.getMenuItemById('toggle-fullscreen')?.accelerator ?? null,
    }
  })
  expect(info.labels).toEqual(
    expect.arrayContaining(['源码模式', '显示侧边栏', '专注模式', '打字机模式', '全屏', '字号']),
  )
  expect(info.focusAccelerator).toBe('F8')
  expect(info.typewriterAccelerator).toBe('F9')
  expect(info.fullscreenAccelerator).toBe('F11')
  await app.close()
})

test('专注模式淡化非当前段落，移动光标后高亮跟随，关闭后恢复', async () => {
  const dir = tmpDir()
  const filePath = join(dir, 'focus.md')
  writeFileSync(filePath, '# 标题\n\n第一段内容\n\n第二段内容\n', 'utf8')
  const app = await launchApp(filePath)
  const page = await app.firstWindow()
  const editor = page.locator('#app .ProseMirror')
  const first = editor.locator('p', { hasText: '第一段内容' })
  const second = editor.locator('p', { hasText: '第二段内容' })
  await expect(first).toBeVisible()
  await first.click()

  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('toggle-focus-mode')?.click())
  await expect(first).toHaveClass(/hypora-focus-active/)
  await expect
    .poll(() => second.evaluate((el) => getComputedStyle(el).opacity))
    .toBe('0.3')
  expect(await first.evaluate((el) => getComputedStyle(el).opacity)).toBe('1')

  await second.click()
  await expect(second).toHaveClass(/hypora-focus-active/)
  await expect(first).not.toHaveClass(/hypora-focus-active/)
  await expect
    .poll(() => first.evaluate((el) => getComputedStyle(el).opacity))
    .toBe('0.3')

  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('toggle-focus-mode')?.click())
  await expect
    .poll(() => first.evaluate((el) => getComputedStyle(el).opacity))
    .toBe('1')
  await expect
    .poll(() => second.evaluate((el) => getComputedStyle(el).opacity))
    .toBe('1')
  await app.close()
})

test('打字机模式让光标行保持在视口垂直中部附近', async () => {
  const dir = tmpDir()
  const filePath = join(dir, 'typewriter.md')
  const content = Array.from({ length: 120 }, (_, index) => `第 ${index + 1} 段内容`).join('\n\n')
  writeFileSync(filePath, `${content}\n`, 'utf8')
  const app = await launchApp(filePath)
  const page = await app.firstWindow()
  const editor = page.locator('#app .ProseMirror')
  await expect(editor.locator('p').first()).toBeVisible()
  await editor.locator('p').first().click()

  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('toggle-typewriter-mode')?.click())
  await page.keyboard.press('Control+Home')
  for (let index = 0; index < 4; index += 1) {
    await page.keyboard.press('PageDown')
  }

  const caretOffset = () =>
    page.evaluate(() => {
      const selection = window.getSelection()
      if (!selection || selection.rangeCount === 0) return null
      const rect = selection.getRangeAt(0).getBoundingClientRect()
      const scroll = document.querySelector('.hypora-editor-scroll')?.getBoundingClientRect()
      if (!scroll || (rect.top === 0 && rect.bottom === 0)) return null
      return Math.abs((rect.top + rect.bottom) / 2 - (scroll.top + scroll.height / 2))
    })

  await expect.poll(caretOffset).not.toBeNull()
  await expect.poll(caretOffset).toBeLessThan(40)
  const scrollTop = await page.locator('.hypora-editor-scroll').evaluate((el) => el.scrollTop)
  expect(scrollTop).toBeGreaterThan(0)
  await app.close()
})

test('全屏菜单切换窗口全屏状态', async () => {
  const app = await launchApp()
  await app.firstWindow()
  const isFullscreen = () =>
    app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isFullScreen())

  await expect.poll(isFullscreen).toBe(false)
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('toggle-fullscreen')?.click())
  await expect.poll(isFullscreen, { timeout: 10_000 }).toBe(true)
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('toggle-fullscreen')?.click())
  await expect.poll(isFullscreen, { timeout: 10_000 }).toBe(false)
  await app.close()
})
