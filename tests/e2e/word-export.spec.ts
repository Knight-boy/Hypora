import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import type { ElectronApplication } from 'playwright'
import { readZip } from '../helpers/zipReader'
import { copyFixtureDir, launchApp, tmpDir } from './helpers'

async function patchSave(app: ElectronApplication, filePath: string): Promise<void> {
  await app.evaluate(({ dialog }, target) => {
    const g = globalThis as unknown as { __saveOptions: unknown }
    g.__saveOptions = null
    dialog.showSaveDialog = async (...args: unknown[]) => {
      g.__saveOptions = args[args.length - 1]
      return { canceled: false, filePath: target }
    }
  }, filePath)
}

test('导出 Word：生成有效 docx，含样式文本、图片与公式/Mermaid 快照', async () => {
  const dir = await copyFixtureDir('export')
  const notePath = join(dir, 'note.md')
  const target = join(tmpDir(), 'export.docx')
  const app = await launchApp(notePath)
  const page = await app.firstWindow()
  await expect(page.locator('#app .ProseMirror h1')).toHaveText('导出标题')
  await patchSave(app, target)
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('export-word')?.click())
  await expect.poll(() => existsSync(target), { timeout: 30000 }).toBe(true)
  const options = await app.evaluate(() => {
    const g = globalThis as unknown as {
      __saveOptions: { defaultPath?: string; filters?: { extensions: string[] }[] }
    }
    return g.__saveOptions
  })
  expect(String(options.defaultPath)).toMatch(/note\.docx$/)
  expect(options.filters?.[0].extensions).toContain('docx')
  const zip = readZip(readFileSync(target))
  const documentXml = zip.get('word/document.xml')!.toString('utf8')
  expect(documentXml).toContain('导出标题')
  expect(documentXml).toContain('苹果')
  expect(documentXml).toContain('脚注内容')
  expect(documentXml).toContain('w:drawing')
  const media = [...zip.keys()].filter((name) => name.startsWith('word/media/'))
  expect(media.some((name) => name.startsWith('word/media/image'))).toBe(true)
  const snapshots = media.filter((name) => name.startsWith('word/media/snapshot'))
  expect(snapshots.length).toBeGreaterThanOrEqual(3)
  for (const name of snapshots) {
    const png = zip.get(name)!
    expect(png.subarray(0, 4).toString('latin1')).toBe('\x89PNG')
    const width = png.readUInt32BE(16)
    const height = png.readUInt32BE(20)
    expect(width).toBeGreaterThan(1)
    expect(height).toBeGreaterThan(1)
  }
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1)
  await app.close()
})

test('取消保存不覆盖已有目标且无错误提示', async () => {
  const dir = await copyFixtureDir('export')
  const notePath = join(dir, 'note.md')
  const target = join(tmpDir(), 'existing.docx')
  writeFileSync(target, 'old')
  const app = await launchApp(notePath)
  const page = await app.firstWindow()
  await expect(page.locator('#app .ProseMirror h1')).toHaveText('导出标题')
  await app.evaluate(({ dialog }) => {
    dialog.showSaveDialog = async () => ({ canceled: true, filePath: undefined })
  })
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('export-word')?.click())
  await page.waitForTimeout(800)
  expect(readFileSync(target, 'utf8')).toBe('old')
  expect(await page.locator('#app .status-notice').count()).toBe(0)
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1)
  await app.close()
})
