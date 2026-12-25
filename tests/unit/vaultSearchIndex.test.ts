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

function splitPath(filePath: string): { folder: string; name: string } {
  const slash = filePath.lastIndexOf('/')
  return { folder: filePath.slice(0, slash), name: filePath.slice(slash + 1) }
}

function setupFolders(initial: Record<string, Record<string, FileState>>) {
  const folders = new Map<string, Map<string, FileState>>()
  for (const [folder, files] of Object.entries(initial)) {
    folders.set(folder, new Map(Object.entries(files)))
  }
  const reads: string[] = []
  const index = createVaultSearchIndex({
    listFiles: async (folder) =>
      [...(folders.get(folder)?.keys() ?? [])].map((name) => `${folder}/${name}`),
    statFile: async (filePath) => {
      const { folder, name } = splitPath(filePath)
      const file = folders.get(folder)?.get(name)
      if (!file) throw new Error('missing')
      return { mtimeMs: file.mtimeMs, size: file.size }
    },
    readFile: async (filePath) => {
      reads.push(filePath)
      const { folder, name } = splitPath(filePath)
      return folders.get(folder)?.get(name)?.content ?? null
    },
    maxFileBytes: 100,
  })
  return { folders, reads, index }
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

test('切换文件夹后再切回保留原文件夹缓存', async () => {
  const { reads, index } = setup({ 'a.md': { content: '甲', mtimeMs: 1, size: 1 } })
  await index.files('D:/v')
  await index.files('D:/other')
  await index.files('D:/v')
  expect(reads).toEqual(['a.md', 'a.md'])
})

test('两个文件夹交替搜索时各自缓存独立，不互相清空或串数据', async () => {
  const { reads, index } = setupFolders({
    'D:/a': { 'a.md': { content: '甲', mtimeMs: 1, size: 1 } },
    'D:/b': { 'b.md': { content: '乙', mtimeMs: 1, size: 1 } },
  })
  const first = await index.files('D:/a')
  const second = await index.files('D:/b')
  const againFirst = await index.files('D:/a')
  const againSecond = await index.files('D:/b')
  expect([...first.keys()]).toEqual(['D:/a/a.md'])
  expect([...second.keys()]).toEqual(['D:/b/b.md'])
  expect([...againFirst.keys()]).toEqual(['D:/a/a.md'])
  expect([...againSecond.keys()]).toEqual(['D:/b/b.md'])
  expect(againFirst.get('D:/a/a.md')?.content).toBe('甲')
  expect(againSecond.get('D:/b/b.md')?.content).toBe('乙')
  expect(reads).toEqual(['D:/a/a.md', 'D:/b/b.md'])
})

test('多文件夹缓存下文件变化只重读变化文件', async () => {
  const { folders, reads, index } = setupFolders({
    'D:/a': {
      'a1.md': { content: '甲一', mtimeMs: 1, size: 2 },
      'a2.md': { content: '甲二', mtimeMs: 1, size: 2 },
    },
    'D:/b': {
      'b1.md': { content: '乙一', mtimeMs: 1, size: 2 },
      'b2.md': { content: '乙二', mtimeMs: 1, size: 2 },
    },
  })
  await index.files('D:/a')
  await index.files('D:/b')
  expect(reads).toEqual(['D:/a/a1.md', 'D:/a/a2.md', 'D:/b/b1.md', 'D:/b/b2.md'])
  folders.get('D:/b')!.set('b2.md', { content: '乙二改', mtimeMs: 2, size: 3 })
  const updated = await index.files('D:/b')
  expect(reads).toEqual([
    'D:/a/a1.md',
    'D:/a/a2.md',
    'D:/b/b1.md',
    'D:/b/b2.md',
    'D:/b/b2.md',
  ])
  expect(updated.get('D:/b/b2.md')?.content).toBe('乙二改')
  const stillA = await index.files('D:/a')
  expect(reads).toHaveLength(5)
  expect(stillA.get('D:/a/a1.md')?.content).toBe('甲一')
})

test('clear 清空所有文件夹的缓存', async () => {
  const { reads, index } = setupFolders({
    'D:/a': { 'a.md': { content: '甲', mtimeMs: 1, size: 1 } },
    'D:/b': { 'b.md': { content: '乙', mtimeMs: 1, size: 1 } },
  })
  await index.files('D:/a')
  await index.files('D:/b')
  index.clear()
  await index.files('D:/a')
  await index.files('D:/b')
  expect(reads).toEqual(['D:/a/a.md', 'D:/b/b.md', 'D:/a/a.md', 'D:/b/b.md'])
})
