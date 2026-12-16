import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { copyFixture, launchApp } from './helpers'

const FRONT_MATTER = '---\ntitle: 完整样例\ntags: [a, b]\n---\n'

test('打开综合样例不做修改直接保存，文件字节不变', async () => {
  const filePath = await copyFixture('kitchen-sink.md')
  const original = readFileSync(filePath)
  const app = await launchApp(filePath)
  const page = await app.firstWindow()
  await expect(page.locator('#app .ProseMirror h1')).toHaveText('一级标题')
  await page.keyboard.press('Control+S')
  await page.waitForTimeout(500)
  expect(readFileSync(filePath).equals(original)).toBe(true)
  await app.close()
})

test('修改一处后保存：文件头整段不变，其余内容不丢失', async () => {
  const filePath = await copyFixture('kitchen-sink.md')
  const app = await launchApp(filePath)
  const page = await app.firstWindow()
  const editor = page.locator('#app .ProseMirror')
  await expect(editor.locator('h1')).toHaveText('一级标题')

  await editor.locator('p').filter({ hasText: '普通段落' }).click()
  await page.keyboard.press('End')
  await page.keyboard.type('新增的句子。')
  await page.keyboard.press('Control+S')
  await expect.poll(() => readFileSync(filePath, 'utf8')).toContain('新增的句子。')
  const saved = readFileSync(filePath, 'utf8')

  expect(saved.startsWith(FRONT_MATTER)).toBe(true)
  expect(saved.match(/新增的句子。/g)).toHaveLength(1)
  for (const expected of [
    '# 一级标题',
    '## 二级标题',
    '**粗体**',
    '*斜体*',
    '~~删除线~~',
    '`行内代码`',
    '[链接](https://example.com)',
    '==高亮文字==',
    '$a^2 + b^2 = c^2$',
    '<u>下划线</u>',
    'H<sub>2</sub>O',
    'x<sup>2</sup>',
    '<kbd>Ctrl</kbd>',
    '<mark>标记</mark>',
    '第一行<br>第二行',
    '<div>这段 HTML 按源码显示</div>',
    '<summary>点击展开</summary>',
    '折叠的内容',
    '</details>',
    '未完成任务',
    '已完成任务',
    '> 引用内容',
    '| 苹果 |  3 |',
    '```js',
    '```mermaid',
    '$$\nE = mc^2\n$$',
    '[^b]',
    '[^a]',
    '[^a]: 脚注甲',
    '[^b]: 脚注乙',
  ]) {
    expect(saved).toContain(expected)
  }
  await app.close()
})

test('保存后的文件重新打开仍能正常渲染', async () => {
  const filePath = await copyFixture('kitchen-sink.md')
  const first = await launchApp(filePath)
  const firstPage = await first.firstWindow()
  const editor = firstPage.locator('#app .ProseMirror')
  await expect(editor.locator('h1')).toHaveText('一级标题')
  await editor.locator('p').filter({ hasText: '普通段落' }).click()
  await firstPage.keyboard.press('End')
  await firstPage.keyboard.type('新增的句子。')
  await firstPage.keyboard.press('Control+S')
  await expect.poll(() => readFileSync(filePath, 'utf8')).toContain('新增的句子。')
  await first.close()

  const second = await launchApp(filePath)
  const page = await second.firstWindow()
  const reopened = page.locator('#app .ProseMirror')
  await expect(reopened.locator('h1')).toHaveText('一级标题')
  await expect(reopened.locator('table')).toBeVisible()
  await expect(reopened.locator('details summary')).toHaveText('点击展开')
  await expect(reopened.locator('sup.hypora-footnote-ref')).toHaveCount(2)
  await expect(reopened.locator('mark[data-type="highlight"]')).toHaveText('高亮文字')
  await expect(reopened.locator('.hypora-math-inline .katex')).toBeVisible()
  await expect(reopened.locator('.hypora-math-block .katex-display')).toBeVisible()
  await expect(reopened.locator('.hypora-code-block.is-mermaid .hypora-code-display svg')).toBeVisible()
  await expect(reopened.locator('.hypora-code-block pre code .hljs-keyword').first()).toHaveText('const')
  await expect(reopened).toContainText('新增的句子。')
  await second.close()
})
