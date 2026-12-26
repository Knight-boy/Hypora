import { existsSync, readFileSync, promises as fs } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { copyFixture, launchAppWithUserData, tmpDir } from './helpers'

test.setTimeout(90000)

test('文件文档崩溃后可恢复，保存后清除恢复副本且不再提示', async () => {
  const userData = tmpDir()
  const file = await copyFixture('basic.md')
  const app1 = await launchAppWithUserData(userData, file)
  const page1 = await app1.firstWindow()
  await expect(page1.locator('#app .ProseMirror table')).toBeVisible()
  await page1.evaluate(() => window.hypora.updateSettings({ autoSave: false }))
  await page1.reload()
  await expect(page1.locator('#app .ProseMirror table')).toBeVisible()
  await page1.locator('#app .ProseMirror').click()
  await page1.keyboard.press('Control+End')
  await page1.keyboard.insertText('崩溃前的内容')
  await expect
    .poll(() => page1.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)), { timeout: 15000 })
    .toBe(1)
  expect(readFileSync(file, 'utf8')).not.toContain('崩溃前的内容')
  app1.process().kill()
  await app1.close().catch(() => undefined)

  const app2 = await launchAppWithUserData(userData)
  const page2 = await app2.firstWindow()
  await expect(page2.locator('.recovery-item')).toHaveCount(1)
  await expect(page2.locator('.recovery-item')).toContainText('basic')
  await page2.locator('.recovery-item button', { hasText: '恢复' }).click()
  await expect(page2.locator('#app .ProseMirror')).toContainText('崩溃前的内容')
  await expect(page2.locator('#app .status-dirty')).toBeVisible()
  await expect(page2.locator('.recovery-banner')).toHaveCount(0)
  await page2.keyboard.press('Control+S')
  await expect.poll(() => readFileSync(file, 'utf8')).toContain('崩溃前的内容')
  await expect
    .poll(() => page2.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)))
    .toBe(0)
  await app2.close()

  const app3 = await launchAppWithUserData(userData)
  const page3 = await app3.firstWindow()
  await expect(page3.locator('.tab')).toHaveCount(1)
  await expect(page3.locator('.tab')).toContainText('basic')
  await expect(page3).toHaveTitle('basic - Hypora')
  await expect(page3.locator('.recovery-banner')).toHaveCount(0)
  await app3.close()
})

test('未命名文档崩溃后可恢复并首次保存；丢弃后清除恢复副本', async () => {
  const userData = tmpDir()
  const app1 = await launchAppWithUserData(userData)
  const page1 = await app1.firstWindow()
  await expect(page1.locator('#app')).toBeVisible()
  await page1.keyboard.press('Control+N')
  await expect(page1.locator('#app .ProseMirror')).toBeVisible()
  await page1.locator('#app .ProseMirror').click()
  await page1.keyboard.type('未命名恢复内容')
  await expect
    .poll(() => page1.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)), { timeout: 15000 })
    .toBe(1)
  app1.process().kill()
  await app1.close().catch(() => undefined)

  const app2 = await launchAppWithUserData(userData)
  const page2 = await app2.firstWindow()
  await expect(page2.locator('.recovery-item')).toHaveCount(1)
  await page2.locator('.recovery-item button', { hasText: '恢复' }).click()
  await expect(page2.locator('#app .ProseMirror')).toContainText('未命名恢复内容')
  await expect(page2.locator('.tab-title')).toHaveText('未命名')
  const target = join(tmpDir(), 'recovered.md')
  await app2.evaluate(({ dialog }, t) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: t })
  }, target)
  await page2.keyboard.press('Control+S')
  await expect.poll(() => existsSync(target)).toBe(true)
  expect(readFileSync(target, 'utf8')).toContain('未命名恢复内容')
  await expect
    .poll(() => page2.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)))
    .toBe(0)
  await app2.close()

  const app3 = await launchAppWithUserData(userData)
  const page3 = await app3.firstWindow()
  await expect(page3.locator('#app')).toBeVisible()
  await page3.keyboard.press('Control+N')
  await expect(page3.locator('#app .ProseMirror')).toBeVisible()
  await page3.locator('#app .ProseMirror').click()
  await page3.keyboard.type('应被丢弃的内容')
  await expect
    .poll(() => page3.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)), { timeout: 15000 })
    .toBe(1)
  app3.process().kill()
  await app3.close().catch(() => undefined)

  const app4 = await launchAppWithUserData(userData)
  const page4 = await app4.firstWindow()
  await expect(page4.locator('.recovery-item')).toHaveCount(1)
  await page4.locator('.recovery-item button', { hasText: '丢弃' }).click()
  await expect(page4.locator('.recovery-item')).toHaveCount(0)
  await expect
    .poll(() => page4.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)))
    .toBe(0)
  await app4.close()
})

test('恢复副本输入后及时写入、静置不重复写且只更新变化的脏标签', async () => {
  const userData = tmpDir()
  const first = await copyFixture('basic.md')
  const second = join(tmpDir(), '第二篇.md')
  await fs.writeFile(second, '# 第二篇\n\n正文\n', 'utf8')
  const app = await launchAppWithUserData(userData, first)
  const page = await app.firstWindow()
  await page.evaluate(() => window.hypora.updateSettings({ autoSave: false }))
  await page.reload()
  await expect(page.locator('#app .ProseMirror')).toBeVisible()

  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('第一处')
  await app.evaluate(({ dialog }, f) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] })
  }, second)
  await page.keyboard.press('Control+O')
  await expect(page).toHaveTitle('第二篇 - Hypora')
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('第二处')

  await expect
    .poll(() => page.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)), { timeout: 3000 })
    .toBe(2)
  const listRecoveries = () => page.evaluate(() => window.hypora.listRecoveries())
  const byPath = (entries: Array<{ filePath: string | null; updatedAt: number }>) =>
    new Map(entries.map((entry) => [entry.filePath?.toLowerCase() ?? '', entry.updatedAt]))
  const before = byPath(await listRecoveries())
  expect(before.get(first.toLowerCase())).toBeGreaterThan(0)
  expect(before.get(second.toLowerCase())).toBeGreaterThan(0)

  await page.waitForTimeout(5600)
  expect(byPath(await listRecoveries())).toEqual(before)

  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('第三处')
  await expect
    .poll(
      async () => {
        const current = byPath(await listRecoveries())
        return (current.get(second.toLowerCase()) ?? 0) > (before.get(second.toLowerCase()) ?? Infinity)
      },
      { timeout: 3000 },
    )
    .toBe(true)
  const after = byPath(await listRecoveries())
  expect(after.get(first.toLowerCase())).toBe(before.get(first.toLowerCase()))
  await app.close()
})

test('恢复索引损坏后仍能从元数据重建并恢复', async () => {
  const userData = tmpDir()
  const file = await copyFixture('basic.md')
  const app1 = await launchAppWithUserData(userData, file)
  const page1 = await app1.firstWindow()
  await expect(page1.locator('#app .ProseMirror table')).toBeVisible()
  await page1.evaluate(() => window.hypora.updateSettings({ autoSave: false }))
  await page1.reload()
  await expect(page1.locator('#app .ProseMirror table')).toBeVisible()
  await page1.locator('#app .ProseMirror').click()
  await page1.keyboard.press('Control+End')
  await page1.keyboard.insertText('索引损坏后仍可恢复')
  await expect
    .poll(() => page1.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)), { timeout: 15000 })
    .toBe(1)
  const recoveryDir = join(userData, 'recovery')
  const sidecars = (await fs.readdir(recoveryDir)).filter((name) => /^file-[0-9a-f]{16}\.json$/.test(name))
  expect(sidecars).toHaveLength(1)
  app1.process().kill()
  await app1.close().catch(() => undefined)
  await fs.writeFile(join(recoveryDir, 'index.json'), '{broken', 'utf8')

  const app2 = await launchAppWithUserData(userData)
  const page2 = await app2.firstWindow()
  await expect(page2.locator('.recovery-item')).toHaveCount(1)
  // 重建后的索引写回磁盘，下次启动不再需要扫描。
  await expect
    .poll(async () => {
      try {
        const parsed = JSON.parse(await fs.readFile(join(recoveryDir, 'index.json'), 'utf8')) as { entries?: unknown[] }
        return parsed.entries?.length ?? 0
      } catch {
        return -1
      }
    })
    .toBe(1)
  await page2.locator('.recovery-item button', { hasText: '恢复' }).click()
  await expect(page2.locator('#app .ProseMirror')).toContainText('索引损坏后仍可恢复')
  await app2.close()
})

test('另存为后旧路径的恢复副本被清理，不再提示', async () => {
  const userData = tmpDir()
  const file = await copyFixture('basic.md')
  const app = await launchAppWithUserData(userData, file)
  const page = await app.firstWindow()
  await expect(page.locator('#app .ProseMirror table')).toBeVisible()
  await page.evaluate(() => window.hypora.updateSettings({ autoSave: false }))
  await page.reload()
  await expect(page.locator('#app .ProseMirror table')).toBeVisible()
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('另存为前的内容')
  await expect
    .poll(() => page.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)), { timeout: 15000 })
    .toBe(1)
  await fs.unlink(file)
  await expect(page.getByText('文件已被删除')).toBeVisible()
  const target = join(tmpDir(), '另存的恢复.md')
  await app.evaluate(({ dialog }, t) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: t })
  }, target)
  await page.getByRole('button', { name: '另存为' }).click()
  await expect(page).toHaveTitle('另存的恢复 - Hypora')
  expect(await fs.readFile(target, 'utf8')).toContain('另存为前的内容')
  await expect
    .poll(() => page.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)))
    .toBe(0)
  await app.close()
})

test('恢复文件副本后未保存再次崩溃仍可恢复，保存后清除', async () => {
  const userData = tmpDir()
  const file = await copyFixture('basic.md')
  const app1 = await launchAppWithUserData(userData, file)
  const page1 = await app1.firstWindow()
  await expect(page1.locator('#app .ProseMirror table')).toBeVisible()
  await page1.evaluate(() => window.hypora.updateSettings({ autoSave: false }))
  await page1.reload()
  await expect(page1.locator('#app .ProseMirror table')).toBeVisible()
  await page1.locator('#app .ProseMirror').click()
  await page1.keyboard.press('Control+End')
  await page1.keyboard.insertText('恢复后未保存再崩溃')
  await expect
    .poll(() => page1.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)), { timeout: 15000 })
    .toBe(1)
  app1.process().kill()
  await app1.close().catch(() => undefined)

  const app2 = await launchAppWithUserData(userData)
  const page2 = await app2.firstWindow()
  await expect(page2.locator('.recovery-item')).toHaveCount(1)
  await page2.locator('.recovery-item button', { hasText: '恢复' }).click()
  await expect(page2.locator('#app .ProseMirror')).toContainText('恢复后未保存再崩溃')
  await expect(page2.locator('#app .status-dirty')).toBeVisible()
  await expect(page2.locator('.recovery-banner')).toHaveCount(0)
  // 跨过防抖间隔后来源条目仍保留，且恢复动作本身不会重复写一份同内容副本。
  await page2.waitForTimeout(1300)
  await expect
    .poll(() => page2.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)))
    .toBe(1)
  expect(readFileSync(file, 'utf8')).not.toContain('恢复后未保存再崩溃')
  app2.process().kill()
  await app2.close().catch(() => undefined)

  const app3 = await launchAppWithUserData(userData)
  const page3 = await app3.firstWindow()
  await expect(page3.locator('.recovery-item')).toHaveCount(1)
  await page3.locator('.recovery-item button', { hasText: '恢复' }).click()
  await expect(page3.locator('#app .ProseMirror')).toContainText('恢复后未保存再崩溃')
  await page3.keyboard.press('Control+S')
  await expect.poll(() => readFileSync(file, 'utf8'), { timeout: 5000 }).toContain('恢复后未保存再崩溃')
  await expect
    .poll(() => page3.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)))
    .toBe(0)
  await app3.close()
})

test('恢复读取进行中隐藏待恢复条目，恢复来源保持可恢复', async () => {
  const userData = tmpDir()
  const file = await copyFixture('basic.md')
  const app1 = await launchAppWithUserData(userData, file)
  const page1 = await app1.firstWindow()
  await expect(page1.locator('#app .ProseMirror table')).toBeVisible()
  await page1.evaluate(() => window.hypora.updateSettings({ autoSave: false }))
  await page1.reload()
  await expect(page1.locator('#app .ProseMirror table')).toBeVisible()
  await page1.locator('#app .ProseMirror').click()
  await page1.keyboard.press('Control+End')
  await page1.keyboard.insertText('恢复期间防丢弃内容')
  await expect
    .poll(() => page1.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)), { timeout: 15000 })
    .toBe(1)
  const [orphan] = await page1.evaluate(() => window.hypora.listRecoveries())
  app1.process().kill()
  await app1.close().catch(() => undefined)

  const app2 = await launchAppWithUserData(userData)
  const page2 = await app2.firstWindow()
  await expect(page2.locator('.recovery-item')).toHaveCount(1)
  await app2.evaluate(
    ({ ipcMain }, args) => {
      const fs = process.getBuiltinModule('node:fs') as typeof import('node:fs')
      ipcMain.removeHandler('recovery:read')
      ipcMain.handle('recovery:read', async (_event, id: unknown) => {
        await new Promise((resolve) => setTimeout(resolve, 1000))
        if (id !== args.entry.id) return null
        return { ...args.entry, markdown: fs.readFileSync(args.contentPath, 'utf8') }
      })
    },
    { entry: orphan, contentPath: join(userData, 'recovery', `${orphan.id}.md`) },
  )
  await page2.locator('.recovery-item button', { hasText: '恢复' }).click()
  // 读取尚未返回时条目必须从横幅隐藏，避免同一条目被并发丢弃。
  await page2.waitForTimeout(150)
  expect(await page2.locator('.recovery-item').count()).toBe(0)
  await expect(page2.locator('#app .ProseMirror')).toContainText('恢复期间防丢弃内容')
  await expect(page2.locator('#app .status-dirty')).toBeVisible()
  expect(
    await page2.evaluate((id) => window.hypora.readRecovery(id).then((content) => content?.markdown ?? ''), orphan.id),
  ).toContain('恢复期间防丢弃内容')
  app2.process().kill()
  await app2.close().catch(() => undefined)

  const app3 = await launchAppWithUserData(userData)
  const page3 = await app3.firstWindow()
  await expect(page3.locator('.recovery-item')).toHaveCount(1)
  await page3.locator('.recovery-item button', { hasText: '恢复' }).click()
  await expect(page3.locator('#app .ProseMirror')).toContainText('恢复期间防丢弃内容')
  await app3.close()
})

test('未命名保存期间生成的恢复副本在保存完成后清除', async () => {
  const userData = tmpDir()
  const target = join(tmpDir(), '未命名保存.md')
  const app = await launchAppWithUserData(userData)
  const page = await app.firstWindow()
  await expect(page.locator('#app')).toBeVisible()
  await page.evaluate(() => window.hypora.updateSettings({ autoSave: false }))
  await page.reload()
  await expect(page.locator('#app')).toBeVisible()
  await page.keyboard.press('Control+N')
  await expect(page.locator('#app .ProseMirror')).toBeVisible()
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.insertText('未命名保存期间快照')
  await expect(page).toHaveTitle('未命名 * - Hypora')
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath })
  }, target)
  await app.evaluate(({ ipcMain }) => {
    const g = globalThis as unknown as {
      __writeStarted: boolean
      __releaseWrite: (() => void) | null
    }
    g.__writeStarted = false
    g.__releaseWrite = null
    ipcMain.removeHandler('document:write')
    ipcMain.handle('document:write', async (_event, filePath: string, content: string) => {
      g.__writeStarted = true
      await new Promise<void>((resolve) => {
        g.__releaseWrite = resolve
      })
      const fs = process.getBuiltinModule('node:fs') as typeof import('node:fs')
      fs.writeFileSync(filePath, content, 'utf8')
      return { ok: true, content }
    })
  })
  await page.keyboard.press('Control+S')
  await expect
    .poll(() => app.evaluate(() => (globalThis as unknown as { __writeStarted?: boolean }).__writeStarted === true))
    .toBe(true)
  await expect
    .poll(() => page.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)), { timeout: 5000 })
    .toBe(1)
  const [entry] = await page.evaluate(() => window.hypora.listRecoveries())
  expect(entry.kind).toBe('untitled')
  await app.evaluate(() => {
    ;(globalThis as unknown as { __releaseWrite?: (() => void) | null }).__releaseWrite?.()
  })
  await expect.poll(() => existsSync(target)).toBe(true)
  expect(readFileSync(target, 'utf8')).toContain('未命名保存期间快照')
  await expect
    .poll(() => page.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)))
    .toBe(0)
  await expect(page.locator('.recovery-item')).toHaveCount(0)
  app.process().kill()
  await app.close().catch(() => undefined)

  const restarted = await launchAppWithUserData(userData)
  const page2 = await restarted.firstWindow()
  await expect(page2.locator('#app')).toBeVisible()
  await expect(page2.locator('.recovery-item')).toHaveCount(0)
  await restarted.close()
})

test('保存进行中恢复同路径遗留副本不会删除新恢复来源', async () => {
  const userData = tmpDir()
  const file = await copyFixture('basic.md')
  const app1 = await launchAppWithUserData(userData, file)
  const page1 = await app1.firstWindow()
  await expect(page1.locator('#app .ProseMirror table')).toBeVisible()
  await page1.evaluate(() => window.hypora.updateSettings({ autoSave: false }))
  await page1.reload()
  await expect(page1.locator('#app .ProseMirror table')).toBeVisible()
  await page1.locator('#app .ProseMirror').click()
  await page1.keyboard.press('Control+End')
  await page1.keyboard.insertText('遗留恢复内容B')
  await expect
    .poll(() => page1.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)), { timeout: 15000 })
    .toBe(1)
  const [orphan] = await page1.evaluate(() => window.hypora.listRecoveries())
  app1.process().kill()
  await app1.close().catch(() => undefined)

  const app2 = await launchAppWithUserData(userData, file)
  const page2 = await app2.firstWindow()
  await expect(page2).toHaveTitle('basic - Hypora')
  await expect(page2.locator('.recovery-item')).toHaveCount(1)
  await app2.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('document:write')
    ipcMain.handle('document:write', async (_event, filePath: string, content: string) => {
      await new Promise((resolve) => setTimeout(resolve, 800))
      const fs = process.getBuiltinModule('node:fs') as typeof import('node:fs')
      fs.writeFileSync(filePath, content, 'utf8')
      return { ok: true, content }
    })
  })
  await page2.locator('#app .ProseMirror').click()
  await page2.keyboard.press('Control+End')
  await page2.keyboard.insertText('正在写入磁盘的旧内容A')
  await expect(page2).toHaveTitle('basic * - Hypora')
  await page2.keyboard.press('Control+S')
  await page2.locator('.recovery-item button', { hasText: '恢复' }).click()
  await expect(page2.locator('#app .ProseMirror')).toContainText('遗留恢复内容B')
  await expect.poll(() => readFileSync(file, 'utf8'), { timeout: 5000 }).toContain('正在写入磁盘的旧内容A')
  await expect(page2.locator('#app .ProseMirror')).toContainText('遗留恢复内容B')
  await expect(page2.locator('#app .status-dirty')).toBeVisible()
  expect(readFileSync(file, 'utf8')).not.toContain('遗留恢复内容B')
  await expect
    .poll(() =>
      page2.evaluate((id) => window.hypora.readRecovery(id).then((content) => content?.markdown ?? ''), orphan.id),
    )
    .toContain('遗留恢复内容B')
  app2.process().kill()
  await app2.close().catch(() => undefined)

  const app3 = await launchAppWithUserData(userData, file)
  const page3 = await app3.firstWindow()
  await expect
    .poll(() =>
      page3.evaluate(
        (id) => window.hypora.listRecoveries().then((list) => list.some((entry) => entry.id === id)),
        orphan.id,
      ),
    )
    .toBe(true)
  await expect
    .poll(() =>
      page3.evaluate((id) => window.hypora.readRecovery(id).then((content) => content?.markdown ?? ''), orphan.id),
    )
    .toContain('遗留恢复内容B')
  await app3.close()
})
