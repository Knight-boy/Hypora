import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'
import { launchApp } from './helpers'

async function setRange(page: Page, locator: Locator, value: string): Promise<void> {
  await locator.evaluate((element, next) => {
    const input = element as HTMLInputElement
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    setter?.call(input, next)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }, value)
}

test('首选项面板修改主题、字号与自动保存并即时生效', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await app.evaluate(({ Menu }) =>
    Menu.getApplicationMenu()?.getMenuItemById('preferences')?.click(),
  )
  const dialog = page.getByRole('dialog', { name: '首选项' })
  await expect(dialog).toBeVisible()

  await dialog.getByRole('radio', { name: '深色' }).check()
  await expect
    .poll(() => page.evaluate(() => document.documentElement.dataset.theme))
    .toBe('dark')
  await expect
    .poll(() => page.evaluate(() => window.hypora.getSettings().then((s) => s.theme)))
    .toBe('dark')

  await dialog.getByRole('button', { name: '增大字号' }).click()
  await dialog.getByRole('button', { name: '增大字号' }).click()
  await expect
    .poll(() => page.evaluate(() => window.hypora.getSettings().then((s) => s.fontSize)))
    .toBe(18)

  await dialog.getByRole('checkbox', { name: '自动保存' }).uncheck()
  await expect
    .poll(() => page.evaluate(() => window.hypora.getSettings().then((s) => s.autoSave)))
    .toBe(false)

  await dialog.getByRole('button', { name: '完成' }).click()
  await expect(dialog).toHaveCount(0)
  await app.close()
})

test('Esc 关闭首选项面板', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await app.evaluate(({ Menu }) =>
    Menu.getApplicationMenu()?.getMenuItemById('preferences')?.click(),
  )
  const dialog = page.getByRole('dialog', { name: '首选项' })
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await app.close()
})

test('首选项面板可调整行距、代码字体、侧边栏宽度、自动保存延迟与导出目录', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await app.evaluate(({ Menu }) =>
    Menu.getApplicationMenu()?.getMenuItemById('preferences')?.click(),
  )
  const dialog = page.getByRole('dialog', { name: '首选项' })
  await expect(dialog).toBeVisible()

  await setRange(page, dialog.getByLabel('行距'), '2')
  await expect
    .poll(() =>
      page.evaluate(() =>
        document.documentElement.style.getPropertyValue('--hypora-editor-line-height'),
      ),
    )
    .toBe('2')

  await setRange(page, dialog.getByLabel('内容最大宽度'), '1200')
  await expect
    .poll(() => page.evaluate(() => window.hypora.getSettings().then((s) => s.editorContentWidth)))
    .toBe(1200)
  await expect
    .poll(() =>
      page.evaluate(() =>
        document.documentElement.style.getPropertyValue('--hypora-editor-content-width'),
      ),
    )
    .toBe('1200px')

  const codeFont = dialog.getByLabel('代码字体')
  await codeFont.fill('Cascadia Code')
  await codeFont.blur()
  await expect
    .poll(() => page.evaluate(() => window.hypora.getSettings().then((s) => s.codeFontFamily)))
    .toBe('Cascadia Code')
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.style.getPropertyValue('--hypora-code-font')),
    )
    .toBe('Cascadia Code')

  await setRange(page, dialog.getByLabel('侧边栏宽度'), '320')
  await expect
    .poll(() => page.evaluate(() => window.hypora.getSettings().then((s) => s.sidebarWidth)))
    .toBe(320)

  await setRange(page, dialog.getByLabel('自动保存延迟'), '500')
  await expect
    .poll(() => page.evaluate(() => window.hypora.getSettings().then((s) => s.autoSaveDelayMs)))
    .toBe(500)

  const exportDir = dialog.getByLabel('导出目录')
  await exportDir.fill('D:\\Exports')
  await exportDir.blur()
  await expect
    .poll(() => page.evaluate(() => window.hypora.getSettings().then((s) => s.exportDirectory)))
    .toBe('D:\\Exports')

  await setRange(page, dialog.getByLabel('后台标签保留'), '16')
  await expect
    .poll(() => page.evaluate(() => window.hypora.getSettings().then((s) => s.backgroundTabLimit)))
    .toBe(16)

  await setRange(page, dialog.getByLabel('打印超时'), '120000')
  await expect
    .poll(() => page.evaluate(() => window.hypora.getSettings().then((s) => s.printTimeoutMs)))
    .toBe(120000)

  await dialog.getByRole('button', { name: '完成' }).click()
  await expect(dialog).toHaveCount(0)
  await app.close()
})
