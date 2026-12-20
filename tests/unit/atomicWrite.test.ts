import { mkdtemp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { writeFileAtomic } from '../../src/main/lib/atomicWrite'

test('创建父目录并写入内容', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'hypora-atomic-'))
  const target = join(dir, 'nested', 'settings.json')
  await writeFileAtomic(target, '{"a":1}')
  expect(await readFile(target, 'utf8')).toBe('{"a":1}')
  expect(await readdir(join(dir, 'nested'))).toEqual(['settings.json'])
})

test('覆盖已有文件且不留下临时文件', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'hypora-atomic-'))
  const target = join(dir, 'settings.json')
  await writeFile(target, 'old', 'utf8')
  await writeFileAtomic(target, 'new')
  expect(await readFile(target, 'utf8')).toBe('new')
  expect(await readdir(dir)).toEqual(['settings.json'])
})

test('重命名失败时抛出错误并清理临时文件', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'hypora-atomic-'))
  const target = join(dir, 'target')
  await mkdir(target)
  await expect(writeFileAtomic(target, 'x')).rejects.toThrow()
  expect(await readdir(dir)).toEqual(['target'])
})
