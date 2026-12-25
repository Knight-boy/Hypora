import { app, ipcMain, protocol } from 'electron'
import { randomBytes } from 'node:crypto'
import { constants as fsConstants, createReadStream } from 'node:fs'
import { access, copyFile, mkdir, readFile, stat, unlink, writeFile } from 'node:fs/promises'
import { dirname, extname, isAbsolute, join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { IPC, type ImageSaveResult } from '../shared/ipc'
import {
  ASSETS_PREFIX,
  PENDING_ASSETS_PREFIX,
  mediaMimeType,
  normalizeImageExtension,
  rewritePendingImageRefs,
} from '../shared/images'
import { imageFileName } from './lib/imageFiles'
import {
  hasDocumentOrVaultRoots,
  isAllowedMediaPath as isAllowedMediaPathInRoots,
  isWithinRoot,
  mediaRootCandidates as mediaRootCandidatesInRoots,
  MediaRootRegistry,
  normalizeAllowedMediaRelativePath,
  type MediaRootView,
} from './lib/mediaRoots'
import {
  getWindowContextByWebContents,
  onWindowContextDispose,
  type WindowContext,
} from './windowState'

const SCHEME = 'hypora-file'

const mediaRoots = new MediaRootRegistry()
// 记录当前根目录状态属于哪些窗口上下文，避免 webContents id 复用或重复注册 disposer。
const mediaRootContexts = new Map<number, WindowContext>()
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

function ensureMediaRootContext(context: WindowContext): boolean {
  const existing = mediaRootContexts.get(context.id)
  if (existing === context) return true
  if (existing !== undefined) {
    mediaRootContexts.delete(context.id)
    mediaRoots.removeWindow(context.id)
  }
  mediaRootContexts.set(context.id, context)
  mediaRoots.setDocumentDirectory(context.id, null)
  mediaRoots.setVaultDirectory(context.id, null)
  onWindowContextDispose(context, () => {
    if (mediaRootContexts.get(context.id) !== context) return
    mediaRootContexts.delete(context.id)
    mediaRoots.removeWindow(context.id)
  })
  // 上下文在调用时已经销毁的情况下 disposer 会同步执行。
  return mediaRootContexts.get(context.id) === context
}

function currentMediaRootView(): MediaRootView {
  return mediaRoots.view(pendingAssetsDir())
}

function isAllowedMediaPath(candidate: string): boolean {
  return isAllowedMediaPathInRoots(candidate, currentMediaRootView())
}

// 由主进程根据已成功的文档读写更新该窗口允许读取的目录，渲染进程无法指定。
export function noteDocumentRoot(context: WindowContext, filePath: string): void {
  if (!ensureMediaRootContext(context)) return
  mediaRoots.setDocumentDirectory(context.id, dirname(resolve(filePath)))
  context.activeDocumentPath = filePath
}

// 渲染进程在标签激活时通知该窗口当前文档路径，决定新图片写入哪个 assets 目录。
export function setActiveDocument(context: WindowContext, filePath: string | null): void {
  if (!ensureMediaRootContext(context)) return
  mediaRoots.setDocumentDirectory(context.id, filePath === null ? null : dirname(resolve(filePath)))
  context.activeDocumentPath = filePath
}

// 只清空指定窗口的当前文档路径，不影响其他窗口或该窗口已打开的文件夹。
export function clearDocumentRoot(context: WindowContext): void {
  if (mediaRootContexts.get(context.id) === context) {
    mediaRoots.setDocumentDirectory(context.id, null)
  }
  context.activeDocumentPath = null
}

export function noteVaultRoot(context: WindowContext, folderPath: string | null): void {
  if (folderPath === null) {
    if (mediaRootContexts.get(context.id) === context) {
      mediaRoots.setVaultDirectory(context.id, null)
    }
    return
  }
  if (!ensureMediaRootContext(context)) return
  mediaRoots.setVaultDirectory(context.id, resolve(folderPath))
}

function documentDirectoryFor(context: WindowContext): string | null {
  if (mediaRootContexts.get(context.id) !== context) return null
  return mediaRoots.documentDirectory(context.id)
}

export function registerImageScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: SCHEME,
      privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
    },
  ])
}

function toBytes(data: unknown): Buffer | null {
  if (data instanceof ArrayBuffer) return Buffer.from(data)
  if (ArrayBuffer.isView(data)) return Buffer.from(data.buffer, data.byteOffset, data.byteLength)
  return null
}

async function writeImageBytes(
  context: WindowContext,
  bytes: Buffer,
  extension: string,
): Promise<ImageSaveResult> {
  const normalized = normalizeImageExtension(extension)
  if (normalized === null) return { ok: false, message: '不支持的图片格式' }
  if (bytes.length === 0) return { ok: false, message: '图片内容为空' }

  const documentDirectory = documentDirectoryFor(context)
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

const PROTOCOL_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Range',
  'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges',
}

function protocolError(status: number): Response {
  return new Response(null, { status, headers: PROTOCOL_HEADERS })
}

function parseRangeHeader(header: string, size: number): { start: number; end: number } | 'unsatisfiable' | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (match === null) return null
  const startText = match[1] ?? ''
  const endText = match[2] ?? ''
  if (startText === '' && endText === '') return null
  if (size === 0) return 'unsatisfiable'
  if (startText === '') {
    const suffix = Number(endText)
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return 'unsatisfiable'
    return { start: Math.max(0, size - suffix), end: size - 1 }
  }
  const start = Number(startText)
  if (!Number.isSafeInteger(start) || start < 0 || start >= size) return 'unsatisfiable'
  const end = endText === '' ? size - 1 : Math.min(Number(endText), size - 1)
  if (!Number.isSafeInteger(end) || end < start) return 'unsatisfiable'
  return { start, end }
}

async function mediaFileResponse(filePath: string, request: Request): Promise<Response> {
  const target = resolve(filePath)
  const fileStat = await stat(target)
  if (!fileStat.isFile()) throw new Error('not a file')
  const size = fileStat.size
  const rangeHeader = request.headers.get('range')
  const range = rangeHeader === null ? null : parseRangeHeader(rangeHeader, size)
  if (range === 'unsatisfiable') {
    return new Response(null, {
      status: 416,
      headers: { ...PROTOCOL_HEADERS, 'Content-Range': `bytes */${size}`, 'Accept-Ranges': 'bytes' },
    })
  }
  const start = range === null ? 0 : range.start
  const end = range === null ? size - 1 : range.end
  const status = range === null ? 200 : 206
  const headers: Record<string, string> = {
    ...PROTOCOL_HEADERS,
    'Content-Type': mediaMimeType(extname(target)),
    'Accept-Ranges': 'bytes',
    'Content-Length': String(range === null ? size : end - start + 1),
  }
  if (range !== null) headers['Content-Range'] = `bytes ${start}-${end}/${size}`
  if (request.method === 'HEAD' || size === 0) return new Response(null, { status, headers })
  const stream = createReadStream(target, { start, end })
  const body = Readable.toWeb(stream) as unknown as ConstructorParameters<typeof Response>[0]
  return new Response(body, { status, headers })
}

function requestedBase(url: URL): string | null {
  const baseParam = url.searchParams.get('base')
  return baseParam !== null && baseParam.length > 0 && isAbsolute(baseParam) ? baseParam : null
}

async function findMediaInRoots(
  base: string | null,
  relativePath: string,
  request: Request,
  view: MediaRootView,
): Promise<Response | null> {
  for (const root of mediaRootCandidatesInRoots(base, view)) {
    const candidate = resolve(root, relativePath)
    if (!isWithinRoot(root, candidate)) continue
    try {
      return await mediaFileResponse(candidate, request)
    } catch {
      // 当前目录没有文件时继续尝试上一级目录。
    }
  }
  return null
}

// 根相对引用（如 /assets/x.png）从文档或活跃窗口根目录开始逐级向上查找，兼容博客等仓库根目录存放 assets 的结构。
async function handleRootRelativeMediaRequest(url: URL, decoded: string, request: Request): Promise<Response> {
  const view = currentMediaRootView()
  if (!hasDocumentOrVaultRoots(view)) return protocolError(403)
  const relativePath = normalizeAllowedMediaRelativePath(decoded)
  if (relativePath === null) return protocolError(403)
  const response = await findMediaInRoots(requestedBase(url), relativePath, request, view)
  return response ?? protocolError(404)
}

async function handleLocalMediaRequest(url: URL, decoded: string, request: Request): Promise<Response> {
  if (decoded === '' || !isAllowedMediaPath(decoded)) return protocolError(403)
  try {
    return await mediaFileResponse(decoded, request)
  } catch {
    // 文档相对路径在文档目录中不存在时，按去掉开头 ./、../ 后的路径在上级目录中回退查找。
  }
  const fallbackParam = url.searchParams.get('fallback')
  if (fallbackParam === null || fallbackParam.length === 0) return protocolError(404)
  const view = currentMediaRootView()
  if (!hasDocumentOrVaultRoots(view)) return protocolError(404)
  const relativePath = normalizeAllowedMediaRelativePath(fallbackParam)
  if (relativePath === null) return protocolError(404)
  const response = await findMediaInRoots(requestedBase(url), relativePath, request, view)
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
  if (url.hostname === 'local-root') return handleRootRelativeMediaRequest(url, decoded, request)
  return handleLocalMediaRequest(url, decoded, request)
}

export function registerImageIpc(): void {
  pendingDirectory = getPendingAssetsDir()

  protocol.handle(SCHEME, handleProtocolRequest)

  ipcMain.handle(IPC.saveImage, async (event, payload: unknown): Promise<ImageSaveResult> => {
    const context = getWindowContextByWebContents(event.sender)
    if (context === null) return { ok: false, message: '窗口不可用' }
    if (typeof payload !== 'object' || payload === null) {
      return { ok: false, message: '无效的图片参数' }
    }
    const { data, extension } = payload as Record<string, unknown>
    if (typeof extension !== 'string') return { ok: false, message: '缺少图片扩展名' }
    const bytes = toBytes(data)
    if (bytes === null) return { ok: false, message: '无效的图片数据' }
    return writeImageBytes(context, bytes, extension)
  })

  ipcMain.handle(IPC.importImage, async (event, payload: unknown): Promise<ImageSaveResult> => {
    const context = getWindowContextByWebContents(event.sender)
    if (context === null) return { ok: false, message: '窗口不可用' }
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
      return writeImageBytes(context, bytes, extension)
    } catch (error) {
      return { ok: false, message: errorMessage(error) }
    }
  })

  ipcMain.handle(IPC.clearCurrentDocument, async (event): Promise<void> => {
    const context = getWindowContextByWebContents(event.sender)
    if (context === null) return
    clearDocumentRoot(context)
  })
}
