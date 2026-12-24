import {
  copyFileSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, test, type ElectronApplication } from '@playwright/test'
import { copyFixture, launchApp, launchAppFromDirectory, tmpDir } from './helpers'

const projectRoot = resolve(__dirname, '../..')
const runtimeSourceDir = join(projectRoot, 'resources', 'plantuml', 'native')

function makeRuntimeAvailable(cwd: string): void {
  const targetDir = join(cwd, 'resources', 'plantuml', 'native')
  mkdirSync(targetDir, { recursive: true })
  for (const name of readdirSync(runtimeSourceDir)) {
    const source = join(runtimeSourceDir, name)
    if (!statSync(source).isFile()) continue
    const target = join(targetDir, name)
    try {
      linkSync(source, target)
    } catch {
      copyFileSync(source, target)
    }
  }
}

function decodeSvgDataUrl(src: string | null): string {
  expect(src).not.toBeNull()
  const prefix = 'data:image/svg+xml;base64,'
  expect(src?.startsWith(prefix)).toBe(true)
  return Buffer.from(src!.slice(prefix.length), 'base64').toString('utf8')
}

test('PlantUML 代码块渲染为图表，语法错误显示错误，点图表切到源码并可编辑保存', async () => {
  const filePath = await copyFixture('plantuml.md')
  const app = await launchApp(filePath)
  const page = await app.firstWindow()
  const editor = page.locator('#app .ProseMirror')
  const blocks = editor.locator('.hypora-code-block.is-plantuml')
  await expect(blocks).toHaveCount(3)

  const valid = blocks.nth(0)
  const image = valid.locator('.hypora-code-display img')
  await expect(image).toBeVisible()
  await expect(image).toHaveAttribute('alt', 'PlantUML 图表')
  const initialSvg = decodeSvgDataUrl(await image.getAttribute('src'))
  expect(initialSvg.includes('张三') || initialSvg.includes('你好')).toBe(true)

  const invalid = blocks.nth(2)
  const error = invalid.locator('.hypora-code-display.hypora-plantuml-error')
  await expect(error).toBeVisible()
  await expect(error).toContainText('PlantUML 渲染失败：')

  await valid.locator('.hypora-code-display').click()
  await expect(valid.locator('.hypora-code-source')).toBeVisible()
  await expect(valid.locator('.hypora-code-source code')).toContainText('Alice -> 张三')
  await expect(valid.locator('.hypora-code-display')).toBeHidden()

  await editor.getByText('Alice -> 张三').click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Alice --> 李四 : 完成')
  await editor.locator('p').filter({ hasText: '后面的段落' }).click()

  await expect(image).toBeVisible()
  const updatedSvg = decodeSvgDataUrl(await image.getAttribute('src'))
  expect(updatedSvg).toContain('李四')

  await page.keyboard.press('Control+S')
  await expect.poll(() => readFileSync(filePath, 'utf8')).toContain('Alice --> 李四 : 完成')
  const saved = readFileSync(filePath, 'utf8')
  expect(saved).toContain('```plantuml')
  expect(saved).toContain('@startuml')
  expect(saved).toContain('Alice -> 张三')
  expect(saved).toContain('Alice --> 李四 : 完成')
  await app.close()
})

test('PlantUML 渲染不把文档标脏且未修改保存字节不变', async () => {
  const filePath = await copyFixture('plantuml.md')
  const original = readFileSync(filePath)
  const app = await launchApp(filePath)
  const page = await app.firstWindow()
  const editor = page.locator('#app .ProseMirror')
  const blocks = editor.locator('.hypora-code-block.is-plantuml')
  await expect(blocks).toHaveCount(3)
  await expect(blocks.nth(0).locator('.hypora-code-display img')).toBeVisible()
  await expect(blocks.nth(1).locator('.hypora-code-display img')).toBeVisible()

  await expect(page).toHaveTitle('plantuml - Hypora')
  expect(await page.title()).not.toContain('*')

  await page.keyboard.press('Control+S')
  await page.waitForTimeout(500)
  expect(readFileSync(filePath).equals(original)).toBe(true)
  await app.close()
})

test('PlantUML 拒绝 include/includeurl 且不读取本机文件', async () => {
  const dir = tmpDir()
  const secretContent = '@startuml\nAlice -> HYporaSecretToken : secret\n@enduml\n'
  const secretPath = join(dir, 'secret.puml')
  writeFileSync(secretPath, secretContent, 'utf8')
  const forwardPath = secretPath.replaceAll('\\', '/')
  const markdownPath = join(dir, 'include.md')
  const markdown = [
    '# PlantUML 安全',
    '',
    '```plantuml',
    '@startuml',
    `!include ${forwardPath}`,
    'Alice -> Bob',
    '@enduml',
    '```',
    '',
    '```plantuml',
    '@startuml',
    '!includeurl https://example.com/x.puml',
    'Alice -> Bob',
    '@enduml',
    '```',
    '',
    '后面的段落',
    '',
  ].join('\n')
  writeFileSync(markdownPath, markdown, 'utf8')

  const app = await launchApp(markdownPath)
  const page = await app.firstWindow()
  const editor = page.locator('#app .ProseMirror')
  const errors = editor.locator('.hypora-code-display.hypora-plantuml-error')
  await expect(errors).toHaveCount(2)
  await expect(errors.nth(0)).toBeVisible()
  await expect(errors.nth(1)).toBeVisible()
  await expect(errors.nth(0)).toContainText('PlantUML 渲染失败')
  await expect(errors.nth(1)).toContainText('PlantUML 渲染失败')

  const html = await editor.innerHTML()
  const text = await page.locator('body').innerText()
  expect(html).not.toContain('HYporaSecretToken')
  expect(text).not.toContain('HYporaSecretToken')
  expect(html).not.toContain('Alice -> HYporaSecretToken')
  await expect(editor.locator('.hypora-code-display img')).toHaveCount(0)
  await app.close()
})

test('一个 plantuml 代码块包含多张图时提示拆分', async () => {
  const dir = tmpDir()
  const markdownPath = join(dir, 'multiple.md')
  const markdown = [
    '# 多张图',
    '',
    '```plantuml',
    '@startuml',
    'Alice -> Bob',
    '@enduml',
    '',
    '@startuml',
    'Bob -> Alice',
    '@enduml',
    '```',
    '',
    '后面的段落',
    '',
  ].join('\n')
  writeFileSync(markdownPath, markdown, 'utf8')

  const app = await launchApp(markdownPath)
  const page = await app.firstWindow()
  const editor = page.locator('#app .ProseMirror')
  const error = editor.locator('.hypora-code-display.hypora-plantuml-error')
  await expect(error).toBeVisible()
  await expect(error).toContainText('拆分为多个')
  await expect(editor.locator('.hypora-code-display img')).toHaveCount(0)
  await app.close()
})

test('PlantUML 预检拒绝 newpage 多页与非 Smetana 布局，允许注释和 Smetana', async () => {
  const dir = tmpDir()
  const markdownPath = join(dir, 'preflight.md')
  const markdown = [
    '# PlantUML 预检',
    '',
    '```plantuml',
    '@startuml',
    "' newpage 出现在行注释中",
    "/' 多行注释",
    'newpage',
    "'/",
    '!pragma layout smetana',
    'Alice -> 张三 : 你好',
    '@enduml',
    '```',
    '',
    '```plantuml',
    '@startuml',
    'Alice -> Bob : pageONE',
    'newpage',
    'Bob -> Alice : pageTWO',
    '@enduml',
    '```',
    '',
    '```plantuml',
    '@startuml',
    '!pragma layout elk',
    'class A',
    'class B',
    'A --> B',
    '@enduml',
    '```',
    '',
    '后面的段落',
    '',
  ].join('\n')
  writeFileSync(markdownPath, markdown, 'utf8')

  const app = await launchApp(markdownPath)
  const page = await app.firstWindow()
  const editor = page.locator('#app .ProseMirror')
  const blocks = editor.locator('.hypora-code-block.is-plantuml')
  await expect(blocks).toHaveCount(3)

  const valid = blocks.nth(0)
  const image = valid.locator('.hypora-code-display img')
  await expect(image).toBeVisible({ timeout: 15000 })
  const svg = decodeSvgDataUrl(await image.getAttribute('src'))
  expect(svg.includes('张三') || svg.includes('你好')).toBe(true)
  await expect(valid.locator('.hypora-plantuml-error')).toHaveCount(0)

  const newpage = blocks.nth(1)
  const newpageError = newpage.locator('.hypora-code-display.hypora-plantuml-error')
  await expect(newpageError).toBeVisible()
  await expect(newpageError).toContainText('拆分为多个')
  await expect(newpageError).toContainText('newpage')
  await expect(newpage.locator('.hypora-code-display img')).toHaveCount(0)

  const layout = blocks.nth(2)
  const layoutError = layout.locator('.hypora-code-display.hypora-plantuml-error')
  await expect(layoutError).toBeVisible()
  await expect(layoutError).toContainText('Smetana')
  await expect(layoutError).toContainText('!pragma layout smetana')
  await expect(layout.locator('.hypora-code-display img')).toHaveCount(0)

  const target = join(tmpDir(), 'preflight.html')
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath })
  }, target)
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('export-html')?.click())
  await expect.poll(() => existsSync(target), { timeout: 15000 }).toBe(true)
  const html = readFileSync(target, 'utf8')
  expect(html.match(/<div class="plantuml-diagram">/g)?.length ?? 0).toBe(1)
  expect(html).toContain('<pre class="plantuml-error">')
  expect(html).toContain('拆分为多个')
  expect(html).toContain('newpage')
  expect(html).toContain('Smetana')
  expect(html).not.toContain('pageTWO')
  await app.close()
})

test('PlantUML 运行时失败后切换标签返回会重试并成功渲染', async () => {
  const testResultsDir = join(projectRoot, 'test-results')
  mkdirSync(testResultsDir, { recursive: true })
  const cwd = mkdtempSync(join(testResultsDir, 'plantuml-retry-'))
  const dir = tmpDir()
  const firstPath = join(dir, 'retry.md')
  const secondPath = join(dir, 'other.md')
  writeFileSync(
    firstPath,
    ['# 重试', '', '```plantuml', '@startuml', 'Alice -> 张三 : 你好', '@enduml', '```', '', '后面的段落', ''].join(
      '\n',
    ),
    'utf8',
  )
  writeFileSync(secondPath, '# 第二篇\n\n正文\n', 'utf8')

  let app: ElectronApplication | null = null
  try {
    app = await launchAppFromDirectory(cwd, firstPath)
    const page = await app.firstWindow()
    const editor = page.locator('#app .ProseMirror')
    const block = editor.locator('.hypora-code-block.is-plantuml')
    const error = block.locator('.hypora-code-display.hypora-plantuml-error')
    await expect(error).toBeVisible({ timeout: 15000 })
    await expect(error).toContainText('PlantUML 渲染失败：')
    await expect(block.locator('.hypora-code-display img')).toHaveCount(0)

    makeRuntimeAvailable(cwd)

    await app.evaluate(({ dialog }, filePath) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [filePath] })
    }, secondPath)
    await page.keyboard.press('Control+O')
    await expect(page).toHaveTitle('other - Hypora')
    await page.locator('.tab', { hasText: 'retry' }).click()
    await expect(page).toHaveTitle('retry - Hypora')

    const image = block.locator('.hypora-code-display img')
    await expect(image).toBeVisible({ timeout: 15000 })
    await expect(block.locator('.hypora-code-display.hypora-plantuml-error')).toHaveCount(0)
    const svg = decodeSvgDataUrl(await image.getAttribute('src'))
    expect(svg.includes('张三') || svg.includes('你好')).toBe(true)
  } finally {
    if (app !== null) await app.close().catch(() => undefined)
    rmSync(cwd, { recursive: true, force: true })
  }
})
