import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, vi } from 'vitest'

const state = vi.hoisted(() => ({ userData: '' }))

vi.mock('electron', () => ({
  app: { getPath: () => state.userData },
  ipcMain: { handle: vi.fn() },
  shell: { showItemInFolder: vi.fn() },
}))

const { backupVersion, listVersions, readVersion } = await import('../../src/main/versions')

async function freshUserData(): Promise<void> {
  state.userData = await fs.mkdtemp(join(tmpdir(), 'hypora-versions-'))
}

// 27 次备份 = 大量 fsync；全量并行（50+ worker）时 5 秒默认超时不够，给足 30 秒。
test('相同内容不重复备份，且每文件最多保留 20 份', { timeout: 30000 }, async () => {
  await freshUserData()
  const file = 'C:\\Notes\\a.md'
  await backupVersion(file, { content: 'same', encoding: 'utf8', lineEnding: 'lf' })
  await backupVersion(file, { content: 'same', encoding: 'utf8', lineEnding: 'lf' })
  const first = await listVersions(file)
  expect(first.ok && first.versions.length).toBe(1)

  for (let index = 0; index < 25; index += 1) {
    await backupVersion(file, { content: `v${index}`, encoding: 'utf8', lineEnding: 'lf' })
  }
  const listed = await listVersions(file)
  expect(listed.ok && listed.versions.length).toBe(20)
  const dir = join(state.userData, 'versions')
  const [versionDirName] = await fs.readdir(dir)
  const names = await fs.readdir(join(dir, versionDirName))
  // 20 个版本 + 20 个元数据 + meta.json，过期版本的元数据也一并清理。
  expect(names.filter((name) => name.endsWith('.md'))).toHaveLength(20)
  expect(names.filter((name) => name.endsWith('.json') && name !== 'meta.json')).toHaveLength(20)
})

test('版本记录编码与换行符，读取时还原', async () => {
  await freshUserData()
  const file = 'C:\\Notes\\bom.md'
  await backupVersion(file, { content: 'a\nb\n', encoding: 'utf8-bom', lineEnding: 'crlf' })
  const listed = await listVersions(file)
  if (!listed.ok) throw new Error('list failed')
  const read = await readVersion(file, listed.versions[0].id)
  expect(read).toMatchObject({ ok: true, content: 'a\nb\n', encoding: 'utf8-bom', lineEnding: 'crlf' })
})

test('readVersion 拒绝路径穿越的 id', async () => {
  await freshUserData()
  expect(await readVersion('C:\\Notes\\a.md', '../x.md')).toMatchObject({ ok: false })
  expect(await readVersion('C:\\Notes\\a.md', '1700000000000-ok.md')).toMatchObject({ ok: false })
})
