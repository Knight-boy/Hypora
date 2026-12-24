import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { copyFile, lstat, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { renameWithRetry } from './renameWithRetry'

export const PLANTUML_VERSION = '1.2026.10'

export type PlantUmlRuntimeFile = { path: string; size: number; sha256: string }

export type PlantUmlRuntimeManifest = { version: string; files: PlantUmlRuntimeFile[] }

export type PlantUmlRuntimeResolution = { ok: true; dir: string; exePath: string } | { ok: false; message: string }

const MANIFEST_FILE = 'manifest.json'
const EXE_NAME = 'plantuml.exe'
const SHA256_PATTERN = /^[0-9a-f]{64}$/i
const ERROR_PREFIX = '无法在中文路径下准备 PlantUML 运行时：'

export function isAsciiPath(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    if (value.charCodeAt(index) > 0x7f) return false
  }
  return true
}

// 只接受规范的相对路径：拒绝绝对路径、盘符、反斜杠、空段、`.`/`..` 以及 Windows 会改写的结尾字符。
function isSafeRelativePath(value: string): boolean {
  if (value.length === 0 || value.length > 4096) return false
  if (value.startsWith('/') || value.endsWith('/')) return false
  if (value.includes('\\') || value.includes(':') || value.includes('\0')) return false
  for (const segment of value.split('/')) {
    if (segment === '' || segment === '.' || segment === '..') return false
    if (segment.endsWith('.') || segment.endsWith(' ')) return false
    if (/[<>"|?*\u0000-\u001f]/.test(segment)) return false
  }
  return true
}

function isValidManifest(value: unknown): value is PlantUmlRuntimeManifest {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const manifest = value as { version?: unknown; files?: unknown }
  if (manifest.version !== PLANTUML_VERSION) return false
  if (!Array.isArray(manifest.files) || manifest.files.length === 0) return false
  const seen = new Set<string>()
  for (const entry of manifest.files) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) return false
    const file = entry as { path?: unknown; size?: unknown; sha256?: unknown }
    if (typeof file.path !== 'string' || !isSafeRelativePath(file.path)) return false
    if (typeof file.size !== 'number' || !Number.isSafeInteger(file.size) || file.size < 0) return false
    if (typeof file.sha256 !== 'string' || !SHA256_PATTERN.test(file.sha256)) return false
    const key = file.path.toLowerCase()
    if (seen.has(key)) return false
    seen.add(key)
  }
  return true
}

function manifestListsExe(manifest: PlantUmlRuntimeManifest): boolean {
  return manifest.files.some((file) => file.path.toLowerCase() === EXE_NAME)
}

export async function readRuntimeManifest(runtimeDir: string): Promise<PlantUmlRuntimeManifest | null> {
  try {
    const raw = await readFile(join(runtimeDir, MANIFEST_FILE), 'utf8')
    const text = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw
    const parsed: unknown = JSON.parse(text)
    if (!isValidManifest(parsed)) return null
    return {
      version: parsed.version,
      files: parsed.files.map((file) => ({
        path: file.path,
        size: file.size,
        sha256: file.sha256.toLowerCase(),
      })),
    }
  } catch {
    return null
  }
}

async function sha256File(filePath: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(filePath)) hash.update(chunk)
  return hash.digest('hex')
}

export async function verifyRuntimeDir(runtimeDir: string, manifest: PlantUmlRuntimeManifest): Promise<boolean> {
  try {
    if (!isValidManifest(manifest)) return false
    for (const file of manifest.files) {
      const filePath = join(runtimeDir, ...file.path.split('/'))
      const stats = await lstat(filePath)
      if (stats.isSymbolicLink() || !stats.isFile() || stats.size !== file.size) return false
      if ((await sha256File(filePath)) !== file.sha256.toLowerCase()) return false
    }
    return true
  } catch {
    return false
  }
}

export function plantUmlCacheRoot(env: NodeJS.ProcessEnv = process.env): string {
  const override = env.HYPORA_PLANTUML_CACHE_ROOT
  if (typeof override === 'string' && override.trim() !== '') return override.trim()
  let programData = ''
  for (const [key, value] of Object.entries(env)) {
    if (key.toLowerCase() === 'programdata' && typeof value === 'string' && value.trim() !== '') {
      programData = value.trim()
      break
    }
  }
  if (programData === '') programData = 'C:\\ProgramData'
  return join(programData, 'Hypora', 'plantuml')
}

function fail(message: string): PlantUmlRuntimeResolution {
  return { ok: false, message: `${ERROR_PREFIX}${message}` }
}

function success(dir: string): PlantUmlRuntimeResolution {
  return { ok: true, dir, exePath: join(dir, EXE_NAME) }
}

function describeError(error: unknown): string {
  if (error instanceof Error) {
    const code = (error as NodeJS.ErrnoException).code
    return code !== undefined && !error.message.includes(code) ? `${code}: ${error.message}` : error.message
  }
  return String(error)
}

async function pathExists(target: string): Promise<boolean> {
  try {
    await lstat(target)
    return true
  } catch {
    return false
  }
}

async function installCacheDir(
  tempDir: string,
  targetDir: string,
  manifest: PlantUmlRuntimeManifest,
): Promise<void> {
  const maxAttempts = 4
  let lastError: unknown = null
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    // 并发实例可能已先完成校验并安装，直接复用即可（临时目录由调用方清理）。
    if (await verifyRuntimeDir(targetDir, manifest)) return
    let aside: string | null = null
    if (await pathExists(targetDir)) {
      const candidate = `${targetDir}.invalid-${process.pid}-${randomUUID()}`
      try {
        await renameWithRetry(targetDir, candidate)
        aside = candidate
      } catch (error) {
        const code = (error as NodeJS.ErrnoException | null)?.code
        if (code !== 'ENOENT') {
          if (await verifyRuntimeDir(targetDir, manifest)) return
          throw error
        }
      }
    }
    try {
      try {
        await renameWithRetry(tempDir, targetDir)
        return
      } catch (error) {
        lastError = error
        if (await verifyRuntimeDir(targetDir, manifest)) return
        if (attempt === maxAttempts - 1) throw error
      }
    } finally {
      if (aside !== null) {
        await rm(aside, { recursive: true, force: true }).catch(() => undefined)
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error('安装缓存运行时失败')
}

export async function resolvePlantUmlRuntime(options: {
  sourceDir: string
  cacheRoot: string
}): Promise<PlantUmlRuntimeResolution> {
  try {
    const { sourceDir, cacheRoot } = options
    // 英文路径可直接运行；中文路径交给 ProgramData 缓存兜底。
    if (isAsciiPath(sourceDir)) return success(sourceDir)

    const manifest = await readRuntimeManifest(sourceDir)
    if (manifest === null) return fail('安装目录中的 manifest.json 缺失或无效')
    if (!manifestListsExe(manifest)) return fail('安装目录中的 manifest.json 未列出 plantuml.exe')
    if (!(await verifyRuntimeDir(sourceDir, manifest))) return fail('安装目录中的运行时文件校验失败')

    const targetDir = join(cacheRoot, PLANTUML_VERSION, 'native')
    if (await verifyRuntimeDir(targetDir, manifest)) return success(targetDir)

    let tempDir: string | null = null
    try {
      const parentDir = dirname(targetDir)
      await mkdir(parentDir, { recursive: true })
      tempDir = await mkdtemp(join(parentDir, 'native-'))
      for (const file of manifest.files) {
        const segments = file.path.split('/')
        const destination = join(tempDir, ...segments)
        await mkdir(dirname(destination), { recursive: true })
        await copyFile(join(sourceDir, ...segments), destination)
      }
      await copyFile(join(sourceDir, MANIFEST_FILE), join(tempDir, MANIFEST_FILE))
      if (!(await verifyRuntimeDir(tempDir, manifest))) return fail('复制后的运行时文件校验失败')
      await installCacheDir(tempDir, targetDir, manifest)
      if (!(await verifyRuntimeDir(targetDir, manifest))) return fail('缓存目录中的运行时文件校验失败')
      return success(targetDir)
    } catch (error) {
      return fail(`复制运行时文件失败（${describeError(error)}）`)
    } finally {
      if (tempDir !== null) {
        await rm(tempDir, { recursive: true, force: true }).catch(() => undefined)
      }
    }
  } catch (error) {
    return fail(describeError(error))
  }
}
