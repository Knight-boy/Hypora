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
const NEWPAGE_MESSAGE =
  '一个代码块只能包含一张 PlantUML 图，不支持 newpage 多页，请拆分为多个 plantuml 代码块'
const LAYOUT_MESSAGE =
  '仅支持 PlantUML 内置的 Smetana 布局，请移除 !pragma layout 指令或改为 !pragma layout smetana'
const INVALID_OUTPUT_MESSAGE = 'PlantUML 输出无效'
const KILL_FALLBACK_MS = 1000

export type PlantUmlSourceValidation = { ok: true } | { ok: false; message: string }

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

function isIdentifierChar(code: number): boolean {
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    code === 95
  )
}

function containsNewpageToken(text: string): boolean {
  const lower = text.toLowerCase()
  let index = lower.indexOf('newpage')
  while (index !== -1) {
    const before = index > 0 ? lower.charCodeAt(index - 1) : -1
    const afterIndex = index + 'newpage'.length
    const after = afterIndex < lower.length ? lower.charCodeAt(afterIndex) : -1
    if (!isIdentifierChar(before) && !isIdentifierChar(after)) return true
    index = lower.indexOf('newpage', index + 1)
  }
  return false
}

function stripQuotedStrings(line: string): string {
  let result = ''
  let inString = false
  for (let index = 0; index < line.length; index += 1) {
    const ch = line[index]
    if (inString) {
      if (ch === '\\' && index + 1 < line.length) {
        result += '  '
        index += 1
        continue
      }
      if (ch === '"') {
        inString = false
        result += ch
      } else {
        result += ' '
      }
      continue
    }
    if (ch === '"') inString = true
    result += ch
  }
  return result
}

// 去除 PlantUML 注释但保留换行与字符串：行首 `'` 为行注释，`/' ... '/` 为块注释。
function stripPlantUmlComments(source: string): string {
  const length = source.length
  let result = ''
  let index = 0
  let lineHasCode = false
  let inString = false
  while (index < length) {
    const ch = source[index]
    if (inString) {
      result += ch
      if (ch === '\\' && index + 1 < length) {
        result += source[index + 1]
        index += 2
        continue
      }
      if (ch === '"') inString = false
      if (ch === '\n') {
        lineHasCode = false
        // 未闭合的字符串不能吞掉后续行，否则可能隐藏下一行的 newpage。
        inString = false
      }
      index += 1
      continue
    }
    if (ch === '/' && source[index + 1] === "'") {
      result += '  '
      index += 2
      while (index < length) {
        if (source[index] === "'" && source[index + 1] === '/') {
          result += '  '
          index += 2
          break
        }
        if (source[index] === '\n') {
          result += '\n'
          lineHasCode = false
        } else {
          result += ' '
        }
        index += 1
      }
      continue
    }
    if (ch === '\n') {
      result += '\n'
      lineHasCode = false
      index += 1
      continue
    }
    if (ch === "'" && !lineHasCode) {
      while (index < length && source[index] !== '\n') {
        result += ' '
        index += 1
      }
      continue
    }
    if (ch === '"') {
      inString = true
      result += ch
      lineHasCode = true
      index += 1
      continue
    }
    if (ch !== ' ' && ch !== '\t' && ch !== '\r' && ch !== '\uFEFF') lineHasCode = true
    result += ch
    index += 1
  }
  return result
}

function layoutPragmaError(line: string): string | null {
  const match = /^!\s*pragma\s+layout\b(.*)$/i.exec(line)
  if (match === null) return null
  const rest = match[1].trim()
  const value = rest === '' ? '' : (rest.split(/\s+/)[0] ?? '')
  if (value.toLowerCase() !== 'smetana') return LAYOUT_MESSAGE
  return null
}

export function validatePlantUmlSource(source: string): PlantUmlSourceValidation {
  const stripped = stripPlantUmlComments(source.replace(/^\uFEFF/, ''))
  for (const line of stripped.split(/\r?\n/)) {
    const trimmed = line.trimStart()
    if (trimmed.startsWith('!')) {
      const layoutError = layoutPragmaError(trimmed)
      if (layoutError !== null) return { ok: false, message: layoutError }
      // 预处理指令（!define/!macro/!procedure/变量赋值等）可能在展开后产生 newpage，
      // 因此指令行连字符串内容一并检查，避免通过宏或变量绕过。
      if (containsNewpageToken(trimmed)) return { ok: false, message: NEWPAGE_MESSAGE }
      continue
    }
    if (containsNewpageToken(stripQuotedStrings(line))) {
      return { ok: false, message: NEWPAGE_MESSAGE }
    }
  }
  return { ok: true }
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
