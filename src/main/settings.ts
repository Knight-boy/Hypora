import { app, ipcMain, Menu, nativeTheme } from 'electron'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { IPC } from '../shared/ipc'
import { DEFAULT_SETTINGS, mergeSettings, type Settings, type ThemeSetting } from '../shared/settings'

const THEMES: readonly ThemeSetting[] = ['light', 'dark', 'system']

function syncAutoSaveMenuItem(enabled: boolean): void {
  const item = Menu.getApplicationMenu?.()?.getMenuItemById('toggle-autosave')
  if (item) item.checked = enabled
}

function syncSidebarMenuItem(visible: boolean): void {
  const item = Menu.getApplicationMenu?.()?.getMenuItemById('toggle-sidebar')
  if (item) item.checked = visible
}

function syncAppearance(settings: Settings): void {
  nativeTheme.themeSource = settings.theme
  for (const theme of THEMES) {
    const item = Menu.getApplicationMenu?.()?.getMenuItemById(`theme-${theme}`)
    if (item) item.checked = settings.theme === theme
  }
}

function settingsFilePath(): string {
  return join(app.getPath('userData'), 'settings.json')
}

async function readSettings(): Promise<Settings> {
  try {
    const raw = await readFile(settingsFilePath(), 'utf8')
    return mergeSettings(DEFAULT_SETTINGS, JSON.parse(raw) as unknown)
  } catch {
    // 文件不存在或内容损坏时使用默认设置的副本。
    return mergeSettings(DEFAULT_SETTINGS, null)
  }
}

async function writeSettings(settings: Settings): Promise<void> {
  const filePath = settingsFilePath()
  await mkdir(dirname(filePath), { recursive: true })
  await writeFile(filePath, JSON.stringify(settings, null, 2), 'utf8')
}

// 串行执行更新，避免连续两次更新互相覆盖对方的写入。
let updateQueue: Promise<void> = Promise.resolve()

export async function loadSettings(): Promise<Settings> {
  await updateQueue
  const settings = await readSettings()
  syncAutoSaveMenuItem(settings.autoSave)
  syncSidebarMenuItem(settings.sidebarVisible)
  syncAppearance(settings)
  return settings
}

export function updateSettings(patch: unknown): Promise<Settings> {
  const update = updateQueue.then(async () => {
    const current = await readSettings()
    const next = mergeSettings(current, patch)
    await writeSettings(next)
    syncAutoSaveMenuItem(next.autoSave)
    syncSidebarMenuItem(next.sidebarVisible)
    syncAppearance(next)
    return next
  })
  updateQueue = update.then(
    () => undefined,
    () => undefined,
  )
  return update
}

export function registerSettingsIpc(): void {
  ipcMain.handle(IPC.getSettings, async (): Promise<Settings> => loadSettings())

  ipcMain.handle(IPC.updateSettings, async (_event, patch: unknown): Promise<Settings> => updateSettings(patch))
}
