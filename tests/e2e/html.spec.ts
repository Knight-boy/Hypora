import { promises as fs, readFileSync, writeFileSync } from 'node:fs'
import * as path from 'node:path'
import { expect, test } from '@playwright/test'
import { copyFixture, launchApp, tmpDir } from './helpers'

test('打开含内嵌 HTML 的文件时渲染允许的标签，原生 HTML 块按 HTML 渲染并原样写回', async () => {
  const filePath = await copyFixture('html-inline.md')
  const app = await launchApp(filePath)
  const page = await app.firstWindow()
  const editor = page.locator('#app .ProseMirror')
  await expect(editor.locator('u')).toHaveText('下划线')
  await expect(editor.locator('sub')).toHaveText('2')
  await expect(editor.locator('sup')).toHaveText('2')
  await expect(editor.locator('kbd')).toHaveText('Ctrl')
  await expect(editor.locator('mark[data-type="html-mark"]')).toHaveText('标记')
  await expect(editor.locator('br:not(.ProseMirror-trailingBreak)')).toHaveCount(1)
  await expect(editor.locator('.hypora-html-block div')).toHaveText('这段 HTML 按源码显示')
  await expect(editor).not.toContainText('</u>')

  await editor.locator('p').filter({ hasText: '行内标签' }).click()
  await page.keyboard.press('End')
  await page.keyboard.type('改动')
  await page.keyboard.press('Control+S')
  await expect.poll(() => readFileSync(filePath, 'utf8')).toContain('改动')
  const saved = readFileSync(filePath, 'utf8')
  expect(saved).toContain('<u>下划线</u>')
  expect(saved).toContain('H<sub>2</sub>O')
  expect(saved).toContain('x<sup>2</sup>')
  expect(saved).toContain('<kbd>Ctrl</kbd>')
  expect(saved).toContain('<mark>标记</mark>')
  expect(saved).toContain('第一行<br>第二行')
  expect(saved).toContain('<div>这段 HTML 按源码显示</div>')
  await app.close()
})

test('原生 HTML 渲染标签、样式与属性，净化危险内容并保持源码写回', async () => {
  const filePath = path.join(tmpDir(), 'raw-html.md')
  writeFileSync(
    filePath,
    '# 原生 HTML\n\n<div align="center">居中内容</div>\n\n前文 <span style="color:red" onclick="alert(1)">红字</span> 后文\n\n行内图片 <img src="a.png" alt="图"> 结束\n\n<script>alert(2)</script>\n',
    'utf8',
  )
  const app = await launchApp(filePath)
  const page = await app.firstWindow()
  const editor = page.locator('#app .ProseMirror')
  await expect(editor.locator('.hypora-html-block div[align="center"]')).toHaveText('居中内容')
  const red = editor.locator('span', { hasText: '红字' })
  await expect(red).toBeVisible()
  await expect(red).toHaveAttribute('style', /color:\s*red/i)
  await expect(red).not.toHaveAttribute('onclick')
  await expect(editor.locator('.hypora-html-inline img')).toHaveCount(1)
  await expect(editor.locator('.hypora-html-block.hypora-html-source')).toContainText('<script>alert(2)</script>')

  await editor.locator('p').filter({ hasText: '前文' }).click()
  await page.keyboard.press('End')
  await page.keyboard.type('改动')
  await page.keyboard.press('Control+S')
  await expect.poll(() => readFileSync(filePath, 'utf8')).toContain('改动')
  const saved = readFileSync(filePath, 'utf8')
  expect(saved).toContain('<div align="center">居中内容</div>')
  expect(saved).toContain('<span style="color:red" onclick="alert(1)">红字</span>')
  expect(saved).toContain('<img src="a.png" alt="图">')
  expect(saved).toContain('<script>alert(2)</script>')
  await app.close()
})

test('原生 HTML 中的 figure/video 使用受控协议渲染并支持 Range，源码保持原样', async () => {
  const root = tmpDir()
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    'base64',
  )
  const postDir = path.join(root, 'master', '_posts')
  await fs.mkdir(path.join(root, 'assets', 'video'), { recursive: true })
  await fs.mkdir(path.join(root, 'assets', 'img', 'blog'), { recursive: true })
  await fs.writeFile(path.join(root, 'assets', 'video', 'Unstoppable clip.mp4'), Buffer.from('0123456789abcdef'))
  await fs.writeFile(path.join(root, 'assets', 'video', 'source.webm'), Buffer.from('webmdata'))
  await fs.writeFile(path.join(root, 'assets', 'img', 'blog', 'music.png'), png)
  await fs.mkdir(postDir, { recursive: true })
  const filePath = path.join(postDir, 'music.md')
  const source =
    '# 音乐\n\n' +
    '<figure>\n' +
    '  <video src="/assets/video/Unstoppable clip.mp4" class="border" controls preload><img data-ignore alt="Unstoppable" src="/assets/img/blog/music.png"/></video>\n' +
    '  <figcaption>Click to begin the Unstoppable MV.</figcaption>\n' +
    '</figure>\n\n' +
    '<figure>\n' +
    '  <video controls><source src="/assets/video/source.webm" type="video/webm"></video>\n' +
    '  <figcaption>第二段</figcaption>\n' +
    '</figure>\n'
  await fs.writeFile(filePath, source, 'utf8')

  const app = await launchApp(filePath)
  const page = await app.firstWindow()
  await expect(page.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveAttribute('content', /media-src[^;]*hypora-file:/)
  const editor = page.locator('#app .ProseMirror')
  const figures = editor.locator('.hypora-html-block figure')
  await expect(figures).toHaveCount(2)
  await expect(figures.first().locator('figcaption')).toHaveText('Click to begin the Unstoppable MV.')

  const video = figures.first().locator('video')
  await expect(video).toHaveAttribute('src', /^hypora-file:\/\/local-root\//)
  const videoSrc = await video.getAttribute('src')
  expect(new URL(videoSrc!).searchParams.get('base')).toBe(postDir)
  await expect(video).toHaveAttribute('poster', /^hypora-file:\/\/local-root\//)
  const poster = figures.first().locator('img')
  await expect(poster).toHaveAttribute('src', /^hypora-file:\/\/local-root\//)
  expect(await poster.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1)

  const sourceElement = figures.nth(1).locator('source')
  await expect(sourceElement).toHaveAttribute('src', /^hypora-file:\/\/local-root\//)

  const responses = await page.evaluate(async (url) => {
    const full = await fetch(url)
    const ranged = await fetch(url, { headers: { Range: 'bytes=2-5' } })
    return {
      fullStatus: full.status,
      fullType: full.headers.get('content-type'),
      fullLength: (await full.arrayBuffer()).byteLength,
      rangeStatus: ranged.status,
      rangeHeader: ranged.headers.get('content-range'),
      rangeBody: await ranged.text(),
    }
  }, videoSrc!)
  expect(responses).toEqual({
    fullStatus: 200,
    fullType: 'video/mp4',
    fullLength: 16,
    rangeStatus: 206,
    rangeHeader: 'bytes 2-5/16',
    rangeBody: '2345',
  })

  // 渲染层改写的只是 DOM 属性，Markdown 源码和保存结果保持原始相对路径。
  const markdown = await page.evaluate(() => (window as any).__editor.getMarkdown() as string)
  expect(markdown).toContain('<video src="/assets/video/Unstoppable clip.mp4" class="border" controls preload>')
  expect(markdown).not.toContain('hypora-file://')
  await app.close()
})

test('粘贴原生 HTML 文本时直接渲染为 HTML', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await expect(page.locator('#app')).toBeVisible()
  await page.keyboard.press('Control+N')
  const editor = page.locator('#app .ProseMirror')
  await expect(editor).toBeVisible()
  await editor.click()
  await app.evaluate(({ clipboard }) => clipboard.writeText('<div align="center">粘贴的 <b>HTML</b></div>'))
  await page.keyboard.press('Control+V')
  await expect(editor.locator('.hypora-html-block div[align="center"]')).toContainText('粘贴的')
  await expect(editor.locator('.hypora-html-block b')).toHaveText('HTML')
  const markdown = await page.evaluate(() => (window as any).__editor.getMarkdown() as string)
  expect(markdown).toContain('<div align="center">粘贴的 <b>HTML</b></div>')
  await app.close()
})
