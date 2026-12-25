import { expect, test, vi } from 'vitest'

type Settings = {
  recentDocuments: string[]
  lastFolder: string | null
  lastFileByFolder: Record<string, string>
  autoSave: boolean
}

const state = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => Promise<unknown>>(),
  showOpenDialog: vi.fn(),
  updateSettings: vi.fn(async () => undefined),
  loadSettings: null as null | (() => Promise<Settings>),
  context: {
    id: 7,
    window: {
      isDestroyed: () => false,
      webContents: { send: vi.fn() },
    },
    isPrimary: true,
    ownerId: 'primary-owner',
    folderPath: null as string | null,
    activeDocumentPath: null,
  },
}))

vi.mock('electron', () => ({
  BrowserWindow: {
    getAllWindows: () => [],
    getFocusedWindow: () => null,
    fromWebContents: () => null,
  },
  dialog: { showOpenDialog: state.showOpenDialog },
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => Promise<unknown>) => {
      state.handlers.set(channel, handler)
    },
  },
}))

vi.mock('node:fs', () => ({ watch: vi.fn() }))

vi.mock('../../src/main/settings', () => ({
  loadSettings: () => state.loadSettings!(),
  updateSettings: (patch: unknown) => state.updateSettings(patch),
  updateSettingsWith: vi.fn(async () => undefined),
}))

vi.mock('../../src/main/windowState', () => ({
  getWindowContextByWebContents: (sender: { id: number } | null) =>
    sender?.id === state.context.id ? state.context : null,
  onWindowContextDispose: vi.fn(),
}))

test('注册 IPC 不等待启动恢复，listVault 与 pickFolder 等待恢复完成', async () => {
  vi.resetModules()
  state.handlers.clear()
  state.showOpenDialog.mockReset()
  state.showOpenDialog.mockResolvedValue({ canceled: true, filePaths: [] })
  state.context.folderPath = null
  let resolveSettings: (value: Settings) => void = () => undefined
  state.loadSettings = () =>
    new Promise<Settings>((resolve) => {
      resolveSettings = resolve
    })

  const { registerVaultIpc } = await import('../../src/main/vault')
  registerVaultIpc()
  expect(state.handlers.has('vault:list')).toBe(true)
  expect(state.handlers.has('dialog:pick-folder')).toBe(true)

  const sender = { id: state.context.id }
  const listPromise = state.handlers.get('vault:list')!({ sender })
  const pickPromise = state.handlers.get('dialog:pick-folder')!({ sender })
  let listSettled = false
  void listPromise.then(() => {
    listSettled = true
  })
  await Promise.resolve()
  expect(listSettled).toBe(false)
  expect(state.showOpenDialog).not.toHaveBeenCalled()

  resolveSettings({ recentDocuments: [], lastFolder: null, lastFileByFolder: {}, autoSave: true })
  await expect(listPromise).resolves.toBeNull()
  await expect(pickPromise).resolves.toEqual({ canceled: true })
  expect(state.showOpenDialog).toHaveBeenCalledTimes(1)
})

test('没有窗口上下文时安全返回空结果或失败', async () => {
  vi.resetModules()
  state.handlers.clear()
  state.showOpenDialog.mockReset()
  state.loadSettings = async () => ({
    recentDocuments: [],
    lastFolder: null,
    lastFileByFolder: {},
    autoSave: true,
  })
  const { registerVaultIpc } = await import('../../src/main/vault')
  registerVaultIpc()

  const event = { sender: { id: 999 } }
  await expect(state.handlers.get('vault:list')!(event)).resolves.toBeNull()
  await expect(state.handlers.get('dialog:pick-folder')!(event)).resolves.toEqual({ canceled: true })
  await expect(state.handlers.get('vault:search')!(event, 'x')).resolves.toEqual({
    ok: false,
    message: '请先打开一个文件夹',
  })
  await expect(state.handlers.get('vault:create-note')!(event, 'C:\\x', 'a')).resolves.toEqual({
    ok: false,
    message: '请先打开一个文件夹',
  })
  await expect(state.handlers.get('vault:rename-entry')!(event, 'C:\\x\\a.md', 'b')).resolves.toEqual({
    ok: false,
    message: '请先打开一个文件夹',
  })
  await expect(state.handlers.get('vault:move-entry')!(event, 'C:\\x\\a.md', 'C:\\x')).resolves.toEqual({
    ok: false,
    message: '请先打开一个文件夹',
  })
  await expect(state.handlers.get('vault:delete-entry')!(event, 'C:\\x\\a.md')).resolves.toEqual({
    ok: false,
    message: '请先打开一个文件夹',
  })
  expect(state.showOpenDialog).not.toHaveBeenCalled()
})
