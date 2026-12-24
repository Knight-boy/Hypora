import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { copyFixtureDir, launchApp, tmpDir } from './helpers'

test('导出 HTML：独立文件、内嵌样式与图片、渲染公式图表、不含文件头与脚本', async () => {
  const dir = await copyFixtureDir('export')
  const notePath = join(dir, 'note.md')
  const target = join(tmpDir(), 'export.html')
  const app = await launchApp(notePath)
  const page = await app.firstWindow()
  await expect(page.locator('#app .ProseMirror h1')).toHaveText('导出标题')
  await app.evaluate(({ dialog }, t) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: t })
  }, target)
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('export-html')?.click())
  await expect.poll(() => existsSync(target), { timeout: 15000 }).toBe(true)
  const html = readFileSync(target, 'utf8')
  expect(html.startsWith('<!doctype html>')).toBe(true)
  expect(html).toContain('<title>note</title>')
  expect(html).toContain('<style>')
  expect(html).toContain('<h1>导出标题</h1>')
  expect(html).toContain('<mark class="hypora-highlight">高亮</mark>')
  expect(html).toContain('<u>下划线</u>')
  expect(html).toContain('<span>源码HTML</span>')
  expect(html).not.toMatch(/<span[^>]*onclick/i)
  expect(html).not.toMatch(/<script/i)
  expect(html).not.toContain("alert('xss')")
  expect(html).not.toContain('不应出现在导出里')
  expect(html).toContain('<img src="data:image/png;base64,')
  expect(html).not.toContain('hypora-file://')
  expect(html).toContain('<div class="mermaid-diagram"><svg')
  expect(html).toContain('<div class="plantuml-diagram"><img src="data:image/svg+xml;base64,')
  const plantumlMatch =
    /<div class="plantuml-diagram"><img src="data:image\/svg\+xml;base64,([^"]+)" alt="PlantUML 图表"><\/div>/.exec(
      html,
    )
  expect(plantumlMatch).not.toBeNull()
  const plantumlSvg = Buffer.from(plantumlMatch![1], 'base64').toString('utf8')
  expect(plantumlSvg.includes('张三') || plantumlSvg.includes('你好')).toBe(true)
  expect(html).not.toContain('<?plantuml')
  expect(html).toContain('<math')
  expect(html).toContain('<table>')
  expect(html).toContain('脚注内容')
  expect(html).toContain('break-inside: avoid')
  expect(html).not.toMatch(/<link[^>]+href=/i)
  expect(html).not.toMatch(/src="http/i)
  await app.close()
})

test('导出 PDF：通过不显示窗口生成有效 PDF，完成后没有残留窗口', async () => {
  const dir = await copyFixtureDir('export')
  const notePath = join(dir, 'note.md')
  const target = join(tmpDir(), 'export.pdf')
  const app = await launchApp(notePath)
  const page = await app.firstWindow()
  await expect(page.locator('#app .ProseMirror h1')).toHaveText('导出标题')
  await app.evaluate(({ dialog }, t) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: t })
  }, target)
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('export-pdf')?.click())
  await expect.poll(() => existsSync(target), { timeout: 30000 }).toBe(true)
  const pdf = readFileSync(target)
  expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-')
  expect(pdf.length).toBeGreaterThan(1000)
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1)
  await app.close()
})

test('取消导出保存对话框不写文件也不报错', async () => {
  const dir = await copyFixtureDir('export')
  const notePath = join(dir, 'note.md')
  const app = await launchApp(notePath)
  const page = await app.firstWindow()
  await expect(page.locator('#app .ProseMirror h1')).toHaveText('导出标题')
  await app.evaluate(({ dialog }) => {
    dialog.showSaveDialog = async () => ({ canceled: true, filePath: undefined })
  })
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('export-html')?.click())
  await page.waitForTimeout(800)
  await expect(page.locator('#app .ProseMirror h1')).toHaveText('导出标题')
  const notice = await page.locator('#app .status-notice').count()
  expect(notice).toBe(0)
  await app.close()
})

test('欢迎页没有打开文档时触发导出菜单不崩溃', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await expect(page.getByRole('heading', { name: 'Hypora' })).toBeVisible()
  await app.evaluate(({ Menu }) => {
    Menu.getApplicationMenu()?.getMenuItemById('export-html')?.click()
    Menu.getApplicationMenu()?.getMenuItemById('export-pdf')?.click()
    Menu.getApplicationMenu()?.getMenuItemById('export-word')?.click()
  })
  await page.waitForTimeout(300)
  await expect(page.getByRole('heading', { name: 'Hypora' })).toBeVisible()
  await app.close()
})
