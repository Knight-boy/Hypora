import { app, BrowserWindow, ipcMain, Menu, nativeTheme } from 'electron'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { IPC } from '../shared/ipc'
import { DEFAULT_SETTINGS, mergeSettings, type Settings, type ThemeSetting } from '../shared/settings'
import { writeFileAtomic } from './lib/atomicWrite'
import { createSettingsStore } from './lib/settingsStore'
import { getWindowContextByWindow } from './windowState'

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

let latestSettings: Settings | null = null

// 内存缓存 + 防抖合并：连续更新（字号、窗口位置、会话等）只落盘一次最终值。
const settingsStore = createSettingsStore<Settings>({
  read: readSettings,
  write: writeSettings,
  onChange: (settings) => {
    latestSettings = settings
    syncAutoSaveMenuItem(settings.autoSave)
    syncSidebarMenuItem(settings.sidebarVisible)
    syncAppearance(settings)
  },
})

function syncFocusedWindowMenu(win: BrowserWindow): void {
  const sync = (settings: Settings): void => {
    if (win.isDestroyed() || win.webContents.isDestroyed()) return
    syncAutoSaveMenuItem(settings.autoSave)
    syncAppearance(settings)
    // 次级窗口的侧边栏显隐是窗口本地状态，不能被全局设置覆盖菜单勾选。
    if (getWindowContextByWindow(win)?.isPrimary !== false) {
      syncSidebarMenuItem(settings.sidebarVisible)
    }
  }
  if (latestSettings !== null) {
    sync(latestSettings)
    return
  }
  void loadSettings()
    .then(sync)
    .catch((error: unknown) => console.error('[Hypora] 同步窗口菜单状态失败', error))
}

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

  ipcMain.handle(IPC.updateSettings, async (event, patch: unknown): Promise<Settings> => {
    const updated = await updateSettings(patch)
    for (const win of BrowserWindow.getAllWindows()) {
      if (win.isDestroyed() || win.webContents.isDestroyed() || win.webContents.id === event.sender.id) continue
      win.webContents.send(IPC.settingsChanged, updated)
    }
    return updated
  })

  app.on('browser-window-focus', (_event, win) => {
    syncFocusedWindowMenu(win)
  })
}
