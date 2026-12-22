import { BrowserWindow, dialog, ipcMain, shell } from 'electron'
import type { OpenDialogOptions, WebContents } from 'electron'
import { randomUUID } from 'node:crypto'
import { open, readdir, rename, stat } from 'node:fs/promises'
import { watch, type FSWatcher } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'
import {
  IPC,
  type PickFolderResult,
  type VaultListing,
  type VaultMutationResult,
  type VaultSearchFileResult,
  type VaultSearchResult,
} from '../shared/ipc'
import type { Settings } from '../shared/settings'
import { isPathInside, normalizeNoteName, sameVaultPath, validateEntryName } from '../shared/vaultOperations'
import { noteVaultRoot } from './images'
import { readDocumentFile } from './lib/documentFile'
import { buildVaultTree } from './lib/vaultTree'
import { findMatchesInText } from './lib/vaultSearch'
import { createVaultSearchIndex } from './lib/vaultSearchIndex'
import { loadSettings, updateSettings, updateSettingsWith } from './settings'

const WATCH_COALESCE_MS = 300
const SEARCH_MAX_FILE_BYTES = 2 * 1024 * 1024
const SEARCH_PER_FILE_LIMIT = 20
const SEARCH_TOTAL_LIMIT = 200

// 全库搜索的增量文本索引：目录与 mtime 每次核对，只有变化的文件才重新读取。
const searchIndex = createVaultSearchIndex({
  listFiles: async (folder) =>
    (await collectRelativePaths(folder))
      .filter((relativePath) => relativePath.toLowerCase().endsWith('.md'))
      .map((relativePath) => join(folder, relativePath)),
  statFile: (filePath) => stat(filePath),
  readFile: async (filePath) => {
    const read = await readDocumentFile(filePath)
    return read.ok ? read.content : null
  },
  maxFileBytes: SEARCH_MAX_FILE_BYTES,
})

let currentFolder: string | null = null
let watcher: FSWatcher | null = null
let changeTimer: NodeJS.Timeout | null = null
// 启动恢复在后台进行；对话框与文件树 IPC 等待它完成，避免慢恢复覆盖用户刚选中的文件夹。
let initialization: Promise<void> = Promise.resolve()

function dialogParent(sender: WebContents): BrowserWindow | undefined {
  return BrowserWindow.getFocusedWindow() ?? BrowserWindow.fromWebContents(sender) ?? BrowserWindow.getAllWindows()[0]
}

function broadcastVaultChanged(folderPath: string): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.vaultChanged, folderPath)
  }
}

function stopWatching(): void {
  if (changeTimer !== null) {
    clearTimeout(changeTimer)
    changeTimer = null
  }
  const active = watcher
  watcher = null
  if (active !== null) {
    try {
      active.close()
    } catch {
      // 监听器已经关闭时忽略。
    }
  }
}

function scheduleVaultChanged(folderPath: string): void {
  if (changeTimer !== null) return
  changeTimer = setTimeout(() => {
    changeTimer = null
    if (currentFolder === folderPath) broadcastVaultChanged(folderPath)
  }, WATCH_COALESCE_MS)
}

function startWatching(folderPath: string): void {
  stopWatching()
  let next: FSWatcher
  try {
    next = watch(folderPath, { recursive: true }, () => {
      if (watcher !== next) return
      scheduleVaultChanged(folderPath)
    })
  } catch (error) {
    console.error('[Hypora] 无法监听文件夹', error)
    return
  }
  watcher = next
  next.on('error', () => {
    if (watcher !== next) return
    stopWatching()
    if (currentFolder === folderPath) currentFolder = null
    broadcastVaultChanged(folderPath)
  })
}

async function isDirectory(target: string): Promise<boolean> {
  try {
    return (await stat(target)).isDirectory()
  } catch {
    return false
  }
}

async function isFile(target: string): Promise<boolean> {
  try {
    return (await stat(target)).isFile()
  } catch {
    return false
  }
}

function sameResolvedPath(a: string, b: string): boolean {
  return sameVaultPath(resolve(a), resolve(b))
}

async function entryExists(target: string): Promise<boolean> {
  try {
    await stat(target)
    return true
  } catch {
    return false
  }
}

function mutationMessage(error: unknown): string {
  const code = (error as NodeJS.ErrnoException | null)?.code
  if (code === 'ENOENT') return '文件或目录不存在'
  if (code === 'EEXIST' || code === 'EPERM' || code === 'EACCES' || code === 'EBUSY') {
    return '目标已存在、被占用或没有权限'
  }
  if (code === 'ENOTDIR' || code === 'EISDIR') return '文件类型不匹配'
  return `操作失败：${error instanceof Error ? error.message : String(error)}`
}

async function renameEntry(source: string, target: string): Promise<void> {
  if (sameResolvedPath(source, target) && source !== target) {
    // Windows 上仅大小写不同的重命名先转到临时名，失败时尽量改回原名。
    const temp = `${source}.hypora-rename-${randomUUID()}`
    await rename(source, temp)
    try {
      await rename(temp, target)
    } catch (error) {
      await rename(temp, source).catch(() => undefined)
      throw error
    }
    return
  }
  await rename(source, target)
}

async function collectRelativePaths(root: string): Promise<string[]> {
  const relativePaths: string[] = []
  const walk = async (dir: string): Promise<void> => {
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue
      const fullPath = join(dir, entry.name)
      if (entry.isDirectory()) await walk(fullPath)
      else if (entry.isFile()) relativePaths.push(relative(root, fullPath))
    }
  }
  await walk(root)
  return relativePaths
}

function openFolder(folderPath: string): void {
  currentFolder = folderPath
  noteVaultRoot(folderPath)
  startWatching(folderPath)
}

async function restoreLastFolder(): Promise<void> {
  let settings: Settings
  try {
    settings = await loadSettings()
  } catch (error) {
    console.error('[Hypora] 读取设置失败', error)
    return
  }
  const folderPath = settings.lastFolder
  if (folderPath === null) return
  if (!(await isDirectory(folderPath))) {
    try {
      await updateSettings({ lastFolder: null })
    } catch (error) {
      console.error('[Hypora] 清除失效的文件夹记录失败', error)
    }
    return
  }
  if (currentFolder !== null) return
  openFolder(folderPath)
  const lastFile = settings.lastFileByFolder[folderPath]
  if (typeof lastFile === 'string' && lastFile.length > 0 && !(await isFile(lastFile))) {
    const lastFileByFolder = { ...settings.lastFileByFolder }
    delete lastFileByFolder[folderPath]
    try {
      await updateSettings({ lastFileByFolder })
    } catch (error) {
      console.error('[Hypora] 清除失效的文档记录失败', error)
    }
  }
}

async function lastFileForFolder(folderPath: string): Promise<string | null> {
  try {
    const settings = await loadSettings()
    const candidate = settings.lastFileByFolder[folderPath]
    if (typeof candidate === 'string' && candidate.length > 0 && (await isFile(candidate))) return candidate
  } catch (error) {
    console.error('[Hypora] 读取上次打开的文档失败', error)
  }
  return null
}

// 文档读取成功后调用：有打开的文件夹时记住该文件夹上次打开的文档。
export async function noteOpenedFile(filePath: string): Promise<void> {
  const folderPath = currentFolder
  if (folderPath === null) return
  try {
    // 在设置队列内基于最新值合并，避免并行打开多个文件时互相覆盖其它目录的记录。
    await updateSettingsWith((current) => ({
      ...current,
      lastFileByFolder: { ...current.lastFileByFolder, [folderPath]: filePath },
    }))
  } catch (error) {
    console.error('[Hypora] 保存上次打开的文档失败', error)
  }
}

export function registerVaultIpc(): void {
  ipcMain.handle(IPC.pickFolder, async (event): Promise<PickFolderResult> => {
    await initialization
    const parent = dialogParent(event.sender)
    const options: OpenDialogOptions = {
      title: '打开文件夹',
      properties: ['openDirectory'],
    }
    const result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options)
    const folderPath = result.filePaths[0]
    if (result.canceled || !folderPath) return { canceled: true }
    openFolder(folderPath)
    try {
      await updateSettings({ lastFolder: folderPath })
    } catch (error) {
      console.error('[Hypora] 保存上次打开的文件夹失败', error)
    }
    const lastFile = await lastFileForFolder(folderPath)
    return { canceled: false, folderPath, lastFile }
  })

  ipcMain.handle(IPC.listVault, async (): Promise<VaultListing | null> => {
    await initialization
    const folderPath = currentFolder
    if (folderPath === null) return null
    const relativePaths = await collectRelativePaths(folderPath)
    return { folderPath, entries: buildVaultTree(folderPath, relativePaths) }
  })

  ipcMain.handle(IPC.searchVault, async (_event, query: unknown): Promise<VaultSearchResult> => {
    const folder = currentFolder
    if (folder === null) return { ok: false, message: '请先打开一个文件夹' }
    if (typeof query !== 'string' || query.trim().length === 0) return { ok: true, files: [], truncated: false }
    const indexed = await searchIndex.files(folder)
    const filePaths = [...indexed.keys()].sort((a, b) => a.localeCompare(b))
    const files: VaultSearchFileResult[] = []
    let remaining = SEARCH_TOTAL_LIMIT
    let truncated = false
    for (const filePath of filePaths) {
      if (remaining <= 0) {
        truncated = true
        break
      }
      const entry = indexed.get(filePath)
      if (!entry) continue
      const found = findMatchesInText(entry.content, query, {
        perFile: SEARCH_PER_FILE_LIMIT,
        totalRemaining: remaining,
      })
      if (found.truncated) truncated = true
      if (found.matches.length === 0) continue
      remaining -= found.matches.length
      files.push({ filePath, matches: found.matches })
    }
    if (remaining <= 0) truncated = true
    return { ok: true, files, truncated }
  })

  ipcMain.handle(
    IPC.createVaultNote,
    async (_event, dirPath: unknown, rawName: unknown): Promise<VaultMutationResult> => {
      const folder = currentFolder
      if (folder === null) return { ok: false, message: '请先打开一个文件夹' }
      if (typeof dirPath !== 'string' || typeof rawName !== 'string') {
        return { ok: false, message: '无效的参数' }
      }
      const dir = resolve(dirPath)
      if (!isPathInside(folder, dir) && !sameResolvedPath(folder, dir)) {
        return { ok: false, message: '路径不在当前笔记库内' }
      }
      const name = normalizeNoteName(rawName)
      const nameError = validateEntryName(name)
      if (nameError !== null) return { ok: false, message: nameError }
      const target = join(dir, name)
      if (!isPathInside(folder, target)) return { ok: false, message: '路径不在当前笔记库内' }
      try {
        if (!(await stat(dir)).isDirectory()) return { ok: false, message: '目标不是目录' }
        // wx：目标已存在时失败，绝不覆盖已有笔记。
        const handle = await open(target, 'wx')
        await handle.close()
      } catch (error) {
        return { ok: false, message: mutationMessage(error) }
      }
      broadcastVaultChanged(folder)
      return { ok: true, path: target }
    },
  )

  ipcMain.handle(
    IPC.renameVaultEntry,
    async (_event, entryPath: unknown, rawName: unknown): Promise<VaultMutationResult> => {
      const folder = currentFolder
      if (folder === null) return { ok: false, message: '请先打开一个文件夹' }
      if (typeof entryPath !== 'string' || typeof rawName !== 'string') {
        return { ok: false, message: '无效的参数' }
      }
      const source = resolve(entryPath)
      if (!isPathInside(folder, source)) return { ok: false, message: '路径不在当前笔记库内' }
      let info
      try {
        info = await stat(source)
      } catch (error) {
        return { ok: false, message: mutationMessage(error) }
      }
      const name = info.isFile() ? normalizeNoteName(rawName) : rawName.trim()
      const nameError = validateEntryName(name)
      if (nameError !== null) return { ok: false, message: nameError }
      const target = join(dirname(source), name)
      if (!isPathInside(folder, target)) return { ok: false, message: '路径不在当前笔记库内' }
      if (source === target) return { ok: true, path: source }
      if (!sameResolvedPath(source, target) && (await entryExists(target))) {
        return { ok: false, message: '同名文件或目录已存在' }
      }
      try {
        await renameEntry(source, target)
      } catch (error) {
        return { ok: false, message: mutationMessage(error) }
      }
      broadcastVaultChanged(folder)
      return { ok: true, path: target }
    },
  )

  ipcMain.handle(
    IPC.moveVaultEntry,
    async (_event, entryPath: unknown, dirPath: unknown): Promise<VaultMutationResult> => {
      const folder = currentFolder
      if (folder === null) return { ok: false, message: '请先打开一个文件夹' }
      if (typeof entryPath !== 'string' || typeof dirPath !== 'string') {
        return { ok: false, message: '无效的参数' }
      }
      const source = resolve(entryPath)
      const targetDir = resolve(dirPath)
      if (
        !isPathInside(folder, source) ||
        (!isPathInside(folder, targetDir) && !sameResolvedPath(folder, targetDir))
      ) {
        return { ok: false, message: '路径不在当前笔记库内' }
      }
      try {
        const info = await stat(source)
        if (!(await stat(targetDir)).isDirectory()) return { ok: false, message: '目标不是目录' }
        if (sameResolvedPath(dirname(source), targetDir)) return { ok: true, path: source }
        if (info.isDirectory() && (sameResolvedPath(targetDir, source) || isPathInside(source, targetDir))) {
          return { ok: false, message: '不能移动到自身或子目录' }
        }
        const target = join(targetDir, basename(source))
        if (!isPathInside(folder, target)) return { ok: false, message: '路径不在当前笔记库内' }
        if (await entryExists(target)) return { ok: false, message: '目标目录已有同名文件或目录' }
        await rename(source, target)
        broadcastVaultChanged(folder)
        return { ok: true, path: target }
      } catch (error) {
        return { ok: false, message: mutationMessage(error) }
      }
    },
  )

  ipcMain.handle(IPC.deleteVaultEntry, async (_event, entryPath: unknown): Promise<VaultMutationResult> => {
    const folder = currentFolder
    if (folder === null) return { ok: false, message: '请先打开一个文件夹' }
    if (typeof entryPath !== 'string') return { ok: false, message: '无效的参数' }
    const source = resolve(entryPath)
    if (!isPathInside(folder, source)) return { ok: false, message: '路径不在当前笔记库内' }
    try {
      await shell.trashItem(source)
    } catch (error) {
      return { ok: false, message: mutationMessage(error) }
    }
    broadcastVaultChanged(folder)
    return { ok: true, path: source }
  })

  initialization = restoreLastFolder().catch((error) => {
    console.error('[Hypora] 恢复上次打开的文件夹失败', error)
  })
}
