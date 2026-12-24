import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import {
  PLANTUML_ARGS,
  PLANTUML_MAX_SOURCE_BYTES,
  PLANTUML_MAX_STDERR_BYTES,
  PLANTUML_MAX_STDOUT_BYTES,
  PLANTUML_TIMEOUT_MS,
  cleanPlantUmlOutput,
  parsePlantUmlError,
  plantUmlEnv,
  plantUmlResultFromRun,
  runPlantUmlProcess,
  validatePlantUmlSource,
  type ProcessRunResult,
} from '../../src/main/lib/plantumlRender'

const SVG = '<svg xmlns="http://www.w3.org/2000/svg"><text>你好</text></svg>'

function baseRun(overrides: Partial<ProcessRunResult> = {}): ProcessRunResult {
  return { code: 0, timedOut: false, overflow: false, stdout: SVG, stderr: '', ...overrides }
}

test('导出固定的 PlantUML 参数与限制常量', () => {
  expect(PLANTUML_ARGS).toEqual([
    '-pipe',
    '-tsvg',
    '-charset',
    'UTF-8',
    '-Playout=smetana',
    '--disable-metadata',
    '--no-error-image',
  ])
  expect(PLANTUML_MAX_SOURCE_BYTES).toBe(256 * 1024)
  expect(PLANTUML_TIMEOUT_MS).toBe(20_000)
  expect(PLANTUML_MAX_STDOUT_BYTES).toBe(8 * 1024 * 1024)
  expect(PLANTUML_MAX_STDERR_BYTES).toBe(256 * 1024)
})

test('plantUmlEnv 强制使用 SANDBOX 且不修改传入对象', () => {
  const base = { PLANTUML_SECURITY_PROFILE: 'LEGACY', PATH: 'C:/bin' }
  const env = plantUmlEnv(base)
  expect(env.PLANTUML_SECURITY_PROFILE).toBe('SANDBOX')
  expect(env.PATH).toBe('C:/bin')
  expect(base.PLANTUML_SECURITY_PROFILE).toBe('LEGACY')
  expect(env).not.toBe(base)

  const lowercase = plantUmlEnv({ plantuml_security_profile: 'LEGACY', PATH: 'C:/bin' })
  expect(lowercase.PLANTUML_SECURITY_PROFILE).toBe('SANDBOX')
  expect(lowercase.plantuml_security_profile).toBeUndefined()
})

test('parsePlantUmlError 优先使用 Error line 行号并解析原因', () => {
  const stderr = 'ERROR\r\n2\r\nSyntax Error? (Assumed diagram type: class)\r\nError line 3 in standard input\r\n'
  expect(parsePlantUmlError(stderr)).toBe('第 3 行：Syntax Error? (Assumed diagram type: class)')
})

test('parsePlantUmlError 解析 include 被拒绝的错误', () => {
  const withErrorLine = 'ERROR\r\n1\r\ncannot include C:/Windows/win.ini\r\nError line 2 in standard input\r\n'
  expect(parsePlantUmlError(withErrorLine)).toBe('第 2 行：cannot include C:/Windows/win.ini')
  const withoutErrorLine = 'ERROR\n2\ncannot include secret.puml\n'
  expect(parsePlantUmlError(withoutErrorLine)).toBe('第 2 行：cannot include secret.puml')
})

test('parsePlantUmlError 对空输出和异常格式回退', () => {
  expect(parsePlantUmlError('')).toBe('PlantUML 语法错误')
  expect(parsePlantUmlError('  \r\n\t\n')).toBe('PlantUML 语法错误')
  expect(parsePlantUmlError('Some failure\nsecond line')).toBe('Some failure')
  expect(parsePlantUmlError('ERROR\n')).toBe('PlantUML 语法错误')
})

test('parsePlantUmlError 限制错误消息长度', () => {
  const reason = 'x'.repeat(1000)
  const message = parsePlantUmlError(`ERROR\r\n1\r\n${reason}\r\nError line 2 in standard input\r\n`)
  expect(message.length).toBeLessThanOrEqual(300)
  expect(message.startsWith('第 2 行：')).toBe(true)
  expect(message.endsWith('…')).toBe(true)
})

test('cleanPlantUmlOutput 清理处理指令并返回单个 SVG', () => {
  expect(cleanPlantUmlOutput(`<?plantuml 1.2026.10?>\n${SVG}\n`)).toEqual({ ok: true, svg: SVG })
  const withXml = `<?xml version="1.0" encoding="UTF-8"?>\n<?plantuml 1.2026.10?>\n  ${SVG}  `
  expect(cleanPlantUmlOutput(withXml)).toEqual({ ok: true, svg: SVG })
})

test('cleanPlantUmlOutput 清理 plantuml-src 元数据指令并返回单个 SVG', () => {
  const withSrc = `<?plantuml-src 5B...?>${SVG}`
  expect(cleanPlantUmlOutput(withSrc)).toEqual({ ok: true, svg: SVG })
  const withXmlAndSrc = `<?xml version="1.0" encoding="UTF-8"?>\n<?plantuml-src anything?>\n${SVG}\n`
  expect(cleanPlantUmlOutput(withXmlAndSrc)).toEqual({ ok: true, svg: SVG })
})

test('cleanPlantUmlOutput 拒绝多张拼接的 SVG', () => {
  const result = cleanPlantUmlOutput(`${SVG}${SVG}`)
  expect(result).toMatchObject({ ok: false, kind: 'syntax' })
  if (!result.ok) expect(result.message).toContain('拆分为多个')
})

test('validatePlantUmlSource 拒绝 newpage（含缩进与大小写）', () => {
  for (const source of [
    '@startuml\nAlice -> Bob\nnewpage\nBob -> Alice\n@enduml',
    '@startuml\nAlice -> Bob\n   newpage\nBob -> Alice\n@enduml',
    '@startuml\nAlice -> Bob\nNewPage\nBob -> Alice\n@enduml',
    '@startuml\n!define NEXT newpage\nAlice -> Bob\nNEXT\n@enduml',
    '@startuml\n!$np = "newpage"\nAlice -> Bob\n$np\n@enduml',
    '@startuml\n!macro PAGINATE\nnewpage\n!endmacro\nAlice -> Bob\n@enduml',
    '@startuml\nAlice -> Bob : 请使用 newpage 分页\n@enduml',
  ]) {
    const result = validatePlantUmlSource(source)
    expect(result.ok, source).toBe(false)
    if (!result.ok) {
      expect(result.message).toContain('拆分为多个')
      expect(result.message).toContain('newpage')
    }
  }
})

test('validatePlantUmlSource 忽略注释与字符串中的 newpage', () => {
  for (const source of [
    "@startuml\n' newpage\nAlice -> Bob\n@enduml",
    "@startuml\n   '  newpage 可以出现在行注释中\nAlice -> Bob\n@enduml",
    "@startuml\n/' newpage '/\nAlice -> Bob\n@enduml",
    "@startuml\n/' 多行注释\nnewpage\n'/\nAlice -> Bob\n@enduml",
    '@startuml\nAlice -> Bob : "newpage"\n@enduml',
    '@startuml\nAlice -> newpage_helper : newpage_not_keyword\n@enduml',
    '@startuml\n!pragma layout smetana\nAlice -> Bob\n@enduml',
    '@startuml\n!pragma layout SMETANA\nAlice -> Bob\n@enduml',
    '@startuml\n\' !pragma layout elk\nAlice -> Bob\n@enduml',
    '@startuml\n/\' !pragma layout elk \'/\nAlice -> Bob\n@enduml',
  ]) {
    expect(validatePlantUmlSource(source), source).toEqual({ ok: true })
  }
})

test('validatePlantUmlSource 拒绝非 smetana 的 layout pragma', () => {
  for (const source of [
    '@startuml\n!pragma layout elk\nclass A\n@enduml',
    '@startuml\n  !pragma layout dot\nclass A\n@enduml',
    '@startuml\n!PRAGMA LAYOUT ELK\nclass A\n@enduml',
    '@startuml\n!pragma layout\nclass A\n@enduml',
  ]) {
    const result = validatePlantUmlSource(source)
    expect(result.ok, source).toBe(false)
    if (!result.ok) {
      expect(result.message).toContain('Smetana')
      expect(result.message).toContain('!pragma layout smetana')
    }
  }
})

test('cleanPlantUmlOutput 对空输出、HTML 和未闭合输出返回运行时错误', () => {
  const invalid = [
    '',
    '   ',
    '<html><body>error</body></html>',
    '<svg><text>incomplete</text>',
    '<svg></svg><p></p>',
    '<?plantuml 1.2026.10?>',
  ]
  for (const stdout of invalid) {
    expect(cleanPlantUmlOutput(stdout)).toEqual({ ok: false, kind: 'runtime', message: 'PlantUML 输出无效' })
  }
})

test('runPlantUmlProcess 启动 Node 脚本并收集 stdout 与退出码', async () => {
  const result = await runPlantUmlProcess({
    command: process.execPath,
    args: ['-e', 'process.stdout.write("<svg>ok</svg>")'],
    env: process.env,
    source: '',
    timeoutMs: 5000,
  })
  expect(result.spawnError).toBeUndefined()
  expect(result.code).toBe(0)
  expect(result.timedOut).toBe(false)
  expect(result.overflow).toBe(false)
  expect(result.stdout).toBe('<svg>ok</svg>')
  expect(result.stderr).toBe('')
})

test('runPlantUmlProcess 通过 stdin 传入源码', async () => {
  const result = await runPlantUmlProcess({
    command: process.execPath,
    args: [
      '-e',
      'let data = ""; process.stdin.setEncoding("utf8"); process.stdin.on("data", (chunk) => { data += chunk }); process.stdin.on("end", () => { process.stdout.write(data) })',
    ],
    env: process.env,
    source: '你好 PlantUML',
    timeoutMs: 5000,
  })
  expect(result.code).toBe(0)
  expect(result.stdout).toBe('你好 PlantUML')
})

test('runPlantUmlProcess 捕获非零退出码与 stderr', async () => {
  const result = await runPlantUmlProcess({
    command: process.execPath,
    args: [
      '-e',
      'process.stderr.write("ERROR\\n1\\nSyntax Error?\\nError line 2 in standard input\\n"); process.exit(200)',
    ],
    env: process.env,
    source: '',
    timeoutMs: 5000,
  })
  expect(result.code).toBe(200)
  expect(result.stderr).toContain('Syntax Error?')
  expect(result.stdout).toBe('')
})

test('runPlantUmlProcess 在超时和输出超限时终止子进程', async () => {
  const started = Date.now()
  const hang = await runPlantUmlProcess({
    command: process.execPath,
    args: ['-e', 'setInterval(() => {}, 1000)'],
    env: process.env,
    source: '',
    timeoutMs: 200,
  })
  expect(hang.timedOut).toBe(true)
  expect(Date.now() - started).toBeLessThan(5000)

  const flood = await runPlantUmlProcess({
    command: process.execPath,
    args: ['-e', 'process.stdout.write("x".repeat(4096)); setInterval(() => {}, 1000)'],
    env: process.env,
    source: '',
    maxStdoutBytes: 32,
  })
  expect(flood.overflow).toBe(true)

  const stderrFlood = await runPlantUmlProcess({
    command: process.execPath,
    args: ['-e', 'process.stderr.write("e".repeat(4096)); setInterval(() => {}, 1000)'],
    env: process.env,
    source: '',
    maxStderrBytes: 32,
  })
  expect(stderrFlood.overflow).toBe(true)
})

test('runPlantUmlProcess 在命令不存在时返回 spawnError', async () => {
  const result = await runPlantUmlProcess({
    command: join(tmpdir(), 'hypora-missing-plantuml-command.exe'),
    args: [],
    env: process.env,
    source: '',
    timeoutMs: 5000,
  })
  expect(result.spawnError).toBeTruthy()
  expect(result.code).toBeNull()
  expect(result.timedOut).toBe(false)
})

test('runPlantUmlProcess 通过 onChild 暴露子进程', async () => {
  let calls = 0
  let childPid: number | undefined
  const result = await runPlantUmlProcess({
    command: process.execPath,
    args: ['-e', 'process.stdout.write("<svg></svg>")'],
    env: process.env,
    source: '',
    timeoutMs: 5000,
    onChild: (child) => {
      calls += 1
      childPid = child.pid
    },
  })
  expect(calls).toBe(1)
  expect(typeof childPid).toBe('number')
  expect(result.code).toBe(0)
})

test('plantUmlResultFromRun 把退出码 200 映射为语法错误', () => {
  const result = plantUmlResultFromRun(
    baseRun({
      code: 200,
      stdout: '',
      stderr: 'ERROR\r\n1\r\ncannot include C:/Windows/win.ini\r\nError line 2 in standard input\r\n',
    }),
  )
  expect(result).toEqual({ ok: false, kind: 'syntax', message: '第 2 行：cannot include C:/Windows/win.ini' })
})

test('plantUmlResultFromRun 将非 200 退出但带 ERROR 的 stderr 也归为语法错误', () => {
  const result = plantUmlResultFromRun(
    baseRun({ code: 1, stdout: '', stderr: 'ERROR\n1\nSome PlantUML failure\n' }),
  )
  expect(result).toEqual({ ok: false, kind: 'syntax', message: '第 1 行：Some PlantUML failure' })
})

test('plantUmlResultFromRun 将超时、溢出、启动失败与异常退出归为运行时错误', () => {
  const cases: ProcessRunResult[] = [
    baseRun({ code: null, timedOut: true, stdout: '', stderr: '' }),
    baseRun({ code: null, overflow: true, stdout: '', stderr: '' }),
    baseRun({ code: null, spawnError: 'spawn plantuml.exe ENOENT', stdout: '', stderr: '' }),
    baseRun({ code: 1, stdout: '', stderr: 'UnsatisfiedLinkError: No awt in java.library.path' }),
  ]
  for (const run of cases) {
    const result = plantUmlResultFromRun(run)
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.kind).toBe('runtime')
      expect(result.message.length).toBeGreaterThan(0)
    }
  }
})

test('plantUmlResultFromRun 对成功退出按输出校验分类', () => {
  expect(plantUmlResultFromRun(baseRun())).toEqual({ ok: true, svg: SVG })

  const multi = plantUmlResultFromRun(baseRun({ stdout: `${SVG}${SVG}` }))
  expect(multi).toMatchObject({ ok: false, kind: 'syntax' })
  if (!multi.ok) expect(multi.message).toContain('拆分为多个')

  expect(plantUmlResultFromRun(baseRun({ stdout: '<html>error</html>' }))).toEqual({
    ok: false,
    kind: 'runtime',
    message: 'PlantUML 输出无效',
  })
  expect(plantUmlResultFromRun(baseRun({ code: 200, stdout: '', stderr: '' }))).toEqual({
    ok: false,
    kind: 'syntax',
    message: 'PlantUML 语法错误',
  })
})
