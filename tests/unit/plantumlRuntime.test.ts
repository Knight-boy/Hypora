import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, expect, test } from 'vitest'
import {
  PLANTUML_VERSION,
  isAsciiPath,
  plantUmlCacheRoot,
  readRuntimeManifest,
  resolvePlantUmlRuntime,
  verifyRuntimeDir,
  type PlantUmlRuntimeFile,
  type PlantUmlRuntimeManifest,
} from '../../src/main/lib/plantumlRuntime'

const tempDirs: string[] = []

async function makeBase(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'hypora-plantuml-runtime-'))
  tempDirs.push(dir)
  return dir
}

function sha256(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex')
}

async function writeFakeRuntime(
  dir: string,
  contents: Record<string, string | Buffer> = { 'plantuml.exe': 'fake-exe', 'awt.dll': 'fake-awt' },
): Promise<PlantUmlRuntimeManifest> {
  await mkdir(dir, { recursive: true })
  const files: PlantUmlRuntimeFile[] = []
  for (const [relativePath, content] of Object.entries(contents)) {
    const data = typeof content === 'string' ? Buffer.from(content, 'utf8') : content
    const target = join(dir, ...relativePath.split('/'))
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, data)
    files.push({ path: relativePath, size: data.length, sha256: sha256(data) })
  }
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  const manifest: PlantUmlRuntimeManifest = { version: PLANTUML_VERSION, files }
  await writeFile(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2))
  return manifest
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

test('isAsciiPath 判断路径是否仅含 ASCII 字符', () => {
  expect(isAsciiPath('C:/Users/胡先生/AppData')).toBe(false)
  expect(isAsciiPath('C:/ProgramData/Hypora')).toBe(true)
})

test('verifyRuntimeDir 校验完整运行时并拒绝截断、哈希变化与缺少文件', async () => {
  const base = await makeBase()
  const runtime = join(base, 'runtime')
  const manifest = await writeFakeRuntime(runtime)

  expect(await readRuntimeManifest(runtime)).toEqual(manifest)
  expect(await verifyRuntimeDir(runtime, manifest)).toBe(true)

  await writeFile(join(runtime, 'awt.dll'), 'fake')
  expect(await verifyRuntimeDir(runtime, manifest)).toBe(false)

  await writeFile(join(runtime, 'awt.dll'), 'tamper!!')
  expect(await verifyRuntimeDir(runtime, manifest)).toBe(false)

  await writeFile(join(runtime, 'awt.dll'), 'fake-awt')
  expect(await verifyRuntimeDir(runtime, manifest)).toBe(true)
  await rm(join(runtime, 'awt.dll'))
  expect(await verifyRuntimeDir(runtime, manifest)).toBe(false)
})

test('readRuntimeManifest 与 verifyRuntimeDir 拒绝非法 manifest', async () => {
  const base = await makeBase()
  const runtime = join(base, 'runtime')
  const manifest = await writeFakeRuntime(runtime)
  const fakeFile = (path: string): PlantUmlRuntimeFile => ({ path, size: 1, sha256: '0'.repeat(64) })

  const invalidManifests: PlantUmlRuntimeManifest[] = [
    { ...manifest, version: '1.2026.9' },
    { ...manifest, files: [...manifest.files, fakeFile('/abs.dll')] },
    { ...manifest, files: [...manifest.files, fakeFile('C:/abs.dll')] },
    { ...manifest, files: [...manifest.files, fakeFile('../outside.dll')] },
    { ...manifest, files: [...manifest.files, fakeFile('sub/../../outside.dll')] },
    { ...manifest, files: [...manifest.files, fakeFile('sub\\file.dll')] },
    { ...manifest, files: [...manifest.files, manifest.files[0]] },
    { ...manifest, files: [...manifest.files, { ...fakeFile('bad-hash.dll'), sha256: 'xyz' }] },
    { ...manifest, files: [] },
  ]

  for (const invalid of invalidManifests) {
    await writeFile(join(runtime, 'manifest.json'), JSON.stringify(invalid))
    expect(await readRuntimeManifest(runtime)).toBeNull()
    expect(await verifyRuntimeDir(runtime, invalid)).toBe(false)
  }

  await writeFile(join(runtime, 'manifest.json'), '{ not json')
  expect(await readRuntimeManifest(runtime)).toBeNull()

  await rm(join(runtime, 'manifest.json'))
  expect(await readRuntimeManifest(runtime)).toBeNull()
})

test('plantUmlCacheRoot 优先使用覆盖变量并回退到 ProgramData', () => {
  expect(plantUmlCacheRoot({ HYPORA_PLANTUML_CACHE_ROOT: 'C:/tmp/cache' })).toBe('C:/tmp/cache')
  const fallback = plantUmlCacheRoot({})
  expect(fallback.replace(/\\/g, '/')).toBe('C:/ProgramData/Hypora/plantuml')
  expect(plantUmlCacheRoot({ ProgramData: 'D:/Data' }).replace(/\\/g, '/')).toBe('D:/Data/Hypora/plantuml')
})

test('resolvePlantUmlRuntime 对 ASCII 源目录直接返回源目录', async () => {
  const sourceDir = 'C:/ProgramData/Hypora/plantuml/native'
  const result = await resolvePlantUmlRuntime({ sourceDir, cacheRoot: 'C:/ProgramData/Hypora/cache' })
  expect(result).toEqual({ ok: true, dir: sourceDir, exePath: join(sourceDir, 'plantuml.exe') })
})

test('非 ASCII 源目录复制到缓存并按 manifest 校验和重建', async () => {
  const base = await makeBase()
  const source = join(base, '中文', 'native')
  const cacheRoot = join(base, 'cache')
  const manifest = await writeFakeRuntime(source)

  const first = await resolvePlantUmlRuntime({ sourceDir: source, cacheRoot })
  expect(first).toMatchObject({ ok: true })
  if (!first.ok) return
  expect(first.dir).toBe(join(cacheRoot, '1.2026.10', 'native'))
  expect(first.exePath).toBe(join(first.dir, 'plantuml.exe'))
  expect(await readFile(first.exePath, 'utf8')).toBe('fake-exe')
  expect(await readRuntimeManifest(first.dir)).toEqual(manifest)

  const cachedDll = join(first.dir, 'awt.dll')
  const oldTime = new Date('2020-01-01T00:00:00.000Z')
  await utimes(cachedDll, oldTime, oldTime)
  const second = await resolvePlantUmlRuntime({ sourceDir: source, cacheRoot })
  expect(second).toEqual(first)
  expect((await stat(cachedDll)).mtimeMs).toBeLessThan(new Date('2021-01-01T00:00:00.000Z').getTime())

  await writeFile(cachedDll, 'tampered')
  const third = await resolvePlantUmlRuntime({ sourceDir: source, cacheRoot })
  expect(third).toEqual(first)
  expect(await readFile(cachedDll, 'utf8')).toBe('fake-awt')
  expect(await verifyRuntimeDir(first.dir, manifest)).toBe(true)
})

test('并发解析时只有一个实例落盘且临时目录被清理', async () => {
  const base = await makeBase()
  const source = join(base, '中文', 'native')
  const cacheRoot = join(base, 'cache')
  const manifest = await writeFakeRuntime(source)
  const expected = join(cacheRoot, PLANTUML_VERSION, 'native')

  const [first, second] = await Promise.all([
    resolvePlantUmlRuntime({ sourceDir: source, cacheRoot }),
    resolvePlantUmlRuntime({ sourceDir: source, cacheRoot }),
  ])
  expect(first).toMatchObject({ ok: true, dir: expected })
  expect(second).toMatchObject({ ok: true, dir: expected })
  expect(await verifyRuntimeDir(expected, manifest)).toBe(true)
  expect(await readdir(join(cacheRoot, PLANTUML_VERSION))).toEqual(['native'])
})

test('resolvePlantUmlRuntime 缺少或非法 manifest 时返回错误且不写缓存', async () => {
  const base = await makeBase()
  const source = join(base, '中文', 'native')
  const cacheRoot = join(base, 'cache')
  await mkdir(source, { recursive: true })
  await writeFile(join(source, 'plantuml.exe'), 'fake-exe')

  const missing = await resolvePlantUmlRuntime({ sourceDir: source, cacheRoot })
  expect(missing.ok).toBe(false)
  if (!missing.ok) expect(missing.message).toContain('manifest')

  await writeFile(join(source, 'manifest.json'), '{ bad json')
  const malformed = await resolvePlantUmlRuntime({ sourceDir: source, cacheRoot })
  expect(malformed.ok).toBe(false)
  if (!malformed.ok) expect(malformed.message).toContain('manifest')

  const valid = await writeFakeRuntime(source)
  await writeFile(join(source, 'manifest.json'), JSON.stringify({ ...valid, version: '1.2026.9' }))
  const wrongVersion = await resolvePlantUmlRuntime({ sourceDir: source, cacheRoot })
  expect(wrongVersion.ok).toBe(false)
  if (!wrongVersion.ok) expect(wrongVersion.message).toContain('manifest')

  await writeFile(
    join(source, 'manifest.json'),
    JSON.stringify({
      ...valid,
      files: [...valid.files, { path: '../evil.dll', size: 1, sha256: '0'.repeat(64) }],
    }),
  )
  const traversal = await resolvePlantUmlRuntime({ sourceDir: source, cacheRoot })
  expect(traversal.ok).toBe(false)
  if (!traversal.ok) expect(traversal.message).toContain('manifest')

  await expect(stat(join(cacheRoot, PLANTUML_VERSION, 'native'))).rejects.toMatchObject({ code: 'ENOENT' })
})

test('resolvePlantUmlRuntime 拒绝未列出 plantuml.exe 的 manifest', async () => {
  const base = await makeBase()
  const source = join(base, '中文', 'native')
  const cacheRoot = join(base, 'cache')
  await writeFakeRuntime(source, { 'awt.dll': 'fake-awt' })

  const result = await resolvePlantUmlRuntime({ sourceDir: source, cacheRoot })
  expect(result.ok).toBe(false)
  if (!result.ok) expect(result.message).toContain('plantuml.exe')
})

test('resolvePlantUmlRuntime 在源运行时被篡改时返回校验失败错误', async () => {
  const base = await makeBase()
  const source = join(base, '中文', 'native')
  const cacheRoot = join(base, 'cache')
  await writeFakeRuntime(source)
  await writeFile(join(source, 'plantuml.exe'), 'tampered-exe')

  const result = await resolvePlantUmlRuntime({ sourceDir: source, cacheRoot })
  expect(result.ok).toBe(false)
  if (!result.ok) expect(result.message).toContain('校验失败')
})

test('cacheRoot 指向普通文件时返回复制失败错误', async () => {
  const base = await makeBase()
  const source = join(base, '中文', 'native')
  const cacheRoot = join(base, 'cache-file')
  await writeFakeRuntime(source)
  await writeFile(cacheRoot, 'not a directory')

  const result = await resolvePlantUmlRuntime({ sourceDir: source, cacheRoot })
  expect(result.ok).toBe(false)
  if (!result.ok) {
    expect(result.message).toContain('复制')
    expect(result.message).toContain('失败')
  }
})
