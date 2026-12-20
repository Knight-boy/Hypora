import { BrowserWindow, dialog, ipcMain } from 'electron'
import type { OpenDialogOptions, WebContents } from 'electron'
import { readdir, stat } from 'node:fs/promises'
import { watch, type FSWatcher } from 'node:fs'
import { join, relative } from 'node:path'
import { IPC, type PickFolderResult, type VaultListing } from '../shared/ipc'
import type { Settings } from '../shared/settings'
import { noteVaultRoot } from './images'
import { buildVaultTree } from './lib/vaultTree'
import { loadSettings, updateSettings, updateSettingsWith } from './settings'

const WATCH_COALESCE_MS = 300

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

  initialization = restoreLastFolder().catch((error) => {
    console.error('[Hypora] 恢复上次打开的文件夹失败', error)
  })
}
