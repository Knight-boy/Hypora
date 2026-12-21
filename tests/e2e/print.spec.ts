import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import type { ElectronApplication } from '@playwright/test'
import { copyFixtureDir, launchApp } from './helpers'

type PrintCall = { options: { printBackground?: boolean; silent?: boolean }; url: string }

async function patchPrint(
  app: ElectronApplication,
  mode: 'ok' | 'cancel' | 'fail',
): Promise<void> {
  await app.evaluate(({ BrowserWindow }, m) => {
    const g = globalThis as unknown as {
      __printCalls: PrintCall[]
      __printMode: string
    }
    g.__printCalls = []
    g.__printMode = m
    const proto = Object.getPrototypeOf(BrowserWindow.getAllWindows()[0].webContents)
    proto.print = function (
      this: { getURL(): string },
      options: unknown,
      callback: (ok: boolean, reason?: string) => void,
    ) {
      g.__printCalls.push({ options: options as PrintCall['options'], url: this.getURL() })
      if (g.__printMode === 'ok') callback(true)
      else if (g.__printMode === 'cancel') callback(false, 'Print job canceled')
      else callback(false, 'printer unavailable')
    }
  }, mode)
}

async function printCalls(app: ElectronApplication): Promise<PrintCall[]> {
  return app.evaluate(() => {
    const g = globalThis as unknown as { __printCalls: PrintCall[] }
    return g.__printCalls
  })
}

test('菜单打印：生成隐藏窗口并调用系统打印，完成后没有残留窗口', async () => {
  const dir = await copyFixtureDir('export')
  const app = await launchApp(join(dir, 'note.md'))
  const page = await app.firstWindow()
  await expect(page.locator('#app .ProseMirror h1')).toHaveText('导出标题')
  await patchPrint(app, 'ok')
  await app.evaluate(({ Menu }) =>
    Menu.getApplicationMenu()?.getMenuItemById('print-document')?.click(),
  )
  await expect.poll(async () => (await printCalls(app)).length, { timeout: 15000 }).toBe(1)
  const calls = await printCalls(app)
  expect(calls[0].options.printBackground).toBe(true)
  expect(calls[0].url).toContain('hypora-export-')
  await expect
    .poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length))
    .toBe(1)
  await page.waitForTimeout(200)
  expect(await page.locator('#app .status-notice').count()).toBe(0)
  await app.close()
})

test('Ctrl+Shift+P 打印恰好一次，Ctrl+P 仍打开快速打开且不打印', async () => {
  const dir = await copyFixtureDir('export')
  const app = await launchApp(join(dir, 'note.md'))
  const page = await app.firstWindow()
  await expect(page.locator('#app .ProseMirror h1')).toHaveText('导出标题')
  await patchPrint(app, 'ok')
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+P')
  const dialog = page.getByRole('dialog', { name: '快速打开' })
  await expect(dialog).toBeVisible()
  expect((await printCalls(app)).length).toBe(0)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await page.keyboard.press('Control+Shift+P')
  await expect.poll(async () => (await printCalls(app)).length, { timeout: 15000 }).toBe(1)
  await page.waitForTimeout(300)
  expect((await printCalls(app)).length).toBe(1)
  await expect
    .poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length))
    .toBe(1)
  await app.close()
})

test('取消打印不提示，打印失败有提示，窗口不残留', async () => {
  const dir = await copyFixtureDir('export')
  const app = await launchApp(join(dir, 'note.md'))
  const page = await app.firstWindow()
  await expect(page.locator('#app .ProseMirror h1')).toHaveText('导出标题')
  await patchPrint(app, 'cancel')
  await app.evaluate(({ Menu }) =>
    Menu.getApplicationMenu()?.getMenuItemById('print-document')?.click(),
  )
  await expect.poll(async () => (await printCalls(app)).length, { timeout: 15000 }).toBe(1)
  await page.waitForTimeout(300)
  expect(await page.locator('#app .status-notice').count()).toBe(0)
  await patchPrint(app, 'fail')
  await app.evaluate(({ Menu }) =>
    Menu.getApplicationMenu()?.getMenuItemById('print-document')?.click(),
  )
  await expect.poll(async () => (await printCalls(app)).length, { timeout: 15000 }).toBe(1)
  await expect(page.locator('#app .status-notice')).toContainText('打印失败')
  await expect
    .poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length))
    .toBe(1)
  await app.close()
})

test('欢迎页没有打开文档时触发打印不崩溃也不打印', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await expect(page.getByRole('heading', { name: 'Hypora' })).toBeVisible()
  await patchPrint(app, 'ok')
  await app.evaluate(({ Menu }) =>
    Menu.getApplicationMenu()?.getMenuItemById('print-document')?.click(),
  )
  await page.waitForTimeout(400)
  expect((await printCalls(app)).length).toBe(0)
  await expect(page.getByRole('heading', { name: 'Hypora' })).toBeVisible()
  await expect
    .poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length))
    .toBe(1)
  await app.close()
})
