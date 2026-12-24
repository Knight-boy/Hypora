import { spawn, type ChildProcess } from 'node:child_process'
import type { PlantUmlRenderResult } from '../../shared/ipc'

export const PLANTUML_ARGS = [
  '-pipe',
  '-tsvg',
  '-charset',
  'UTF-8',
  '-Playout=smetana',
  '--disable-metadata',
  '--no-error-image',
] as const

export const PLANTUML_MAX_SOURCE_BYTES = 256 * 1024
export const PLANTUML_TIMEOUT_MS = 20_000
export const PLANTUML_MAX_STDOUT_BYTES = 8 * 1024 * 1024
export const PLANTUML_MAX_STDERR_BYTES = 256 * 1024

const MAX_ERROR_LENGTH = 300
const MULTI_SVG_MESSAGE = '一个代码块只能包含一张 PlantUML 图，请拆分为多个 plantuml 代码块'
const INVALID_OUTPUT_MESSAGE = 'PlantUML 输出无效'
const KILL_FALLBACK_MS = 1000

export type PlantUmlCleanResult =
  | { ok: true; svg: string }
  | { ok: false; message: string; kind: 'syntax' | 'runtime' }

export type ProcessRunResult = {
  spawnError?: string
  code: number | null
  timedOut: boolean
  overflow: boolean
  stdout: string
  stderr: string
}

export type RunPlantUmlProcessInput = {
  command: string
  args: readonly string[]
  env: NodeJS.ProcessEnv
  source: string
  cwd?: string
  timeoutMs?: number
  maxStdoutBytes?: number
  maxStderrBytes?: number
  onChild?: (child: ChildProcess) => void
}

export function plantUmlEnv(base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {}
  for (const [key, value] of Object.entries(base)) {
    // Windows 环境变量名不区分大小写，先移除所有大小写变体，确保 SANDBOX 一定生效。
    if (key.toLowerCase() === 'plantuml_security_profile') continue
    env[key] = value
  }
  env.PLANTUML_SECURITY_PROFILE = 'SANDBOX'
  return env
}

function limitErrorLength(message: string): string {
  if (message.length <= MAX_ERROR_LENGTH) return message
  return `${message.slice(0, MAX_ERROR_LENGTH - 1)}…`
}

export function parsePlantUmlError(stderr: string): string {
  const lines = stderr
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
  if (lines.length === 0) return 'PlantUML 语法错误'

  const errorLineMatch = /Error line\s+(\d+)/i.exec(stderr)
  let lineNumber: string | null = errorLineMatch?.[1] ?? null
  let reason: string | null = null

  const errorMarkerIndex = lines.findIndex((line) => /^error$/i.test(line))
  if (errorMarkerIndex >= 0) {
    let index = errorMarkerIndex + 1
    // 标准错误块为 ERROR / <行号> / <原因>；没有 Error line 时用这里的行号兜底。
    if (index < lines.length && /^\d+$/.test(lines[index])) {
      if (lineNumber === null) lineNumber = lines[index]
      index += 1
    }
    while (index < lines.length) {
      const line = lines[index]
      if (!/^Error line\s+\d+/i.test(line)) {
        reason = line
        break
      }
      index += 1
    }
  }

  if (reason === null) {
    // 非标准输出：取第一条有效文本行，跳过 ERROR 标记、纯数字和 Error line 行。
    reason =
      lines.find(
        (line) => !/^error$/i.test(line) && !/^\d+$/.test(line) && !/^Error line\s+\d+/i.test(line),
      ) ??
      lines.find((line) => !/^error$/i.test(line)) ??
      null
  }
  if (reason === null) return 'PlantUML 语法错误'

  const message = lineNumber === null ? reason : `第 ${lineNumber} 行：${reason}`
  return limitErrorLength(message)
}

export function cleanPlantUmlOutput(stdout: string): PlantUmlCleanResult {
  const cleaned = stdout
    .replace(/<\?(?:plantuml|xml)\b[\s\S]*?\?>/gi, '')
    .trim()

  const svgRoots = cleaned.match(/(?:<svg)(?=[\s>])/gi)
  if (svgRoots !== null && svgRoots.length > 1) {
    return { ok: false, kind: 'syntax', message: MULTI_SVG_MESSAGE }
  }
  if (
    cleaned.length === 0 ||
    !cleaned.startsWith('<svg') ||
    !cleaned.endsWith('</svg>') ||
    svgRoots === null ||
    svgRoots.length !== 1
  ) {
    return { ok: false, kind: 'runtime', message: INVALID_OUTPUT_MESSAGE }
  }
  return { ok: true, svg: cleaned }
}

export function runPlantUmlProcess(input: RunPlantUmlProcessInput): Promise<ProcessRunResult> {
  const timeoutMs = input.timeoutMs ?? PLANTUML_TIMEOUT_MS
  const maxStdoutBytes = input.maxStdoutBytes ?? PLANTUML_MAX_STDOUT_BYTES
  const maxStderrBytes = input.maxStderrBytes ?? PLANTUML_MAX_STDERR_BYTES

  return new Promise<ProcessRunResult>((resolve) => {
    let settled = false
    let timedOut = false
    let overflow = false
    let spawnError: string | undefined
    let code: number | null = null
    let child: ChildProcess | null = null
    let timeoutTimer: ReturnType<typeof setTimeout> | undefined
    let killTimer: ReturnType<typeof setTimeout> | undefined
    const stdoutChunks: Buffer[] = []
    const stderrChunks: Buffer[] = []
    let stdoutBytes = 0
    let stderrBytes = 0

    const finish = (): void => {
      if (settled) return
      settled = true
      if (timeoutTimer !== undefined) clearTimeout(timeoutTimer)
      if (killTimer !== undefined) clearTimeout(killTimer)
      const result: ProcessRunResult = {
        code,
        timedOut,
        overflow,
        stdout: Buffer.concat(stdoutChunks).toString('utf8'),
        stderr: Buffer.concat(stderrChunks).toString('utf8'),
      }
      if (spawnError !== undefined) result.spawnError = spawnError
      resolve(result)
    }

    const terminate = (): void => {
      if (killTimer !== undefined) return
      if (child !== null && child.exitCode === null && child.signalCode === null) {
        try {
          child.kill()
        } catch {
          // 忽略终止失败，由兜底定时器结束
        }
      }
      // 正常情况下 kill 后很快收到 close；若子进程未退出，兜底结束避免永久挂起。
      killTimer = setTimeout(finish, KILL_FALLBACK_MS)
    }

    let spawned: ChildProcess
    try {
      spawned = spawn(input.command, [...input.args], {
        cwd: input.cwd,
        env: input.env,
        windowsHide: true,
        shell: false,
        stdio: ['pipe', 'pipe', 'pipe'],
      })
    } catch (error) {
      spawnError = error instanceof Error ? error.message : String(error)
      finish()
      return
    }
    child = spawned

    try {
      input.onChild?.(spawned)
    } catch {
      // 追踪回调异常不应影响渲染
    }

    const appendChunk = (
      chunk: Buffer | string,
      chunks: Buffer[],
      currentBytes: number,
      maxBytes: number,
    ): number | null => {
      const buffer = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk
      if (currentBytes + buffer.length > maxBytes) {
        overflow = true
        terminate()
        return null
      }
      chunks.push(buffer)
      return currentBytes + buffer.length
    }

    spawned.stdout?.on('data', (chunk: Buffer | string) => {
      if (settled || overflow) return
      const nextBytes = appendChunk(chunk, stdoutChunks, stdoutBytes, maxStdoutBytes)
      if (nextBytes !== null) stdoutBytes = nextBytes
    })
    spawned.stderr?.on('data', (chunk: Buffer | string) => {
      if (settled || overflow) return
      const nextBytes = appendChunk(chunk, stderrChunks, stderrBytes, maxStderrBytes)
      if (nextBytes !== null) stderrBytes = nextBytes
    })
    spawned.on('error', (error) => {
      if (settled) return
      spawnError = error.message
      finish()
    })
    spawned.on('close', (exitCode) => {
      if (settled) return
      code = exitCode
      finish()
    })
    spawned.stdin?.on('error', () => {
      // 子进程提前退出时写入 stdin 会触发 EPIPE，退出码与 stderr 已足够判断结果。
    })
    try {
      spawned.stdin?.end(input.source, 'utf8')
    } catch {
      // 忽略同步写入失败
    }

    timeoutTimer = setTimeout(() => {
      if (settled || overflow) return
      timedOut = true
      terminate()
    }, timeoutMs)
  })
}

function hasPlantUmlErrorOutput(stderr: string): boolean {
  return /(^|[\r\n])\s*ERROR(\s|$)/.test(stderr)
}

export function plantUmlResultFromRun(run: ProcessRunResult): PlantUmlRenderResult {
  if (run.spawnError !== undefined) {
    const detail = run.spawnError.trim()
    return {
      ok: false,
      kind: 'runtime',
      message: detail.length > 0 ? `PlantUML 启动失败：${detail}` : 'PlantUML 启动失败',
    }
  }
  if (run.timedOut) {
    return { ok: false, kind: 'runtime', message: 'PlantUML 渲染超时' }
  }
  if (run.overflow) {
    return { ok: false, kind: 'runtime', message: 'PlantUML 输出超过大小限制' }
  }
  if (run.code === 0) {
    return cleanPlantUmlOutput(run.stdout)
  }
  if (run.code === 200 || hasPlantUmlErrorOutput(run.stderr)) {
    return { ok: false, kind: 'syntax', message: parsePlantUmlError(run.stderr) }
  }
  const codeText = run.code === null ? '未知' : String(run.code)
  return { ok: false, kind: 'runtime', message: `PlantUML 进程异常退出（退出码 ${codeText}）` }
}
