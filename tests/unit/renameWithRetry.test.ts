import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, vi } from 'vitest'
import { renameWithRetry } from '../../src/main/lib/renameWithRetry'

const state = vi.hoisted(() => ({ failures: [] as string[], calls: 0 }))

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>()
  return {
    ...actual,
    rename: async (from: string, to: string) => {
      state.calls += 1
      const code = state.failures.shift()
      if (code !== undefined) {
        const error = new Error(`${code}: rename failed`) as NodeJS.ErrnoException
        error.code = code
        throw error
      }
      return actual.rename(from, to)
    },
  }
})

async function prepare(): Promise<{ from: string; to: string }> {
  const dir = await mkdtemp(join(tmpdir(), 'hypora-rename-'))
  const from = join(dir, 'a.tmp')
  const to = join(dir, 'a.md')
  await writeFile(from, 'x', 'utf8')
  state.calls = 0
  state.failures = []
  return { from, to }
}

test('第一次成功时只调用一次 rename', async () => {
  const { from, to } = await prepare()
  await renameWithRetry(from, to)
  expect(state.calls).toBe(1)
  expect(await readFile(to, 'utf8')).toBe('x')
})

test('EPERM 与 EBUSY 后重试成功', async () => {
  const { from, to } = await prepare()
  state.failures = ['EPERM', 'EBUSY']
  await renameWithRetry(from, to)
  expect(state.calls).toBe(3)
  expect(await readFile(to, 'utf8')).toBe('x')
})

test('不可重试的错误立即抛出', async () => {
  const { from, to } = await prepare()
  state.failures = ['ENOENT']
  await expect(renameWithRetry(from, to)).rejects.toMatchObject({ code: 'ENOENT' })
  expect(state.calls).toBe(1)
})

test('重试用尽后抛出最后的错误', async () => {
  const { from, to } = await prepare()
  state.failures = ['EPERM', 'EPERM', 'EPERM', 'EPERM', 'EPERM']
  await expect(renameWithRetry(from, to)).rejects.toMatchObject({ code: 'EPERM' })
  expect(state.calls).toBe(5)
})
