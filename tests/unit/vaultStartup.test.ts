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
}))

test('注册 IPC 不等待启动恢复，listVault 与 pickFolder 等待恢复完成', async () => {
  vi.resetModules()
  state.handlers.clear()
  state.showOpenDialog.mockReset()
  state.showOpenDialog.mockResolvedValue({ canceled: true, filePaths: [] })
  let resolveSettings: (value: Settings) => void = () => undefined
  state.loadSettings = () =>
    new Promise<Settings>((resolve) => {
      resolveSettings = resolve
    })

  const { registerVaultIpc } = await import('../../src/main/vault')
  registerVaultIpc()
  expect(state.handlers.has('vault:list')).toBe(true)
  expect(state.handlers.has('dialog:pick-folder')).toBe(true)

  const listPromise = state.handlers.get('vault:list')!()
  const pickPromise = state.handlers.get('dialog:pick-folder')!({ sender: null })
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
