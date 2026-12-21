import { mkdtemp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, vi } from 'vitest'
import { writeFileAtomic } from '../../src/main/lib/atomicWrite'

const recorded = vi.hoisted(() => ({ events: [] as string[] }))

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>()
  return {
    ...actual,
    open: async (...args: unknown[]) => {
      recorded.events.push('open')
      const handle = await (actual.open as (...a: unknown[]) => Promise<any>)(...args)
      return {
        writeFile: async (...writeArgs: unknown[]) => {
          recorded.events.push('write')
          return handle.writeFile(...writeArgs)
        },
        sync: async () => {
          recorded.events.push('sync')
          return handle.sync()
        },
        close: async () => {
          recorded.events.push('close')
          return handle.close()
        },
      }
    },
    rename: async (...args: unknown[]) => {
      recorded.events.push('rename')
      return (actual.rename as (...a: unknown[]) => Promise<void>)(...args)
    },
  }
})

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

test('写入任意二进制字节', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'hypora-atomic-'))
  const target = join(dir, 'doc.bin')
  const bytes = new Uint8Array([0, 255, 1, 2, 128])
  await writeFileAtomic(target, bytes)
  expect([...await readFile(target)]).toEqual([...bytes])
})

test('写入后先 sync 临时文件再 rename', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'hypora-atomic-'))
  const target = join(dir, 'durable.json')
  recorded.events.length = 0
  await writeFileAtomic(target, 'durable')
  expect(recorded.events).toEqual(['open', 'write', 'sync', 'close', 'rename'])
  expect(await readFile(target, 'utf8')).toBe('durable')
})
