import { app, ipcMain, Menu, nativeTheme } from 'electron'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { IPC } from '../shared/ipc'
import { DEFAULT_SETTINGS, mergeSettings, type Settings, type ThemeSetting } from '../shared/settings'
import { writeFileAtomic } from './lib/atomicWrite'
import { createSettingsStore } from './lib/settingsStore'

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
  await writeFileAtomic(settingsFilePath(), JSON.stringify(settings, null, 2))
}

// 内存缓存 + 防抖合并：连续更新（字号、窗口位置、会话等）只落盘一次最终值。
const settingsStore = createSettingsStore<Settings>({
  read: readSettings,
  write: writeSettings,
  onChange: (settings) => {
    syncAutoSaveMenuItem(settings.autoSave)
    syncSidebarMenuItem(settings.sidebarVisible)
    syncAppearance(settings)
  },
})

export function loadSettings(): Promise<Settings> {
  return settingsStore.load()
}

export function updateSettingsWith(update: (current: Settings) => Settings): Promise<Settings> {
  return settingsStore.update((current) => mergeSettings(current, update(current)))
}

export function updateSettings(patch: unknown): Promise<Settings> {
  return settingsStore.update((current) => mergeSettings(current, patch))
}

export function flushSettings(): Promise<void> {
  return settingsStore.flush()
}

export function registerSettingsIpc(): void {
  ipcMain.handle(IPC.getSettings, async (): Promise<Settings> => loadSettings())

  ipcMain.handle(IPC.updateSettings, async (_event, patch: unknown): Promise<Settings> => updateSettings(patch))
}
