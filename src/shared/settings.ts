export type ThemeSetting = 'light' | 'dark' | 'system'

export const FONT_SIZE_MIN = 12
export const FONT_SIZE_MAX = 24
export const FONT_SIZE_DEFAULT = 16

export const EDITOR_CONTENT_WIDTH_MIN = 860
export const EDITOR_CONTENT_WIDTH_MAX = 2400
export const EDITOR_CONTENT_WIDTH_DEFAULT = 1600

export const SIDEBAR_WIDTH_MIN = 160
export const SIDEBAR_WIDTH_MAX = 480
export const SIDEBAR_WIDTH_DEFAULT = 240

export const AUTO_SAVE_DELAY_MIN = 300
export const AUTO_SAVE_DELAY_MAX = 10000
export const AUTO_SAVE_DELAY_DEFAULT = 1000

export const LINE_HEIGHT_MIN = 1.2
export const LINE_HEIGHT_MAX = 2.4
export const LINE_HEIGHT_DEFAULT = 1.75

export const CODE_FONT_MAX_CHARS = 120
export const CODE_FONT_DEFAULT = 'Consolas'

export const PRINT_TIMEOUT_MIN = 60_000
export const PRINT_TIMEOUT_MAX = 7_200_000
export const PRINT_TIMEOUT_DEFAULT = 600_000

export const BACKGROUND_TAB_LIMIT_MIN = 2
export const BACKGROUND_TAB_LIMIT_MAX = 32
export const BACKGROUND_TAB_LIMIT_DEFAULT = 8

const CODE_FONT_SAFE = /^[A-Za-z0-9 ,'"_-]+$/
const MAX_EXPORT_DIRECTORY_CHARS = 4096

export function clampSidebarWidth(value: number): number {
  if (!Number.isFinite(value)) return SIDEBAR_WIDTH_DEFAULT
  return Math.min(SIDEBAR_WIDTH_MAX, Math.max(SIDEBAR_WIDTH_MIN, Math.round(value)))
}

export function clampEditorContentWidth(value: number): number {
  if (!Number.isFinite(value)) return EDITOR_CONTENT_WIDTH_DEFAULT
  return Math.min(EDITOR_CONTENT_WIDTH_MAX, Math.max(EDITOR_CONTENT_WIDTH_MIN, Math.round(value)))
}

export type WindowBounds = {
  x: number
  y: number
  width: number
  height: number
  maximized: boolean
}

export const MIN_WINDOW_WIDTH = 400
export const MIN_WINDOW_HEIGHT = 300

function isFiniteInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value)
}

export function normalizeWindowBounds(value: unknown): WindowBounds | null {
  if (typeof value !== 'object' || value === null) return null
  const record = value as Record<string, unknown>
  const { x, y, width, height, maximized } = record
  if (!isFiniteInteger(x) || !isFiniteInteger(y)) return null
  if (!isFiniteInteger(width) || width < MIN_WINDOW_WIDTH) return null
  if (!isFiniteInteger(height) || height < MIN_WINDOW_HEIGHT) return null
  if (typeof maximized !== 'boolean') return null
  return { x, y, width, height, maximized }
}

export type SessionSettings = {
  files: string[]
  activeFile: string | null
  pinnedFiles: string[]
}

export type Settings = {
  recentDocuments: string[]
  lastFolder: string | null
  lastFileByFolder: Record<string, string>
  autoSave: boolean
  autoSaveDelayMs: number
  theme: ThemeSetting
  fontSize: number
  editorContentWidth: number
  lineHeight: number
  codeFontFamily: string
  exportDirectory: string | null
  printTimeoutMs: number
  backgroundTabLimit: number
  windowBounds: WindowBounds | null
  sidebarVisible: boolean
  sidebarWidth: number
  session: SessionSettings | null
  vaultExpandedByFolder: Record<string, string[]>
}

export const DEFAULT_SETTINGS: Settings = {
  recentDocuments: [],
  lastFolder: null,
  lastFileByFolder: {},
  autoSave: true,
  autoSaveDelayMs: AUTO_SAVE_DELAY_DEFAULT,
  theme: 'light',
  fontSize: FONT_SIZE_DEFAULT,
  editorContentWidth: EDITOR_CONTENT_WIDTH_DEFAULT,
  lineHeight: LINE_HEIGHT_DEFAULT,
  codeFontFamily: CODE_FONT_DEFAULT,
  exportDirectory: null,
  printTimeoutMs: PRINT_TIMEOUT_DEFAULT,
  backgroundTabLimit: BACKGROUND_TAB_LIMIT_DEFAULT,
  windowBounds: null,
  sidebarVisible: true,
  sidebarWidth: SIDEBAR_WIDTH_DEFAULT,
  session: null,
  vaultExpandedByFolder: {},
}

// 导出目录：用户配置优先，否则用文档所在目录。
export function resolveExportDirectory(
  configured: string | null,
  filePath: string | null,
): string | undefined {
  if (configured !== null && configured.trim() !== '') return configured
  if (filePath === null || !/[\\/]/.test(filePath)) return undefined
  return filePath.replace(/[\\/][^\\/]*$/, '')
}

const MAX_RECENT_DOCUMENTS = 10

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

function isStringRecord(value: unknown): value is Record<string, string> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  return Object.values(value as Record<string, unknown>).every((item) => typeof item === 'string')
}

function isThemeSetting(value: unknown): value is ThemeSetting {
  return value === 'light' || value === 'dark' || value === 'system'
}

function normalizeSession(value: unknown): SessionSettings | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const { files, activeFile, pinnedFiles } = value as Record<string, unknown>
  if (!isStringArray(files) || files.length === 0) return null
  if (activeFile !== null && typeof activeFile !== 'string') return null
  if (typeof activeFile === 'string' && !files.includes(activeFile)) return null
  return { files: [...files], activeFile, pinnedFiles: normalizePinnedFiles(pinnedFiles) }
}

// Windows 路径大小写不敏感：固定标签按文件去重。
function normalizePinnedFiles(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const result: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') continue
    const key = item.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    result.push(item)
  }
  return result
}

export function normalizeVaultExpanded(value: unknown): Record<string, string[]> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const prototype = Object.getPrototypeOf(value)
  if (prototype !== Object.prototype && prototype !== null) return null
  const normalized: Record<string, string[]> = {}
  for (const [folder, dirs] of Object.entries(value as Record<string, unknown>)) {
    if (!Array.isArray(dirs) || !dirs.every((item) => typeof item === 'string')) continue
    const seen = new Set<string>()
    const unique: string[] = []
    for (const dir of dirs) {
      if (seen.has(dir)) continue
      seen.add(dir)
      unique.push(dir)
    }
    normalized[folder] = unique
  }
  return normalized
}

function cloneVaultExpanded(source: Record<string, string[]>): Record<string, string[]> {
  return Object.fromEntries(Object.entries(source).map(([folder, dirs]) => [folder, [...dirs]]))
}

export function addRecentDocument(settings: Settings, filePath: string): Settings {
  const recentDocuments = [filePath]
  for (const item of settings.recentDocuments) {
    if (!recentDocuments.includes(item)) recentDocuments.push(item)
  }
  return { ...settings, recentDocuments: recentDocuments.slice(0, MAX_RECENT_DOCUMENTS) }
}

// 合并来自 settings.json 或 updateSettings 的不可信数据：只接受已知字段的合法值，其余保持原值。
export function mergeSettings(base: Settings, patch: unknown): Settings {
  const merged: Settings = {
    ...DEFAULT_SETTINGS,
    ...base,
    recentDocuments: [...base.recentDocuments],
    lastFileByFolder: { ...base.lastFileByFolder },
    vaultExpandedByFolder: cloneVaultExpanded(base.vaultExpandedByFolder),
  }
  if (typeof patch !== 'object' || patch === null) return merged
  const {
    recentDocuments,
    lastFolder,
    lastFileByFolder,
    autoSave,
    autoSaveDelayMs,
    theme,
    fontSize,
    editorContentWidth,
    lineHeight,
    codeFontFamily,
    exportDirectory,
    printTimeoutMs,
    backgroundTabLimit,
    windowBounds,
    sidebarVisible,
    sidebarWidth,
    session,
    vaultExpandedByFolder,
  } = patch as Record<string, unknown>
  if (windowBounds === null) {
    merged.windowBounds = null
  } else {
    const normalized = normalizeWindowBounds(windowBounds)
    if (normalized !== null) merged.windowBounds = normalized
  }
  if (isStringArray(recentDocuments)) merged.recentDocuments = [...recentDocuments]
  if (typeof lastFolder === 'string' || lastFolder === null) merged.lastFolder = lastFolder
  if (isStringRecord(lastFileByFolder)) {
    merged.lastFileByFolder = Object.fromEntries(Object.entries(lastFileByFolder))
  }
  if (typeof autoSave === 'boolean') merged.autoSave = autoSave
  if (
    typeof autoSaveDelayMs === 'number' &&
    Number.isInteger(autoSaveDelayMs) &&
    autoSaveDelayMs >= AUTO_SAVE_DELAY_MIN &&
    autoSaveDelayMs <= AUTO_SAVE_DELAY_MAX
  ) {
    merged.autoSaveDelayMs = autoSaveDelayMs
  }
  if (isThemeSetting(theme)) merged.theme = theme
  if (typeof fontSize === 'number' && Number.isInteger(fontSize) && fontSize >= FONT_SIZE_MIN && fontSize <= FONT_SIZE_MAX) {
    merged.fontSize = fontSize
  }
  if (
    typeof editorContentWidth === 'number' &&
    Number.isInteger(editorContentWidth) &&
    editorContentWidth >= EDITOR_CONTENT_WIDTH_MIN &&
    editorContentWidth <= EDITOR_CONTENT_WIDTH_MAX
  ) {
    merged.editorContentWidth = editorContentWidth
  }
  if (
    typeof lineHeight === 'number' &&
    Number.isFinite(lineHeight) &&
    lineHeight >= LINE_HEIGHT_MIN &&
    lineHeight <= LINE_HEIGHT_MAX
  ) {
    merged.lineHeight = Math.round(lineHeight * 10) / 10
  }
  if (
    typeof codeFontFamily === 'string' &&
    codeFontFamily.trim().length > 0 &&
    codeFontFamily.trim().length <= CODE_FONT_MAX_CHARS &&
    CODE_FONT_SAFE.test(codeFontFamily.trim())
  ) {
    merged.codeFontFamily = codeFontFamily.trim()
  }
  if (exportDirectory === null) merged.exportDirectory = null
  else if (typeof exportDirectory === 'string' && exportDirectory.length <= MAX_EXPORT_DIRECTORY_CHARS) {
    merged.exportDirectory = exportDirectory
  }
  if (
    typeof printTimeoutMs === 'number' &&
    Number.isInteger(printTimeoutMs) &&
    printTimeoutMs >= PRINT_TIMEOUT_MIN &&
    printTimeoutMs <= PRINT_TIMEOUT_MAX
  ) {
    merged.printTimeoutMs = printTimeoutMs
  }
  if (
    typeof backgroundTabLimit === 'number' &&
    Number.isInteger(backgroundTabLimit) &&
    backgroundTabLimit >= BACKGROUND_TAB_LIMIT_MIN &&
    backgroundTabLimit <= BACKGROUND_TAB_LIMIT_MAX
  ) {
    merged.backgroundTabLimit = backgroundTabLimit
  }
  if (typeof sidebarVisible === 'boolean') merged.sidebarVisible = sidebarVisible
  if (
    typeof sidebarWidth === 'number' &&
    Number.isInteger(sidebarWidth) &&
    sidebarWidth >= SIDEBAR_WIDTH_MIN &&
    sidebarWidth <= SIDEBAR_WIDTH_MAX
  ) {
    merged.sidebarWidth = sidebarWidth
  }
  if (session !== undefined) merged.session = normalizeSession(session)
  const normalizedVaultExpanded = normalizeVaultExpanded(vaultExpandedByFolder)
  if (normalizedVaultExpanded !== null) merged.vaultExpandedByFolder = normalizedVaultExpanded
  return merged
}
