import { app, ipcMain, protocol } from 'electron'
import { randomBytes } from 'node:crypto'
import { constants as fsConstants } from 'node:fs'
import { access, copyFile, mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { dirname, extname, isAbsolute, join, relative, resolve } from 'node:path'
import { IPC, type ImageSaveResult } from '../shared/ipc'
import {
  ASSETS_PREFIX,
  PENDING_ASSETS_PREFIX,
  imageMimeType,
  normalizeImageExtension,
  normalizeRootRelativeImagePath,
  rewritePendingImageRefs,
} from '../shared/images'
import { imageFileName } from './lib/imageFiles'

const SCHEME = 'hypora-file'

let documentDirectory: string | null = null
let vaultDirectory: string | null = null
let pendingDirectory: string | null = null

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function getPendingAssetsDir(): string {
  return resolve(join(app.getPath('userData'), 'pending-assets'))
}

function pendingAssetsDir(): string {
  if (pendingDirectory === null) pendingDirectory = getPendingAssetsDir()
  return pendingDirectory
}

function isWithinRoot(root: string, candidate: string): boolean {
  const rel = relative(root, candidate)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

function isAllowedImagePath(candidate: string): boolean {
  const resolved = resolve(candidate)
  const roots = [documentDirectory, vaultDirectory, pendingAssetsDir()]
  if (roots.some((root) => root !== null && isWithinRoot(root, resolved))) return true
  // 文档中的相对路径可以用 ../ 指向文档目录之外；只放行图片扩展名，避免把协议变成任意文件读取接口。
  return documentDirectory !== null && normalizeImageExtension(extname(resolved)) !== null
}

// 由主进程根据已成功的文档读写更新允许读取的目录，渲染进程无法指定。
export function noteDocumentRoot(filePath: string): void {
  documentDirectory = dirname(resolve(filePath))
}

// 渲染进程在标签激活时通知当前文档路径，决定新图片写入哪个 assets 目录。
export function setActiveDocument(filePath: string | null): void {
  documentDirectory = filePath === null ? null : dirname(resolve(filePath))
}

export function noteVaultRoot(folderPath: string): void {
  vaultDirectory = resolve(folderPath)
}

export function registerImageScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: SCHEME,
      privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
    },
  ])
}

function toBytes(data: unknown): Buffer | null {
  if (data instanceof ArrayBuffer) return Buffer.from(data)
  if (ArrayBuffer.isView(data)) return Buffer.from(data.buffer, data.byteOffset, data.byteLength)
  return null
}

async function writeImageBytes(bytes: Buffer, extension: string): Promise<ImageSaveResult> {
  const normalized = normalizeImageExtension(extension)
  if (normalized === null) return { ok: false, message: '不支持的图片格式' }
  if (bytes.length === 0) return { ok: false, message: '图片内容为空' }

  let targetDirectory: string
  let relativePrefix: string
  if (documentDirectory === null) {
    targetDirectory = pendingAssetsDir()
    relativePrefix = PENDING_ASSETS_PREFIX
  } else {
    targetDirectory = join(documentDirectory, 'assets')
    relativePrefix = ASSETS_PREFIX
  }
  try {
    await mkdir(targetDirectory, { recursive: true })
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const fileName = imageFileName(normalized, new Date(), randomBytes(4).toString('hex'))
      const targetPath = join(targetDirectory, fileName)
      try {
        await writeFile(targetPath, bytes, { flag: 'wx' })
        return { ok: true, relativePath: `${relativePrefix}${fileName}` }
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      }
    }
    return { ok: false, message: '无法生成唯一的图片文件名' }
  } catch (error) {
    return { ok: false, message: errorMessage(error) }
  }
}

type PreparedImageWrite =
  | {
      ok: true
      content: string
      commit: () => Promise<void>
      rollback: () => Promise<void>
    }
  | { ok: false; message: string }

const noop = async (): Promise<void> => undefined

// 首次保存文档时，把 Markdown 中引用的待处理图片复制到文档的 assets/，写入成功后清理待处理文件。
export async function prepareImagesForDocumentWrite(filePath: string, content: string): Promise<PreparedImageWrite> {
  const initial = rewritePendingImageRefs(content)
  if (initial.files.length === 0) return { ok: true, content, commit: noop, rollback: noop }

  const pendingDir = pendingAssetsDir()
  const movable: string[] = []
  for (const fileName of initial.files) {
    try {
      await access(join(pendingDir, fileName))
      movable.push(fileName)
    } catch {
      // 文件已不在待处理目录（例如手工写入的引用），保留原引用。
    }
  }
  if (movable.length === 0) return { ok: true, content, commit: noop, rollback: noop }

  const rewritten = rewritePendingImageRefs(content, new Set(movable))
  const assetsDir = join(dirname(resolve(filePath)), 'assets')
  const copied: Array<{ source: string; destination: string }> = []
  try {
    await mkdir(assetsDir, { recursive: true })
    for (const fileName of rewritten.files) {
      const source = join(pendingDir, fileName)
      const destination = join(assetsDir, fileName)
      await copyFile(source, destination, fsConstants.COPYFILE_EXCL)
      copied.push({ source, destination })
    }
  } catch (error) {
    await Promise.all(copied.map((copy) => unlink(copy.destination).catch(() => undefined)))
    return { ok: false, message: errorMessage(error) }
  }

  let settled = false
  return {
    ok: true,
    content: rewritten.markdown,
    commit: async () => {
      if (settled) return
      settled = true
      await Promise.all(
        copied.map((copy) =>
          unlink(copy.source).catch((error) => {
            console.error('[Hypora] 清理待处理图片失败', error)
          }),
        ),
      )
    },
    rollback: async () => {
      if (settled) return
      settled = true
      await Promise.all(copied.map((copy) => unlink(copy.destination).catch(() => undefined)))
    },
  }
}

const PROTOCOL_HEADERS = { 'Access-Control-Allow-Origin': '*' }

function protocolError(status: number): Response {
  return new Response(null, { status, headers: PROTOCOL_HEADERS })
}

function imageRootCandidates(base: string | null): string[] {
  const roots: string[] = []
  const addChain = (start: string | null): void => {
    if (start === null || start === '') return
    let current = resolve(start)
    while (true) {
      const key = current.toLowerCase()
      if (!roots.some((root) => root.toLowerCase() === key)) roots.push(current)
      const parent = dirname(current)
      if (parent === current) break
      current = parent
    }
  }
  addChain(base)
  addChain(documentDirectory)
  addChain(vaultDirectory)
  return roots
}

async function imageFileResponse(filePath: string): Promise<Response> {
  const data = await readFile(resolve(filePath))
  return new Response(data, {
    status: 200,
    headers: { ...PROTOCOL_HEADERS, 'content-type': imageMimeType(extname(filePath)) },
  })
}

function requestedBase(url: URL): string | null {
  const baseParam = url.searchParams.get('base')
  return baseParam !== null && baseParam.length > 0 && isAbsolute(baseParam) ? baseParam : null
}

async function findImageInRoots(base: string | null, relativePath: string): Promise<Response | null> {
  for (const root of imageRootCandidates(base)) {
    const candidate = resolve(root, relativePath)
    if (!isWithinRoot(root, candidate)) continue
    try {
      return await imageFileResponse(candidate)
    } catch {
      // 当前目录没有文件时继续尝试上一级目录。
    }
  }
  return null
}

// 根相对引用（如 /assets/x.png）从文档目录开始逐级向上查找，兼容博客等仓库根目录存放 assets 的结构。
async function handleRootRelativeImageRequest(url: URL, decoded: string): Promise<Response> {
  if (documentDirectory === null && vaultDirectory === null) return protocolError(403)
  const relativePath = normalizeRootRelativeImagePath(decoded)
  if (relativePath === null || normalizeImageExtension(extname(relativePath)) === null) return protocolError(403)
  const response = await findImageInRoots(requestedBase(url), relativePath)
  return response ?? protocolError(404)
}

async function handleLocalImageRequest(url: URL, decoded: string): Promise<Response> {
  if (decoded === '' || !isAllowedImagePath(decoded)) return protocolError(403)
  try {
    return await imageFileResponse(decoded)
  } catch {
    // 文档相对路径在文档目录中不存在时，按去掉开头 ./、../ 后的路径在上级目录中回退查找。
  }
  const fallbackParam = url.searchParams.get('fallback')
  if (fallbackParam === null || fallbackParam.length === 0) return protocolError(404)
  if (documentDirectory === null && vaultDirectory === null) return protocolError(404)
  const relativePath = normalizeRootRelativeImagePath(fallbackParam)
  if (relativePath === null || normalizeImageExtension(extname(relativePath)) === null) return protocolError(404)
  const response = await findImageInRoots(requestedBase(url), relativePath)
  return response ?? protocolError(404)
}

async function handleProtocolRequest(request: Request): Promise<Response> {
  let url: URL
  let decoded: string
  try {
    url = new URL(request.url)
    if (url.hostname !== 'local' && url.hostname !== 'local-root') return protocolError(403)
    const pathname = url.pathname
    const withoutLeadingSlash = pathname.startsWith('/') ? pathname.slice(1) : pathname
    decoded = decodeURIComponent(withoutLeadingSlash)
  } catch {
    return protocolError(403)
  }
  if (url.hostname === 'local-root') return handleRootRelativeImageRequest(url, decoded)
  return handleLocalImageRequest(url, decoded)
}

export function registerImageIpc(): void {
  pendingDirectory = getPendingAssetsDir()

  protocol.handle(SCHEME, handleProtocolRequest)

  ipcMain.handle(IPC.saveImage, async (_event, payload: unknown): Promise<ImageSaveResult> => {
    if (typeof payload !== 'object' || payload === null) {
      return { ok: false, message: '无效的图片参数' }
    }
    const { data, extension } = payload as Record<string, unknown>
    if (typeof extension !== 'string') return { ok: false, message: '缺少图片扩展名' }
    const bytes = toBytes(data)
    if (bytes === null) return { ok: false, message: '无效的图片数据' }
    return writeImageBytes(bytes, extension)
  })

  ipcMain.handle(IPC.importImage, async (_event, payload: unknown): Promise<ImageSaveResult> => {
    if (typeof payload !== 'object' || payload === null) {
      return { ok: false, message: '无效的图片参数' }
    }
    const { filePath } = payload as Record<string, unknown>
    if (typeof filePath !== 'string' || filePath.length === 0) {
      return { ok: false, message: '无效的图片路径' }
    }
    const extension = normalizeImageExtension(extname(filePath))
    if (extension === null) return { ok: false, message: '不是支持的图片文件' }
    try {
      const bytes = await readFile(filePath)
      return writeImageBytes(bytes, extension)
    } catch (error) {
      return { ok: false, message: errorMessage(error) }
    }
  })

  ipcMain.handle(IPC.clearCurrentDocument, async (): Promise<void> => {
    documentDirectory = null
  })
}
