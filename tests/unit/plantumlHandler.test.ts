import { expect, test, vi } from 'vitest'
import type { PlantUmlRenderResult } from '../../src/shared/ipc'

type RuntimeResolution =
  | { ok: true; dir: string; exePath: string }
  | { ok: false; message: string }

const state = vi.hoisted(() => ({
  handler: null as null | ((event: unknown, source: unknown) => Promise<unknown>),
  appPath: '',
  on: null as null | ((event: string, listener: () => void) => void),
  resolveCalls: 0,
  resolveResult: { ok: false, message: 'PlantUML 运行时不可用' } as RuntimeResolution,
}))

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: () => state.appPath,
    on: (event: string, listener: () => void) => {
      state.on?.(event, listener)
    },
  },
  ipcMain: {
    handle: (channel: string, handler: (event: unknown, source: unknown) => Promise<unknown>) => {
      if (channel === 'plantuml:render') state.handler = handler
    },
  },
}))

vi.mock('../../src/main/lib/plantumlRuntime', () => ({
  plantUmlCacheRoot: () => 'C:\\ProgramData\\Hypora\\plantuml',
  resolvePlantUmlRuntime: async () => {
    state.resolveCalls += 1
    return state.resolveResult
  },
}))

const { disposePlantUml, registerPlantUmlIpc } = await import('../../src/main/plantuml')

registerPlantUmlIpc()

async function invoke(source: unknown): Promise<PlantUmlRenderResult> {
  if (state.handler === null) throw new Error('PlantUML handler 未注册')
  return (await state.handler({}, source)) as PlantUmlRenderResult
}

test('注册 plantuml:render 并在启动运行时前拒绝非法源码', async () => {
  expect(typeof state.handler).toBe('function')
  expect(state.resolveCalls).toBe(0)

  const cases: Array<{ source: unknown; message: string }> = [
    { source: null, message: 'PlantUML 代码必须是字符串' },
    { source: '   ', message: 'PlantUML 代码不能为空' },
    { source: 'x'.repeat(256 * 1024 + 1), message: '不能超过 256 KiB' },
    {
      source: '@startuml\nAlice -> Bob\nnewpage\nBob -> Alice\n@enduml',
      message: '拆分为多个',
    },
    {
      source: '@startuml\n!pragma layout elk\nclass A\n@enduml',
      message: 'Smetana',
    },
  ]
  for (const item of cases) {
    const result = await invoke(item.source)
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.kind, item.message).toBe('syntax')
      expect(result.message).toContain(item.message)
    }
  }
  expect(state.resolveCalls).toBe(0)
})

test('合法源码在运行时解析失败时返回 runtime 错误', async () => {
  const callsBefore = state.resolveCalls
  state.resolveResult = { ok: false, message: 'PlantUML 运行时缺失：测试替身' }
  const result = await invoke('@startuml\nAlice -> Bob\n@enduml')
  expect(result).toEqual({ ok: false, kind: 'runtime', message: 'PlantUML 运行时缺失：测试替身' })
  expect(state.resolveCalls).toBeGreaterThan(callsBefore)
})

test('disposePlantUml 在没有活动子进程时可安全调用', () => {
  expect(() => disposePlantUml()).not.toThrow()
})
