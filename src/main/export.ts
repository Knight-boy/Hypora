import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { collectSnapshots, type DocxSnapshotNode } from '../shared/docx'
import { IPC, type ExportFormat, type ExportResult, type PrintResult } from '../shared/ipc'
import { writeFileAtomic } from './lib/atomicWrite'
import { parseDocxExportRequest } from './lib/docxValidation'
import { buildDocxEntries, type DocxBuildAssets } from './lib/docxWriter'
import { printResult } from './lib/printResult'
import { createSnapshotRenderer } from './lib/snapshot'
import { createZip } from './lib/zip'
import { loadSettings } from './settings'

export type ExportRequest = {
  format: ExportFormat
  html: string
  defaultName: string
  directory?: string
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function parseExportRequest(value: unknown): ExportRequest | null {
  if (typeof value !== 'object' || value === null) return null
  const record = value as Record<string, unknown>
  const { format, html, defaultName, directory } = record
  if (format !== 'html' && format !== 'pdf') return null
  if (typeof html !== 'string') return null
  if (typeof defaultName !== 'string' || defaultName.length === 0) return null
  if (directory !== undefined && typeof directory !== 'string') return null
  return { format, html, defaultName, directory }
}

function withExportExtension(name: string, format: ExportFormat | 'docx'): string {
  const ext = `.${format}`
  return name.toLowerCase().endsWith(ext) ? name : `${name}${ext}`
}

const LOAD_TIMEOUT_MS = 30000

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

async function withHtmlWindow<T>(
  html: string,
  options: { javascript: boolean },
  run: (win: BrowserWindow) => Promise<T>,
): Promise<T> {
  const tempDir = await mkdtemp(join(app.getPath('temp'), 'hypora-export-'))
  const tempFile = join(tempDir, 'export.html')
  let win: BrowserWindow | null = null
  try {
    await writeFile(tempFile, html, 'utf8')
    const browserWindow = new BrowserWindow({
      show: false,
      width: 900,
      height: 1200,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        javascript: options.javascript,
      },
    })
    win = browserWindow
    await withTimeout(browserWindow.loadFile(tempFile), LOAD_TIMEOUT_MS, '导出页面加载超时')
    return await run(browserWindow)
  } finally {
    if (win && !win.isDestroyed()) win.destroy()
    try {
      await rm(tempDir, { recursive: true, force: true })
    } catch {
      // 忽略临时目录清理失败
    }
  }
}

async function printPdf(html: string, filePath: string): Promise<ExportResult> {
  try {
    return await withHtmlWindow(html, { javascript: false }, async (win) => {
      const pdf = await win.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true })
      await writeFile(filePath, pdf)
      return { ok: true, filePath }
    })
  } catch (error) {
    return { ok: false, message: errorMessage(error) }
  }
}

function printDocumentHtml(html: string, timeoutMs: number): Promise<PrintResult> {
  return withHtmlWindow(html, { javascript: false }, (win) => {
    return new Promise<PrintResult>((resolve) => {
      let settled = false
      const finish = (result: PrintResult): void => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve(result)
      }
      const timer = setTimeout(() => finish({ ok: false, message: '打印超时' }), timeoutMs)
      win.webContents.print(
        { silent: false, printBackground: true },
        (success, failureReason) => finish(printResult(success, failureReason)),
      )
    })
  })
}

export function registerExportIpc(): void {
  ipcMain.handle(IPC.exportDocument, async (event, payload: unknown): Promise<ExportResult> => {
    const request = parseExportRequest(payload)
    if (request === null) return { ok: false, message: '无效的导出请求' }

    const fileName = withExportExtension(request.defaultName, request.format)
    const parent =
      BrowserWindow.getFocusedWindow() ?? BrowserWindow.fromWebContents(event.sender) ?? undefined
    const options = {
      title: request.format === 'html' ? '导出为 HTML' : '导出为 PDF',
      defaultPath: request.directory ? join(request.directory, fileName) : fileName,
      filters: [
        { name: request.format === 'html' ? 'HTML' : 'PDF', extensions: [request.format] },
        { name: '所有文件', extensions: ['*'] },
      ],
    }
    const dialogResult = parent
      ? await dialog.showSaveDialog(parent, options)
      : await dialog.showSaveDialog(options)
    const filePath = dialogResult.filePath
    if (dialogResult.canceled || !filePath) return { canceled: true }

    if (request.format === 'html') {
      try {
        await writeFile(filePath, request.html, 'utf8')
        return { ok: true, filePath }
      } catch (error) {
        return { ok: false, message: errorMessage(error) }
      }
    }
    return printPdf(request.html, filePath)
  })

  ipcMain.handle(IPC.exportDocx, async (event, payload: unknown): Promise<ExportResult> => {
    const request = parseDocxExportRequest(payload)
    if (request === null) return { ok: false, message: '无效的导出请求' }

    const fileName = withExportExtension(request.defaultName, 'docx')
    const parent =
      BrowserWindow.getFocusedWindow() ?? BrowserWindow.fromWebContents(event.sender) ?? undefined
    const options = {
      title: '导出为 Word',
      defaultPath: request.directory ? join(request.directory, fileName) : fileName,
      filters: [
        { name: 'Word 文档', extensions: ['docx'] },
        { name: '所有文件', extensions: ['*'] },
      ],
    }
    const dialogResult = parent
      ? await dialog.showSaveDialog(parent, options)
      : await dialog.showSaveDialog(options)
    const filePath = dialogResult.filePath
    if (dialogResult.canceled || !filePath) return { canceled: true }

    try {
      const snapshots = collectSnapshots(request.model)
      const snapshotPngs = new Map<DocxSnapshotNode, Buffer>()
      const renderer = createSnapshotRenderer()
      try {
        for (const snapshot of snapshots) {
          snapshotPngs.set(snapshot, await renderer.rasterize(snapshot))
        }
      } finally {
        await renderer.dispose()
      }
      const assets: DocxBuildAssets = { snapshotPngs }
      const entries = buildDocxEntries(request.model, assets)
      const zip = createZip(entries)
      await writeFileAtomic(filePath, zip)
      return { ok: true, filePath }
    } catch (error) {
      return { ok: false, message: errorMessage(error) }
    }
  })

  ipcMain.handle(IPC.printDocument, async (_event, payload: unknown): Promise<PrintResult> => {
    if (typeof payload !== 'string' || payload.length === 0 || payload.length > 50_000_000) {
      return { ok: false, message: '无效的打印请求' }
    }
    try {
      const settings = await loadSettings()
      return await printDocumentHtml(payload, settings.printTimeoutMs)
    } catch (error) {
      return { ok: false, message: errorMessage(error) }
    }
  })
}
