import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { createReadStream, createWriteStream } from 'node:fs'
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const VERSION = '1.2026.10'
const ZIP_NAME = `native-plantuml-windows-amd64-${VERSION}.zip`
const DEFAULT_ZIP_URL = `https://github.com/plantuml/plantuml/releases/download/v${VERSION}/${ZIP_NAME}`
const DEFAULT_LICENSE_URL = `https://raw.githubusercontent.com/plantuml/plantuml/v${VERSION}/LICENSE`
const ZIP_URL = process.env.HYPORA_PLANTUML_ZIP_URL?.trim() || DEFAULT_ZIP_URL
const LICENSE_URL = process.env.HYPORA_PLANTUML_LICENSE_URL?.trim() || DEFAULT_LICENSE_URL
const ZIP_SHA256 = '15cbbed35cbc7a35a22090168b0b346ee3babd290dc23b6e51b291cc9554d709'

const CACHE_DIR = join(ROOT_DIR, '.cache', 'plantuml')
const CACHED_ZIP = join(CACHE_DIR, ZIP_NAME)
const CACHED_LICENSE = join(CACHE_DIR, `PlantUML-LICENSE-${VERSION}.txt`)
const RUNTIME_ROOT = join(ROOT_DIR, 'resources', 'plantuml')
const RUNTIME_DIR = join(RUNTIME_ROOT, 'native')
const LICENSE_DIR = join(ROOT_DIR, 'resources', 'licenses')
const LICENSE_TARGET = join(LICENSE_DIR, 'PlantUML-GPL-3.0.txt')

const RETRY_DELAYS_MS = [500, 1000, 2000]
const TRANSIENT_RENAME_CODES = new Set(['EPERM', 'EACCES', 'EBUSY'])

function sleep(ms) {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms))
}

function describeError(error) {
  if (error instanceof Error) {
    const code = error.code
    return typeof code === 'string' && !error.message.includes(code) ? `${code}: ${error.message}` : error.message
  }
  return String(error)
}

async function pathIsFile(targetPath) {
  try {
    return (await lstat(targetPath)).isFile()
  } catch {
    return false
  }
}

async function sha256File(filePath) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(filePath)) hash.update(chunk)
  return hash.digest('hex')
}

async function renameWithRetry(from, to) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await rename(from, to)
      return
    } catch (error) {
      if (!TRANSIENT_RENAME_CODES.has(error?.code) || attempt >= 4) throw error
      await sleep(25 * 2 ** attempt)
    }
  }
}

async function withRetries(label, action) {
  let lastError = null
  for (let attempt = 1; attempt <= RETRY_DELAYS_MS.length + 1; attempt += 1) {
    try {
      return await action(attempt)
    } catch (error) {
      lastError = error
      if (attempt > RETRY_DELAYS_MS.length) break
      const delay = RETRY_DELAYS_MS[attempt - 1]
      console.warn(`[prepare:plantuml] ${label}失败（${describeError(error)}），${delay}ms 后重试…`)
      await sleep(delay)
    }
  }
  throw new Error(`${label}失败：${describeError(lastError)}`)
}

async function downloadToFile(url, destinationPath, timeoutMs = 120_000) {
  const response = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(timeoutMs) })
  if (!response.ok || response.body === null) {
    await response.body?.cancel().catch(() => undefined)
    throw new Error(`HTTP ${response.status} ${response.statusText}`)
  }
  await pipeline(Readable.fromWeb(response.body), createWriteStream(destinationPath))
}

function isSafeManifestPath(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 4096) return false
  if (value.startsWith('/') || value.endsWith('/')) return false
  if (value.includes('\\') || value.includes(':') || value.includes('\0')) return false
  return value.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..')
}

async function isPreparedRuntime() {
  try {
    const raw = await readFile(join(RUNTIME_DIR, 'manifest.json'), 'utf8')
    const manifest = JSON.parse(raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw)
    if (manifest?.version !== VERSION || !Array.isArray(manifest.files) || manifest.files.length === 0) {
      return false
    }
    let hasExe = false
    for (const file of manifest.files) {
      if (typeof file?.path !== 'string' || !isSafeManifestPath(file.path)) return false
      if (typeof file?.size !== 'number' || !Number.isSafeInteger(file.size) || file.size < 0) return false
      if (file.path.toLowerCase() === 'plantuml.exe') hasExe = true
      const stats = await lstat(join(RUNTIME_DIR, ...file.path.split('/')))
      if (stats.isSymbolicLink() || !stats.isFile() || stats.size !== file.size) return false
    }
    return hasExe
  } catch {
    return false
  }
}

async function ensureCachedZip() {
  if (await pathIsFile(CACHED_ZIP)) {
    if ((await sha256File(CACHED_ZIP)) === ZIP_SHA256) {
      console.log(`[prepare:plantuml] 复用已校验的缓存 ${relative(ROOT_DIR, CACHED_ZIP)}。`)
      return CACHED_ZIP
    }
    console.warn('[prepare:plantuml] 缓存压缩包 SHA256 不匹配，删除后重新下载。')
    await rm(CACHED_ZIP, { force: true })
  }

  await mkdir(CACHE_DIR, { recursive: true })
  await withRetries('下载 PlantUML 运行时', async (attempt) => {
    const tempPath = `${CACHED_ZIP}.${process.pid}.${attempt}.tmp`
    try {
      console.log(`[prepare:plantuml] 下载 ${ZIP_URL}（第 ${attempt} 次）…`)
      await downloadToFile(ZIP_URL, tempPath)
      const digest = await sha256File(tempPath)
      if (digest !== ZIP_SHA256) {
        throw new Error(`SHA256 不匹配（期望 ${ZIP_SHA256}，实际 ${digest}）`)
      }
      await renameWithRetry(tempPath, CACHED_ZIP)
    } finally {
      await rm(tempPath, { force: true }).catch(() => undefined)
    }
  })
  return CACHED_ZIP
}

function spawnResult(command, args, options = {}) {
  return spawnSync(command, args, { encoding: 'utf8', windowsHide: true, ...options })
}

function spawnFailure(result, command) {
  if (result.error) return `${command} 无法启动：${result.error.message}`
  const output = `${result.stderr ?? ''}${result.stdout ?? ''}`.trim()
  return `${command} 退出码 ${String(result.status)}${output ? `：${output}` : ''}`
}

async function extractZip(zipPath, destinationDir) {
  const tarResult = spawnResult('tar.exe', ['-xf', zipPath, '-C', destinationDir])
  if (!tarResult.error && tarResult.status === 0) return

  // tar.exe 不可用或失败时回退到 Windows 自带的 Expand-Archive；通过环境变量传路径，避免中文路径转义问题。
  const psCommand =
    'Expand-Archive -LiteralPath $env:HYPORA_PLANTUML_EXTRACT_ZIP -DestinationPath $env:HYPORA_PLANTUML_EXTRACT_DEST -Force'
  const psResult = spawnResult(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psCommand],
    {
      env: {
        ...process.env,
        HYPORA_PLANTUML_EXTRACT_ZIP: zipPath,
        HYPORA_PLANTUML_EXTRACT_DEST: destinationDir,
      },
    },
  )
  if (!psResult.error && psResult.status === 0) return

  throw new Error(
    `解压 PlantUML 运行时失败：tar.exe（${spawnFailure(tarResult, 'tar.exe')}）；PowerShell（${spawnFailure(psResult, 'powershell.exe')}）`,
  )
}

async function collectRuntimeFiles(baseDir, currentDir = baseDir, files = []) {
  const entries = await readdir(currentDir, { withFileTypes: true })
  for (const entry of entries) {
    const fullPath = join(currentDir, entry.name)
    if (entry.isDirectory()) {
      await collectRuntimeFiles(baseDir, fullPath, files)
      continue
    }
    if (!entry.isFile()) {
      throw new Error(`运行时目录包含不支持的文件类型：${fullPath}`)
    }
    const relativePath = relative(baseDir, fullPath).split(sep).join('/')
    if (relativePath === 'manifest.json') continue
    const stats = await stat(fullPath)
    files.push({ path: relativePath, size: stats.size, sha256: await sha256File(fullPath) })
  }
  return files
}

async function generateManifest(runtimeDir) {
  const files = await collectRuntimeFiles(runtimeDir)
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  if (!files.some((file) => file.path.toLowerCase() === 'plantuml.exe')) {
    throw new Error('解压后的运行时目录中缺少 plantuml.exe')
  }
  const manifest = { version: VERSION, files }
  await writeFile(join(runtimeDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
  return manifest
}

async function replaceRuntimeDir(stagingDir, targetDir) {
  await mkdir(dirname(targetDir), { recursive: true })
  const asidePath = join(CACHE_DIR, `old-native-${process.pid}-${Date.now()}`)
  let aside = null
  try {
    await renameWithRetry(targetDir, asidePath)
    aside = asidePath
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
  }
  try {
    await renameWithRetry(stagingDir, targetDir)
  } catch (error) {
    if (aside !== null) await renameWithRetry(aside, targetDir).catch(() => undefined)
    throw error
  }
  if (aside !== null) await rm(aside, { recursive: true, force: true }).catch(() => undefined)
}

async function prepareRuntime() {
  if (await isPreparedRuntime()) {
    console.log(`[prepare:plantuml] 运行时 ${VERSION} 已就绪，跳过下载与解压。`)
    return
  }

  const zipPath = await ensureCachedZip()
  await mkdir(CACHE_DIR, { recursive: true })
  await mkdir(RUNTIME_ROOT, { recursive: true })
  const stagingDir = await mkdtemp(join(CACHE_DIR, 'staging-'))
  try {
    await extractZip(zipPath, stagingDir)
    if (!(await pathIsFile(join(stagingDir, 'plantuml.exe')))) {
      throw new Error('解压后的运行时目录中缺少 plantuml.exe')
    }
    const manifest = await generateManifest(stagingDir)
    await replaceRuntimeDir(stagingDir, RUNTIME_DIR)
    console.log(`[prepare:plantuml] 已准备 PlantUML ${VERSION} 运行时（${manifest.files.length} 个文件）。`)
  } finally {
    await rm(stagingDir, { recursive: true, force: true }).catch(() => undefined)
  }
}

function looksLikeGpl(text) {
  return (
    text.length > 10_000 &&
    text.includes('GNU GENERAL PUBLIC LICENSE') &&
    text.includes('Version 3') &&
    text.includes('TERMS AND CONDITIONS')
  )
}

async function ensureLicense() {
  if (await pathIsFile(LICENSE_TARGET)) {
    const existing = await readFile(LICENSE_TARGET, 'utf8')
    if (looksLikeGpl(existing)) return
  }

  let licenseText = null
  if (await pathIsFile(CACHED_LICENSE)) {
    const cached = await readFile(CACHED_LICENSE, 'utf8')
    if (looksLikeGpl(cached)) licenseText = cached
    else await rm(CACHED_LICENSE, { force: true })
  }

  if (licenseText === null) {
    await mkdir(CACHE_DIR, { recursive: true })
    await withRetries('下载 PlantUML 许可证', async (attempt) => {
      const tempPath = `${CACHED_LICENSE}.${process.pid}.${attempt}.tmp`
      try {
        console.log(`[prepare:plantuml] 下载 ${LICENSE_URL}（第 ${attempt} 次）…`)
        await downloadToFile(LICENSE_URL, tempPath, 60_000)
        const downloaded = await readFile(tempPath, 'utf8')
        if (!looksLikeGpl(downloaded)) throw new Error('下载内容不是预期的 GPL-3.0 许可证文本')
        await renameWithRetry(tempPath, CACHED_LICENSE)
      } finally {
        await rm(tempPath, { force: true }).catch(() => undefined)
      }
    })
    licenseText = await readFile(CACHED_LICENSE, 'utf8')
  }

  await mkdir(LICENSE_DIR, { recursive: true })
  const tempTarget = `${LICENSE_TARGET}.${process.pid}.tmp`
  try {
    await writeFile(tempTarget, licenseText, 'utf8')
    await renameWithRetry(tempTarget, LICENSE_TARGET)
  } finally {
    await rm(tempTarget, { force: true }).catch(() => undefined)
  }
  console.log('[prepare:plantuml] 已写入 resources/licenses/PlantUML-GPL-3.0.txt。')
}

async function main() {
  await prepareRuntime()
  await ensureLicense()
}

main().catch((error) => {
  console.error(`[prepare:plantuml] ${describeError(error)}`)
  process.exitCode = 1
})
