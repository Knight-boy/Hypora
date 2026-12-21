import { app, BrowserWindow } from 'electron'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DOCX_SNAPSHOT_SCALE, type DocxSnapshotNode } from '../../shared/docx'
import { parseImageSize } from './imageSize'

const DEFAULT_TIMEOUT_MS = 10000

export async function rasterizeSnapshot(
  snapshot: DocxSnapshotNode,
  options: { timeoutMs?: number } = {},
): Promise<Buffer> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const tempDir = await mkdtemp(join(app.getPath('temp'), 'hypora-snapshot-'))
  const tempFile = join(tempDir, 'snapshot.html')
  let win: BrowserWindow | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await writeFile(tempFile, snapshot.html, 'utf8')
    const browserWindow = new BrowserWindow({
      show: false,
      width: 900,
      height: 600,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        backgroundThrottling: false,
      },
    })
    win = browserWindow
    await browserWindow.loadFile(tempFile)
    const work = (async (): Promise<Buffer> => {
      await browserWindow.webContents.insertCSS(
        `#docx-snapshot { transform: scale(${DOCX_SNAPSHOT_SCALE}); transform-origin: top left; }`,
      )
      const rect = (await browserWindow.webContents.executeJavaScript(
        '(() => { const r = document.getElementById("docx-snapshot")?.getBoundingClientRect(); return r ? { width: Math.ceil(r.width), height: Math.ceil(r.height) } : null })()',
      )) as { width: number; height: number } | null
      if (!rect || !(rect.width > 0) || !(rect.height > 0)) {
        throw new Error('快照尺寸无效')
      }
      const width = Math.ceil(rect.width)
      const height = Math.ceil(rect.height)
      browserWindow.setContentSize(width, height)
      await browserWindow.webContents.executeJavaScript(
        'new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))',
      )
      const image = await browserWindow.webContents.capturePage({ x: 0, y: 0, width, height })
      if (image.isEmpty()) throw new Error('快照渲染为空')
      const png = image.toPNG()
      if (!png || png.length === 0 || !parseImageSize(png, 'png')) {
        throw new Error('快照图片无效')
      }
      return png
    })()
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('快照渲染超时')), timeoutMs)
    })
    return await Promise.race([work, timeout])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
    if (win && !win.isDestroyed()) win.destroy()
    try {
      await rm(tempDir, { recursive: true, force: true })
    } catch {
      // 忽略临时目录清理失败
    }
  }
}
