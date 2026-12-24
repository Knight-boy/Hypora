import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { copyFixture, launchApp, tmpDir } from './helpers'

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
