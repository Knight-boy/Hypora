import { expect, test } from 'vitest'
import { createVaultSearchIndex } from '../../src/main/lib/vaultSearchIndex'

type FileState = { content: string; mtimeMs: number; size: number }

function setup(initial: Record<string, FileState>) {
  const files = new Map(Object.entries(initial))
  const reads: string[] = []
  const index = createVaultSearchIndex({
    listFiles: async () => [...files.keys()],
    statFile: async (filePath) => {
      const file = files.get(filePath)
      if (!file) throw new Error('missing')
      return { mtimeMs: file.mtimeMs, size: file.size }
    },
    readFile: async (filePath) => {
      reads.push(filePath)
      return files.get(filePath)?.content ?? null
    },
    maxFileBytes: 100,
  })
  return { files, reads, index }
}

test('首次建立索引读取全部文件，未变化时不再读取', async () => {
  const { reads, index } = setup({
    'a.md': { content: '甲', mtimeMs: 1, size: 1 },
    'b.md': { content: '乙', mtimeMs: 1, size: 1 },
  })
  const first = await index.files('D:/v')
  expect([...first.keys()]).toEqual(['a.md', 'b.md'])
  expect(reads).toEqual(['a.md', 'b.md'])
  await index.files('D:/v')
  expect(reads).toEqual(['a.md', 'b.md'])
})

test('只有 mtime 或大小变化的文件被重新读取', async () => {
  const { files, reads, index } = setup({
    'a.md': { content: '甲', mtimeMs: 1, size: 1 },
    'b.md': { content: '乙', mtimeMs: 1, size: 1 },
  })
  await index.files('D:/v')
  files.set('b.md', { content: '乙改', mtimeMs: 2, size: 2 })
  const next = await index.files('D:/v')
  expect(reads).toEqual(['a.md', 'b.md', 'b.md'])
  expect(next.get('b.md')?.content).toBe('乙改')
})

test('删除与超大文件从索引移除', async () => {
  const { files, index } = setup({
    'a.md': { content: '甲', mtimeMs: 1, size: 1 },
    'big.md': { content: '大', mtimeMs: 1, size: 1 },
    'bad.md': { content: '坏', mtimeMs: 1, size: 1 },
  })
  await index.files('D:/v')
  files.delete('a.md')
  files.set('big.md', { content: '大', mtimeMs: 1, size: 101 })
  const next = await index.files('D:/v')
  expect([...next.keys()]).toEqual(['bad.md'])
})

test('切换文件夹时清空索引', async () => {
  const { reads, index } = setup({ 'a.md': { content: '甲', mtimeMs: 1, size: 1 } })
  await index.files('D:/v')
  await index.files('D:/other')
  await index.files('D:/v')
  expect(reads).toEqual(['a.md', 'a.md', 'a.md'])
})
