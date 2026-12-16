import { expect, test } from '@playwright/test'
import { copyFixture, launchApp } from './helpers'

test('没有公式、Mermaid、代码块的文档不加载大库，综合样例才加载', async () => {
  const plain = await launchApp(await copyFixture('basic.md'))
  const plainPage = await plain.firstWindow()
  const plainUrls: string[] = []
  plainPage.on('request', (request) => plainUrls.push(request.url()))
  await expect(plainPage.locator('#app .ProseMirror table')).toBeVisible()
  await plainPage.waitForTimeout(500)
  await plain.close()
  expect(plainUrls.some((url) => /katex|mermaid|lowlight|chunk-/i.test(url))).toBe(false)

  const math = await launchApp(await copyFixture('math.md'))
  const mathPage = await math.firstWindow()
  const mathUrls: string[] = []
  mathPage.on('request', (request) => mathUrls.push(request.url()))
  await expect(mathPage.locator('#app .ProseMirror .hypora-math-inline .katex').first()).toBeVisible()
  await mathPage.waitForTimeout(500)
  await math.close()
  expect(mathUrls.some((url) => /\/assets\/katex-.*\.js/.test(url))).toBe(true)
  expect(mathUrls.some((url) => /mermaid|lowlight/i.test(url))).toBe(false)

  const sink = await launchApp(await copyFixture('kitchen-sink.md'))
  const sinkPage = await sink.firstWindow()
  const sinkUrls: string[] = []
  sinkPage.on('request', (request) => sinkUrls.push(request.url()))
  await expect(sinkPage.locator('#app .ProseMirror .hypora-math-inline .katex').first()).toBeVisible()
  await expect(sinkPage.locator('#app .ProseMirror .hypora-code-block.is-mermaid .hypora-code-display svg')).toBeVisible()
  await expect(sinkPage.locator('#app .ProseMirror .hypora-code-block pre code .hljs-keyword').first()).toHaveText('const')
  await sinkPage.waitForTimeout(500)
  await sink.close()
  expect(sinkUrls.some((url) => /\/assets\/katex-.*\.js/.test(url))).toBe(true)
  expect(sinkUrls.some((url) => /\/assets\/lowlight-.*\.js/.test(url))).toBe(true)
  expect(sinkUrls.some((url) => /\/assets\/mermaid\.core-.*\.js/.test(url))).toBe(true)
})
