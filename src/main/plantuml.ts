import { app, ipcMain } from 'electron'
import type { ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { IPC, type PlantUmlRenderResult } from '../shared/ipc'
import {
  PLANTUML_ARGS,
  PLANTUML_MAX_SOURCE_BYTES,
  plantUmlEnv,
  plantUmlResultFromRun,
  runPlantUmlProcess,
  validatePlantUmlSource,
} from './lib/plantumlRender'
import {
  plantUmlCacheRoot,
  resolvePlantUmlRuntime,
  type PlantUmlRuntimeResolution,
} from './lib/plantumlRuntime'

type ResolvedRuntime = { dir: string; exePath: string }

let cachedRuntime: ResolvedRuntime | null = null
let queueTail: Promise<void> = Promise.resolve()
const activeChildren = new Set<ChildProcess>()

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = queueTail.then(task, task)
  queueTail = run.then(
    () => undefined,
    () => undefined,
  )
  return run
}

function runtimeSourceDirs(): string[] {
  if (app.isPackaged) return [join(process.resourcesPath, 'plantuml', 'native')]
  return [
    join(app.getAppPath(), 'resources', 'plantuml', 'native'),
    join(process.cwd(), 'resources', 'plantuml', 'native'),
  ]
}

async function resolveRuntime(): Promise<PlantUmlRuntimeResolution> {
  if (cachedRuntime !== null) return { ok: true, ...cachedRuntime }
  let failure: PlantUmlRuntimeResolution = { ok: false, message: 'PlantUML 运行时不可用' }
  for (const sourceDir of runtimeSourceDirs()) {
    const exePath = join(sourceDir, 'plantuml.exe')
    if (!existsSync(exePath)) {
      failure = { ok: false, message: `PlantUML 运行时缺失：${exePath}` }
      continue
    }
    const resolution = await resolvePlantUmlRuntime({ sourceDir, cacheRoot: plantUmlCacheRoot() })
    if (resolution.ok) {
      cachedRuntime = { dir: resolution.dir, exePath: resolution.exePath }
      return resolution
    }
    failure = resolution
  }
  return failure
}

type SourceValidation = { ok: true; source: string } | { ok: false; message: string }

function validateSource(source: unknown): SourceValidation {
  if (typeof source !== 'string') return { ok: false, message: 'PlantUML 代码必须是字符串' }
  if (source.trim() === '') return { ok: false, message: 'PlantUML 代码不能为空' }
  if (Buffer.byteLength(source, 'utf8') > PLANTUML_MAX_SOURCE_BYTES) {
    return { ok: false, message: 'PlantUML 代码不能超过 256 KiB' }
  }
  const preflight = validatePlantUmlSource(source)
  if (!preflight.ok) return { ok: false, message: preflight.message }
  return { ok: true, source }
}

async function renderPlantUml(source: unknown): Promise<PlantUmlRenderResult> {
  return enqueue(async () => {
    let child: ChildProcess | null = null
    try {
      const validation = validateSource(source)
      if (!validation.ok) return { ok: false, kind: 'syntax', message: validation.message }
      const input = validation.source
      const runtime = await resolveRuntime()
      if (!runtime.ok) return { ok: false, kind: 'runtime', message: runtime.message }
      const run = await runPlantUmlProcess({
        command: runtime.exePath,
        args: PLANTUML_ARGS,
        env: plantUmlEnv(),
        source: input,
        cwd: runtime.dir,
        onChild: (spawned) => {
          child = spawned
          activeChildren.add(spawned)
        },
      })
      return plantUmlResultFromRun(run)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return { ok: false, kind: 'runtime', message: message.length > 0 ? message : 'PlantUML 渲染失败' }
    } finally {
      if (child !== null) activeChildren.delete(child)
    }
  })
}

export function disposePlantUml(): void {
  const children = Array.from(activeChildren)
  activeChildren.clear()
  for (const child of children) {
    try {
      if (child.exitCode === null && child.signalCode === null) child.kill()
    } catch {
      // 应用退出时忽略终止失败
    }
  }
}

export function registerPlantUmlIpc(): void {
  ipcMain.handle(IPC.renderPlantUml, (_event, source: unknown): Promise<PlantUmlRenderResult> =>
    renderPlantUml(source),
  )
  app.on('will-quit', disposePlantUml)
}
