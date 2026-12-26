import { expect, test, vi } from 'vitest'

const state = vi.hoisted(() => ({
  readyCallback: null as null | (() => unknown),
  windowsCreated: 0,
  registerCalls: 0,
}))

vi.mock('electron', () => ({
  app: {
    whenReady: () => ({
      then: (callback: () => unknown) => {
        state.readyCallback = callback
      },
    }),
    on: vi.fn(),
  },
  BrowserWindow: class {
    webContents = {
      id: 1,
      on: vi.fn(),
      send: vi.fn(),
      setWindowOpenHandler: vi.fn(),
    }
    loadFile = vi.fn(async () => undefined)
    loadURL = vi.fn(async () => undefined)
    on = vi.fn()
    isDestroyed = () => false
    maximize = vi.fn()
    constructor() {
      state.windowsCreated += 1
    }
    static getAllWindows = () => []
    static getFocusedWindow = () => null
    static fromWebContents = () => null
  },
  dialog: { showMessageBoxSync: vi.fn() },
  ipcMain: { handle: vi.fn() },
  Menu: {
    buildFromTemplate: () => [],
    setApplicationMenu: vi.fn(),
  },
  screen: {
    getAllDisplays: () => [],
    getDisplayMatching: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }),
  },
}))

vi.mock('../../src/main/appInfo', () => ({ registerAppInfoIpc: vi.fn() }))
vi.mock('../../src/main/documents', () => ({ registerDocumentIpc: vi.fn() }))
vi.mock('../../src/main/dialogs', () => ({ registerDialogIpc: vi.fn() }))
vi.mock('../../src/main/export', () => ({ registerExportIpc: vi.fn() }))
vi.mock('../../src/main/links', () => ({
  registerLinkIpc: vi.fn(),
  hardenWindowNavigation: vi.fn(),
}))
vi.mock('../../src/main/recovery', () => ({ registerRecoveryIpc: vi.fn() }))
vi.mock('../../src/main/plantuml', () => ({ registerPlantUmlIpc: vi.fn() }))
vi.mock('../../src/main/versions', () => ({ registerVersionIpc: vi.fn() }))
vi.mock('../../src/main/windowBounds', () => ({
  initialWindowBounds: () => null,
  trackWindowBounds: vi.fn(),
  flushPendingBounds: () => Promise.resolve(),
}))
vi.mock('../../src/main/images', () => ({
  getPendingAssetsDir: () => 'C:\\HyporaPending',
  registerImageIpc: vi.fn(),
  registerImageScheme: vi.fn(),
}))
vi.mock('../../src/main/settings', () => ({ registerSettingsIpc: vi.fn() }))
vi.mock('../../src/main/vault', () => ({
  ensureVaultInitialized: vi.fn(async () => undefined),
  registerVaultIpc: () => {
    state.registerCalls += 1
    // 模拟启动恢复一直未完成（例如不可达的网络路径 stat 卡住）。
    return new Promise<void>(() => undefined)
  },
}))

test('启动恢复未完成时也立即创建窗口', async () => {
  await import('../../src/main/index')
  expect(state.readyCallback).not.toBeNull()
  state.readyCallback!()
  expect(state.registerCalls).toBe(1)
  expect(state.windowsCreated).toBe(1)
})
