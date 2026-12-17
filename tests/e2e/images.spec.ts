import { promises as fs, readFileSync } from 'node:fs'
import * as path from 'node:path'
import { expect, test } from '@playwright/test'
import { copyFixture, launchApp, tmpDir } from './helpers'

test('粘贴图片会保存到 assets 并插入引用', async () => {
  const file = await copyFixture('basic.md')
  const app = await launchApp(file)
  const page = await app.firstWindow()
  await page.locator('#app .ProseMirror').click()
  await page.evaluate((b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
    const dt = new DataTransfer()
    dt.items.add(new File([bytes], 'shot.png', { type: 'image/png' }))
    const ev = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(ev, 'clipboardData', { value: dt })
    document.querySelector('.ProseMirror')!.dispatchEvent(ev)
  }, 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==')
  await expect
    .poll(async () => (await fs.readdir(path.join(path.dirname(file), 'assets')).catch(() => [])).length)
    .toBe(1)
  const md = await page.evaluate(() => (window as any).__editor.getMarkdown() as string)
  expect(md).toMatch(/!\[[^\]]*\]\(assets\/[^)]+\.png\)/)
  await app.close()
})

test('同一毫秒连续粘贴两张图片不会互相覆盖', async () => {
  const file = await copyFixture('basic.md')
  const app = await launchApp(file)
  const page = await app.firstWindow()
  await page.locator('#app .ProseMirror').click()
  const paste = () =>
    page.evaluate((b64) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
      const dt = new DataTransfer()
      dt.items.add(new File([bytes], 'shot.png', { type: 'image/png' }))
      const ev = new Event('paste', { bubbles: true, cancelable: true })
      Object.defineProperty(ev, 'clipboardData', { value: dt })
      document.querySelector('.ProseMirror')!.dispatchEvent(ev)
    }, 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==')
  await paste()
  await paste()
  await expect
    .poll(async () => (await fs.readdir(path.join(path.dirname(file), 'assets')).catch(() => [])).length)
    .toBe(2)
  const md = await page.evaluate(() => (window as any).__editor.getMarkdown() as string)
  const refs = md.match(/assets\/[^)]+\.png/g)!
  expect(new Set(refs).size).toBe(2) // 两个引用指向两个不同的文件
  await app.close()
})

test('笔记库里的相对路径图片正常显示', async () => {
  const file = await copyFixture('basic.md')
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')
  await fs.mkdir(path.join(path.dirname(file), 'assets'), { recursive: true })
  await fs.writeFile(path.join(path.dirname(file), 'assets', 'p.png'), png)
  await fs.appendFile(file, '\n![p](assets/p.png)\n')
  const app = await launchApp(file)
  const page = await app.firstWindow()
  // ProseMirror 会在行内原子节点旁插入 .ProseMirror-separator 占位 img，排除它们以选中真实图片节点。
  const img = page.locator('#app img:not(.ProseMirror-separator)')
  await expect(img).toBeVisible()
  await expect(img).toHaveAttribute('src', /^hypora-file:/)
  // 图片真的解码成功（naturalWidth > 0）
  expect(await img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0)
  await app.close()
})

test('单文件打开时支持 ../ 与百分号编码的相对路径图片', async () => {
  const root = tmpDir()
  await fs.mkdir(path.join(root, 'docs'), { recursive: true })
  await fs.mkdir(path.join(root, 'assets'), { recursive: true })
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    'base64',
  )
  await fs.writeFile(path.join(root, 'assets', 'p.png'), png)
  await fs.writeFile(path.join(root, 'assets', 'my pic.png'), png)
  const doc = path.join(root, 'docs', 'note.md')
  await fs.writeFile(
    doc,
    '# 相对路径\n\n![a](../assets/p.png)\n\n![b](../assets/my%20pic.png)\n\n![c](./../assets/p.png)\n',
    'utf8',
  )
  const app = await launchApp(doc)
  const page = await app.firstWindow()
  const images = page.locator('#app .hypora-image-node img')
  await expect(images).toHaveCount(3)
  await expect
    .poll(() => images.evaluateAll((els) => els.map((el) => (el as HTMLImageElement).naturalWidth)))
    .toEqual([1, 1, 1])
  await app.close()
})

test('以 / 开头的根相对图片从文档上级目录解析', async () => {
  const root = tmpDir()
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    'base64',
  )
  await fs.mkdir(path.join(root, 'assets', 'img', 'blog'), { recursive: true })
  await fs.writeFile(path.join(root, 'assets', 'img', 'blog', 'docker_login.png'), png)
  const doc = path.join(root, 'master', '_posts', 'note.md')
  await fs.mkdir(path.dirname(doc), { recursive: true })
  await fs.writeFile(doc, '# 根相对\n\n![docker](/assets/img/blog/docker_login.png)\n', 'utf8')
  const app = await launchApp(doc)
  const page = await app.firstWindow()
  const img = page.locator('#app .hypora-image-node img')
  await expect(img).toHaveCount(1)
  await expect(img).toHaveAttribute('src', /^hypora-file:\/\/local-root\//)
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1)
  // 根相对协议仍然拒绝非图片和越界路径。
  const status = await page.evaluate(async () => {
    const nonImage = await fetch('hypora-file://local-root/Windows%2Fwin.ini')
    const escaped = await fetch('hypora-file://local-root/..%2F..%2FWindows%2Fwin.png')
    return { nonImage: nonImage.status, escaped: escaped.status }
  })
  expect(status).toEqual({ nonImage: 403, escaped: 403 })
  await app.close()
})

test('文档相对路径在文档目录不存在时回退到上级站点根目录', async () => {
  const root = tmpDir()
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    'base64',
  )
  await fs.mkdir(path.join(root, 'assets', 'img', 'blog'), { recursive: true })
  await fs.writeFile(path.join(root, 'assets', 'img', 'blog', 'fail1.png'), png)
  await fs.writeFile(path.join(root, 'assets', 'img', 'blog', 'fail2.png'), png)
  const doc = path.join(root, 'master', '_posts', '2019-02-25-Aliyun-Website-for-Record.md')
  await fs.mkdir(path.dirname(doc), { recursive: true })
  await fs.writeFile(
    doc,
    '# 站根回退\n\n![Fail1](../assets/img/blog/fail1.png)\n\n![Fail2](./assets/img/blog/fail2.png)\n',
    'utf8',
  )
  const app = await launchApp(doc)
  const page = await app.firstWindow()
  const images = page.locator('#app .hypora-image-node img')
  await expect(images).toHaveCount(2)
  await expect
    .poll(() => images.evaluateAll((els) => els.map((el) => (el as HTMLImageElement).naturalWidth)))
    .toEqual([1, 1])
  const fallbackStatus = await page.evaluate(async (dir) => {
    const url =
      'hypora-file://local/' +
      encodeURIComponent(dir + '\\assets\\missing.png') +
      '?base=' +
      encodeURIComponent(dir) +
      '&fallback=' +
      encodeURIComponent('Windows/win.ini')
    return (await fetch(url)).status
  }, path.dirname(doc))
  expect(fallbackStatus).toBe(404)
  await app.close()
})

test('打开 _posts 文件夹时根相对图片仍按上级站点目录解析', async () => {
  const root = tmpDir()
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    'base64',
  )
  await fs.mkdir(path.join(root, 'assets', 'img', 'blog'), { recursive: true })
  await fs.writeFile(path.join(root, 'assets', 'img', 'blog', 'docker_login.png'), png)
  const posts = path.join(root, 'master', '_posts')
  await fs.mkdir(posts, { recursive: true })
  await fs.writeFile(
    path.join(posts, '2019-08-19-New-horizon.md'),
    '# 标题\n\n![](/assets/img/blog/docker_login.png)\n',
    'utf8',
  )
  const app = await launchApp()
  const page = await app.firstWindow()
  await app.evaluate(({ dialog }, folder) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
  }, posts)
  await page.keyboard.press('Control+Shift+O')
  await page.getByText('2019-08-19-New-horizon.md').click()
  await expect(page).toHaveTitle('2019-08-19-New-horizon - Hypora')
  const img = page.locator('#app .hypora-image-node img')
  await expect(img).toHaveCount(1)
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1)
  await app.close()
})

test('协议拒绝当前目录之外的路径', async () => {
  const file = await copyFixture('basic.md')
  const app = await launchApp(file)
  const page = await app.firstWindow()
  const status = await page.evaluate(async () => {
    const res = await fetch('hypora-file://local/' + encodeURIComponent('C:\\Windows\\win.ini'))
    return res.status
  })
  expect(status).toBe(403)
  await app.close()
})

test('未命名文档粘贴的图片首次保存后移入 assets 并改写引用', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await expect(page.locator('#app')).toBeVisible()
  await page.keyboard.press('Control+N')
  await expect(page).toHaveTitle('未命名 - Hypora')
  await page.locator('#app .ProseMirror').click()
  await page.evaluate((b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
    const dt = new DataTransfer()
    dt.items.add(new File([bytes], 'shot.png', { type: 'image/png' }))
    const ev = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(ev, 'clipboardData', { value: dt })
    document.querySelector('.ProseMirror')!.dispatchEvent(ev)
  }, 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==')
  await expect
    .poll(() => page.evaluate(() => (window as any).__editor.getMarkdown() as string))
    .toMatch(/!\[[^\]]*\]\(pending-assets\/[^)]+\.png\)/)
  const pendingDir = await page.evaluate(() => window.hypora.pendingAssetsDir)
  expect(pendingDir).not.toBeNull()
  expect((await fs.readdir(pendingDir!)).length).toBe(1)
  // 未命名文档也能显示刚粘贴的待处理图片
  const pendingImg = page.locator('#app img:not(.ProseMirror-separator)')
  await expect(pendingImg).toBeVisible()
  expect(await pendingImg.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0)

  const target = path.join(tmpDir(), '有图.md')
  await app.evaluate(({ dialog }, t) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: t })
  }, target)
  await page.keyboard.press('Control+S')
  await expect(page).toHaveTitle('有图 - Hypora')
  await expect.poll(async () => (await fs.readdir(path.join(path.dirname(target), 'assets'))).length).toBe(1)
  const savedFiles = await fs.readdir(path.join(path.dirname(target), 'assets'))
  expect(savedFiles[0]).toMatch(/\.png$/)
  expect(await fs.readdir(pendingDir!)).toEqual([])
  const disk = await fs.readFile(target, 'utf8')
  expect(disk).toContain(`assets/${savedFiles[0]}`)
  expect(disk).not.toContain('pending-assets/')
  const editorMarkdown = await page.evaluate(() => (window as any).__editor.getMarkdown() as string)
  expect(editorMarkdown).toContain(`assets/${savedFiles[0]}`)
  expect(editorMarkdown).not.toContain('pending-assets/')
  const savedImg = page.locator('#app img:not(.ProseMirror-separator)')
  await expect(savedImg).toHaveAttribute('src', /^hypora-file:/)
  expect(await savedImg.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0)
  await app.close()
})

test('绝对路径图片显示占位和路径文本', async () => {
  const file = await copyFixture('basic.md')
  await fs.appendFile(file, '\n![abs](C:/Windows/win.ini)\n')
  const app = await launchApp(file)
  const page = await app.firstWindow()
  const placeholder = page.locator('#app .hypora-image-placeholder')
  await expect(placeholder).toBeVisible()
  await expect(placeholder).toHaveText('C:/Windows/win.ini')
  await expect(page.locator('#app img:not(.ProseMirror-separator)')).toHaveCount(0)
  const markdown = await page.evaluate(() => (window as any).__editor.getMarkdown() as string)
  expect(markdown).toContain('![abs](C:/Windows/win.ini)')
  await app.close()
})

test('协议对目录内的缺失文件返回 404，对穿越路径返回 403', async () => {
  const file = await copyFixture('basic.md')
  const app = await launchApp(file)
  const page = await app.firstWindow()
  await expect(page.locator('#app .ProseMirror')).toBeVisible()
  const result = await page.evaluate(async (dir) => {
    const missing = await fetch('hypora-file://local/' + encodeURIComponent(dir + '\\assets\\missing.png'))
    const escaped = await fetch(
      'hypora-file://local/' + encodeURIComponent(dir + '\\..\\..\\..\\..\\..\\Windows\\win.ini'),
    )
    return { missing: missing.status, escaped: escaped.status }
  }, path.dirname(file))
  expect(result).toEqual({ missing: 404, escaped: 403 })
  await app.close()
})

test('importImage 把拖入的图片复制到 assets 并返回相对路径', async () => {
  const file = await copyFixture('basic.md')
  const source = path.join(tmpDir(), 'dragged.png')
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    'base64',
  )
  await fs.writeFile(source, png)
  const app = await launchApp(file)
  const page = await app.firstWindow()
  await expect(page.locator('#app .ProseMirror')).toBeVisible()
  const result = await page.evaluate((sourcePath) => window.hypora.importImage(sourcePath), source)
  expect(result).toMatchObject({ ok: true })
  if (!result.ok) return
  expect(result.relativePath).toMatch(/^assets\/[^/]+\.png$/)
  const saved = await fs.readFile(path.join(path.dirname(file), result.relativePath))
  expect(saved.equals(png)).toBe(true)
  // 原始文件保留，不被移动
  expect((await fs.readFile(source)).equals(png)).toBe(true)
  await app.close()
})

test('首次保存改写图片引用的操作不进入撤销历史', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await expect(page.locator('#app')).toBeVisible()
  await page.keyboard.press('Control+N')
  await expect(page).toHaveTitle('未命名 - Hypora')
  await page.locator('#app .ProseMirror').click()
  await page.evaluate((b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
    const dt = new DataTransfer()
    dt.items.add(new File([bytes], 'shot.png', { type: 'image/png' }))
    const ev = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(ev, 'clipboardData', { value: dt })
    document.querySelector('.ProseMirror')!.dispatchEvent(ev)
  }, 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==')
  await expect
    .poll(() => page.evaluate(() => (window as any).__editor.getMarkdown() as string))
    .toMatch(/!\[[^\]]*\]\(pending-assets\/[^)]+\.png\)/)
  // 在粘贴之后等待超过历史分组间隔再输入，让 Ctrl+Z 只撤销这段用户输入。
  await page.waitForTimeout(700)
  await page.keyboard.insertText('后续文字')
  await expect
    .poll(() => page.evaluate(() => (window as any).__editor.getMarkdown() as string))
    .toContain('后续文字')
  await page.waitForTimeout(700)

  const target = path.join(tmpDir(), '撤销.md')
  await app.evaluate(({ dialog }, t) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: t })
  }, target)
  await page.keyboard.press('Control+S')
  await expect(page).toHaveTitle('撤销 - Hypora')
  await expect.poll(async () => fs.readFile(target, 'utf8')).toContain('assets/')

  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+Z')
  await expect
    .poll(() => page.evaluate(() => (window as any).__editor.getMarkdown() as string))
    .not.toContain('后续文字')
  const md = await page.evaluate(() => (window as any).__editor.getMarkdown() as string)
  expect(md).toMatch(/!\[[^\]]*\]\(assets\/[^)]+\.png\)/)
  expect(md).not.toContain('pending-assets/')
  const disk = await fs.readFile(target, 'utf8')
  expect(disk).toMatch(/!\[[^\]]*\]\(assets\/[^)]+\.png\)/)
  expect(disk).not.toContain('pending-assets/')
  await app.close()
})

test('保存后以主进程实际写入内容为准，未迁移的引用不会被渲染进程改写', async () => {
  const file = await copyFixture('basic.md')
  await fs.appendFile(file, '\n![missing](pending-assets/missing.png)\n')
  const app = await launchApp(file)
  const page = await app.firstWindow()
  await expect(page.locator('#app .ProseMirror')).toBeVisible()
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('改动')
  await expect(page).toHaveTitle('basic * - Hypora')
  await page.keyboard.press('Control+S')
  await expect(page).toHaveTitle('basic - Hypora')

  const disk = await fs.readFile(file, 'utf8')
  expect(disk).toContain('![missing](pending-assets/missing.png)')
  const md = await page.evaluate(() => (window as any).__editor.getMarkdown() as string)
  expect(md).toContain('](pending-assets/missing.png)')
  expect(md).not.toContain('](assets/missing.png)')
  expect(md).toBe(disk)
  await app.close()
})

test('输入 Markdown 图片语法 ![alt](src) 后渲染为图片并写回 Markdown', async () => {
  const file = await copyFixture('basic.md')
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    'base64',
  )
  await fs.mkdir(path.join(path.dirname(file), 'assets'), { recursive: true })
  await fs.writeFile(path.join(path.dirname(file), 'assets', 'p.png'), png)
  const app = await launchApp(file)
  const page = await app.firstWindow()
  const editor = page.locator('#app .ProseMirror')
  await expect(editor).toBeVisible()
  await editor.click()
  await page.keyboard.press('Control+End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('![图](assets/p.png)')
  const img = page.locator('#app img:not(.ProseMirror-separator)')
  await expect(img).toBeVisible()
  await expect(img).toHaveAttribute('src', /^hypora-file:/)
  expect(await img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0)
  let markdown = await page.evaluate(() => (window as any).__editor.getMarkdown() as string)
  expect(markdown).toContain('![图](assets/p.png)')
  expect(markdown).not.toContain('!\\[')

  await page.keyboard.press('Enter')
  await page.keyboard.type('![标题图](assets/p.png "说明")')
  await expect(editor.locator('.hypora-image-node')).toHaveCount(2)
  await page.keyboard.press('Enter')
  await page.keyboard.type('![](assets/p.png)')
  await expect(editor.locator('.hypora-image-node')).toHaveCount(3)
  markdown = await page.evaluate(() => (window as any).__editor.getMarkdown() as string)
  expect(markdown).toContain('![图](assets/p.png)')
  expect(markdown).toContain('![标题图](assets/p.png "说明")')
  expect(markdown).toContain('![](assets/p.png)')

  await page.keyboard.press('Control+S')
  await expect.poll(() => readFileSync(file, 'utf8')).toContain('![图](assets/p.png)')
  const saved = readFileSync(file, 'utf8')
  expect(saved).toContain('![标题图](assets/p.png "说明")')
  expect(saved).toContain('![](assets/p.png)')
  expect(saved).not.toContain('!\\[')
  await app.close()
})
