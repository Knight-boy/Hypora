import { app, BrowserWindow, session, type Session } from 'electron'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DOCX_SNAPSHOT_SCALE, type DocxSnapshotNode } from '../../shared/docx'
import { parseImageSize } from './imageSize'
import { injectSnapshotCsp } from './snapshotHtml'

const DEFAULT_TIMEOUT_MS = 10000
const MAX_CAPTURE_PX = 20000
const SNAPSHOT_PARTITION = 'hypora-snapshot'

let snapshotSession: Session | null = null

// 快照页面只允许本地文件与 data URL，杜绝远程请求。
function snapshotSessionInstance(): void {
  if (snapshotSession !== null) return
  const instance = session.fromPartition(SNAPSHOT_PARTITION)
  instance.webRequest.onBeforeRequest((details, callback) => {
    const allowed = details.url.startsWith('file://') || details.url.startsWith('data:')
    callback({ cancel: !allowed })
  })
  snapshotSession = instance
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), timeoutMs)
  })
  try {
    return await Promise.race([promise, timeout])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

function isBlankBitmap(bitmap: Buffer): boolean {
  if (bitmap.length < 4) return true
  for (let offset = 0; offset + 3 < bitmap.length; offset += 4) {
    if (bitmap[offset + 3] === 0) continue
    if (bitmap[offset] < 250 || bitmap[offset + 1] < 250 || bitmap[offset + 2] < 250) return false
  }
  return true
}

async function renderSnapshot(browserWindow: BrowserWindow, tempFile: string): Promise<Buffer> {
  await browserWindow.loadFile(tempFile)
  await browserWindow.webContents.insertCSS(
    `#docx-snapshot { transform: scale(${DOCX_SNAPSHOT_SCALE}); transform-origin: top left; }`,
  )
  const measure = async (): Promise<{ width: number; height: number } | null> => {
    const rect = (await browserWindow.webContents.executeJavaScript(
      '(() => { const r = document.getElementById("docx-snapshot")?.getBoundingClientRect(); return r ? { width: Math.ceil(r.width), height: Math.ceil(r.height) } : null })()',
    )) as { width: number; height: number } | null
    if (!rect || !(rect.width > 0) || !(rect.height > 0)) return null
    return {
      width: Math.min(MAX_CAPTURE_PX, rect.width),
      height: Math.min(MAX_CAPTURE_PX, rect.height),
    }
  }
  const nextFrame = (): Promise<unknown> =>
    browserWindow.webContents.executeJavaScript(
      'new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))',
    )
  const first = await measure()
  if (!first) throw new Error('快照尺寸无效')
  browserWindow.setContentSize(first.width, first.height)
  await nextFrame()
  // 视口放大后布局可能重新换行，再测一次并按较大尺寸截取，避免裁切。
  const second = await measure()
  if (!second) throw new Error('快照尺寸无效')
  const width = Math.max(first.width, second.width)
  const height = Math.max(first.height, second.height)
  if (width !== first.width || height !== first.height) {
    browserWindow.setContentSize(width, height)
    await nextFrame()
  }
  const image = await browserWindow.webContents.capturePage({ x: 0, y: 0, width, height })
  if (image.isEmpty()) throw new Error('快照渲染为空')
  if (isBlankBitmap(image.toBitmap())) throw new Error('快照渲染为空')
  const png = image.toPNG()
  if (!png || png.length === 0 || !parseImageSize(png, 'png')) {
    throw new Error('快照图片无效')
  }
  return png
}

export type SnapshotRenderer = {
  rasterize(snapshot: DocxSnapshotNode, options?: { timeoutMs?: number }): Promise<Buffer>
  dispose(): Promise<void>
}

// 一次导出里复用同一个隐藏窗口，避免每个公式/图表都新建 BrowserWindow。
export function createSnapshotRenderer(): SnapshotRenderer {
  let win: BrowserWindow | null = null
  const ensureWindow = (): BrowserWindow => {
    if (win !== null && !win.isDestroyed()) return win
    const browserWindow = new BrowserWindow({
      show: false,
      width: 900,
      height: 600,
      webPreferences: {
        partition: SNAPSHOT_PARTITION,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        backgroundThrottling: false,
      },
    })
    browserWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    browserWindow.webContents.on('will-navigate', (event) => event.preventDefault())
    browserWindow.webContents.on('will-redirect', (event) => event.preventDefault())
    win = browserWindow
    return browserWindow
  }
  return {
    async rasterize(snapshot, options = {}) {
      const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
      const tempDir = await mkdtemp(join(app.getPath('temp'), 'hypora-snapshot-'))
      const tempFile = join(tempDir, 'snapshot.html')
      try {
        await writeFile(tempFile, injectSnapshotCsp(snapshot.html), 'utf8')
        snapshotSessionInstance()
        const browserWindow = ensureWindow()
        const work = renderSnapshot(browserWindow, tempFile)
        // 超时后窗口会被销毁，后台任务随后可能失败；吞掉拒绝避免未处理异常。
        work.catch(() => {})
        try {
          return await withTimeout(work, timeoutMs, '快照渲染超时')
        } catch (error) {
          // 超时或失败时页面可能仍在运行：销毁窗口，下次重新创建，避免旧任务干扰新快照。
          if (win !== null && !win.isDestroyed()) win.destroy()
          win = null
          throw error
        }
      } finally {
        try {
          await rm(tempDir, { recursive: true, force: true })
        } catch {
          // 忽略临时目录清理失败
        }
      }
    },
    async dispose() {
      if (win !== null && !win.isDestroyed()) win.destroy()
      win = null
    },
  }
}

export async function rasterizeSnapshot(
  snapshot: DocxSnapshotNode,
  options: { timeoutMs?: number } = {},
): Promise<Buffer> {
  const renderer = createSnapshotRenderer()
  try {
    return await renderer.rasterize(snapshot, options)
  } finally {
    await renderer.dispose()
  }
}
