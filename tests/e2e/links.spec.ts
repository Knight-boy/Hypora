import { promises as fs } from 'node:fs'
import * as path from 'node:path'
import { expect, test } from '@playwright/test'
import { launchApp, tmpDir } from './helpers'

async function writeLinkNote(): Promise<string> {
  const dir = tmpDir()
  const note = path.join(dir, 'note.md')
  const target = path.join(dir, '子', '目标.md')
  await fs.mkdir(path.dirname(target), { recursive: true })
  await fs.writeFile(target, '# 目标\n', 'utf8')
  await fs.writeFile(
    note,
    [
      '[外链](https://example.com/path)',
      '[邮件](mailto:a@b.com)',
      '[坏](javascript:alert(1))',
      '[缺](missing.md)',
      '[目标](./子/目标.md)',
      '[纯](./子/目标.md)',
      '',
    ].join('\n\n'),
    'utf8',
  )
  return note
}

async function ctrlClickLink(page: import('@playwright/test').Page, name: string): Promise<void> {
  await page.locator('#app .ProseMirror a', { hasText: name }).click({ modifiers: ['Control'] })
}

test('Ctrl+点击外链与 mailto 调用 shell.openExternal，不导航应用', async () => {
  const file = await writeLinkNote()
  const app = await launchApp(file)
  const page = await app.firstWindow()
  const originalUrl = page.url()
  await expect(page.locator('#app .ProseMirror a', { hasText: '外链' })).toBeVisible()

  await app.evaluate(({ shell }) => {
    const opened: string[] = []
    ;(globalThis as { __opened?: string[] }).__opened = opened
    shell.openExternal = async (url: string) => {
      opened.push(url)
    }
  })
  const opened = (): Promise<string[]> =>
    app.evaluate(() => (globalThis as { __opened?: string[] }).__opened ?? [])

  await ctrlClickLink(page, '外链')
  await expect.poll(opened).toEqual(['https://example.com/path'])
  await ctrlClickLink(page, '邮件')
  await expect.poll(opened).toEqual(['https://example.com/path', 'mailto:a@b.com'])

  const windowResult = await page.evaluate(() => {
    const openedWindow = window.open('https://example.com')
    return openedWindow === null
  })
  expect(windowResult).toBe(true)
  await expect.poll(opened).toEqual(['https://example.com/path', 'mailto:a@b.com', 'https://example.com/'])
  expect(app.windows()).toHaveLength(1)

  await page.evaluate(() => {
    window.location.href = 'https://example.com'
  })
  await page.waitForTimeout(300)
  expect(page.url()).toBe(originalUrl)
  // Playwright 的 locator 会等待一次被取消的导航生命周期；直接用 DOM 断言编辑器仍可见。
  const editorVisible = await page.evaluate(() => {
    const element = document.querySelector('#app .ProseMirror')
    return element instanceof HTMLElement && element.getClientRects().length > 0
  })
  expect(editorVisible).toBe(true)
  await app.close()
})

test('Ctrl+点击非法协议不调用且给出提示', async () => {
  const file = await writeLinkNote()
  const app = await launchApp(file)
  const page = await app.firstWindow()
  await expect(page.locator('#app .ProseMirror a', { hasText: '坏' })).toBeVisible()
  await app.evaluate(({ shell }) => {
    const opened: string[] = []
    ;(globalThis as { __opened?: string[] }).__opened = opened
    shell.openExternal = async (url: string) => {
      opened.push(url)
    }
  })

  await ctrlClickLink(page, '坏')
  await expect(page.locator('.status-notice')).toContainText('仅支持打开')
  const opened = await app.evaluate(() => (globalThis as { __opened?: string[] }).__opened ?? [])
  expect(opened).toEqual([])
  expect(app.windows()).toHaveLength(1)
  await app.close()
})

test('Ctrl+点击相对 md 在新标签打开，缺失文件报错', async () => {
  const file = await writeLinkNote()
  const app = await launchApp(file)
  const page = await app.firstWindow()
  await expect(page.locator('#app .ProseMirror a', { hasText: '目标' })).toBeVisible()

  await ctrlClickLink(page, '目标')
  await expect(page).toHaveTitle('目标 - Hypora')
  await expect(page.locator('.tab')).toHaveCount(2)

  await page.locator('.tab', { hasText: 'note' }).click()
  await expect(page).toHaveTitle('note - Hypora')
  await ctrlClickLink(page, '缺')
  await expect(page.locator('.open-error')).toBeVisible()
  await expect(page.locator('.open-error')).toContainText(/无法打开|不存在/)
  await expect(page.locator('.tab')).toHaveCount(2)
  await app.close()
})

test('普通点击不触发打开', async () => {
  const file = await writeLinkNote()
  const app = await launchApp(file)
  const page = await app.firstWindow()
  const editor = page.locator('#app .ProseMirror')
  await expect(editor.locator('a', { hasText: '外链' })).toBeVisible()
  await app.evaluate(({ shell }) => {
    const opened: string[] = []
    ;(globalThis as { __opened?: string[] }).__opened = opened
    shell.openExternal = async (url: string) => {
      opened.push(url)
    }
  })
  const originalUrl = page.url()

  await editor.locator('a', { hasText: '外链' }).click()
  await editor.locator('a', { hasText: '目标' }).click()
  await page.waitForTimeout(200)
  const opened = await app.evaluate(() => (globalThis as { __opened?: string[] }).__opened ?? [])
  expect(opened).toEqual([])
  await expect(page.locator('.tab')).toHaveCount(1)
  expect(page.url()).toBe(originalUrl)

  await editor.click()
  await page.keyboard.type('X')
  await expect(editor).toContainText('X')
  await app.close()
})
