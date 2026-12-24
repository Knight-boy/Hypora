import { _electron as electron } from 'playwright'
import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { inflateRawSync } from 'node:zlib'

function assert(condition, message) {
  if (!condition) throw new Error(`SMOKE FAIL: ${message}`)
}

function readZipEntries(buffer) {
  const entries = new Map()
  let offset = 0
  while (offset + 30 <= buffer.length && buffer.readUInt32LE(offset) === 0x04034b50) {
    const method = buffer.readUInt16LE(offset + 8)
    const compressedSize = buffer.readUInt32LE(offset + 18)
    const nameLength = buffer.readUInt16LE(offset + 26)
    const extraLength = buffer.readUInt16LE(offset + 28)
    const name = buffer.subarray(offset + 30, offset + 30 + nameLength).toString('utf8')
    const dataStart = offset + 30 + nameLength + extraLength
    const data = buffer.subarray(dataStart, dataStart + compressedSize)
    entries.set(name, method === 8 ? inflateRawSync(data) : Buffer.from(data))
    offset = dataStart + compressedSize
  }
  return entries
}

const root = path.resolve(process.cwd())
const exe = process.env.HYPORA_SMOKE_EXE
  ? path.resolve(process.env.HYPORA_SMOKE_EXE)
  : path.join(root, 'dist', 'win-unpacked', 'Hypora.exe')
const work = await fs.mkdtemp(path.join(os.tmpdir(), 'hypora-packaged-smoke-'))
const userData = path.join(work, 'user-data')
const file = path.join(work, 'note.md')
const target = path.join(work, 'smoke.docx')
await fs.mkdir(path.join(work, 'assets'), { recursive: true })
await fs.copyFile(
  path.join(root, 'tests', 'fixtures', 'export', 'assets', 'dot.png'),
  path.join(work, 'assets', 'dot.png'),
)
await fs.writeFile(
  file,
  [
    '# 冒烟标题',
    '',
    '正文**粗体**。',
    '',
    '| 列 | 值 |',
    '| --- | ---: |',
    '| 甲 | 1 |',
    '',
    '行内公式 $a^2$。',
    '',
    '$$',
    'E = mc^2',
    '$$',
    '',
    '```mermaid',
    'graph TD',
    '  A --> B',
    '```',
    '',
    '```plantuml',
    '@startuml',
    'Alice -> 张三 : 你好',
    '张三 --> Alice : 收到',
    '@enduml',
    '```',
    '',
    '![点](assets/dot.png)',
    '',
  ].join('\n'),
  'utf8',
)

let app
try {
  app = await electron.launch({ executablePath: exe, args: [`--user-data-dir=${userData}`, file] })
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBoxSync = () => 1
  })
  const page = await app.firstWindow()
  await page.waitForFunction(() => document.title === 'note - Hypora', null, { timeout: 20000 })
  await page.locator('#app .ProseMirror').waitFor({ state: 'visible' })
  await page.locator('#app .ProseMirror h1', { hasText: '冒烟标题' }).waitFor({ timeout: 10000 })
  const plantumlImage = page.locator(
    '#app .ProseMirror .hypora-code-block.is-plantuml .hypora-code-display img',
  )
  await plantumlImage.waitFor({ state: 'visible', timeout: 30000 })
  const plantumlSrc = await plantumlImage.getAttribute('src')
  const plantumlPrefix = 'data:image/svg+xml;base64,'
  assert(
    typeof plantumlSrc === 'string' && plantumlSrc.startsWith(plantumlPrefix),
    'plantuml image is not an SVG data URL',
  )
  const plantumlSvg = Buffer.from(plantumlSrc.slice(plantumlPrefix.length), 'base64').toString('utf8')
  assert(
    plantumlSvg.includes('张三') || plantumlSvg.includes('你好'),
    'plantuml SVG missing Chinese labels',
  )
  console.log(`plantuml: ok (diagram rendered at ${exe})`)

  await app.evaluate(({ dialog }, docxTarget) => {
    globalThis.__saveOptions = null
    dialog.showSaveDialog = async (...args) => {
      globalThis.__saveOptions = args[args.length - 1]
      return { canceled: false, filePath: docxTarget }
    }
  }, target)
  await app.evaluate(({ Menu }) =>
    Menu.getApplicationMenu()?.getMenuItemById('export-word')?.click(),
  )
  const deadline = Date.now() + 60000
  let exported = false
  while (Date.now() < deadline) {
    try {
      if ((await fs.stat(target)).size > 0) {
        exported = true
        break
      }
    } catch {
      // 等待导出文件出现
    }
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  assert(exported, 'docx file was not written')
  const docx = await fs.readFile(target)
  assert(docx.subarray(0, 2).toString('latin1') === 'PK', 'docx is not a zip archive')
  const entries = readZipEntries(docx)
  assert(entries.has('word/document.xml'), 'missing word/document.xml')
  const documentXml = entries.get('word/document.xml').toString('utf8')
  assert(documentXml.includes('冒烟标题'), 'document.xml missing heading text')
  const media = [...entries.keys()].filter((name) => name.startsWith('word/media/'))
  const snapshots = media.filter((name) => name.startsWith('word/media/snapshot'))
  assert(
    snapshots.length >= 4,
    `expected >= 4 snapshot images (inline math, math block, Mermaid, PlantUML), got ${snapshots.length}`,
  )
  for (const name of snapshots) {
    const png = entries.get(name)
    assert(png.subarray(0, 4).toString('latin1') === '\x89PNG', `${name} is not a PNG`)
  }
  assert(media.some((name) => name.startsWith('word/media/image')), 'missing embedded image')
  const windowsAfterExport = await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().length,
  )
  assert(windowsAfterExport === 1, `expected 1 window after export, got ${windowsAfterExport}`)
  console.log(
    `word export: ok (${media.length} media files, ${snapshots.length} snapshots including PlantUML)`,
  )

  await app.evaluate(({ BrowserWindow }) => {
    const g = globalThis
    g.__printCalls = []
    const proto = Object.getPrototypeOf(BrowserWindow.getAllWindows()[0].webContents)
    proto.print = function (options, callback) {
      g.__printCalls.push({ options, url: this.getURL() })
      callback(true)
    }
  })
  await app.evaluate(({ Menu }) =>
    Menu.getApplicationMenu()?.getMenuItemById('print-document')?.click(),
  )
  const printDeadline = Date.now() + 15000
  let printCalls = []
  while (Date.now() < printDeadline) {
    printCalls = await app.evaluate(() => globalThis.__printCalls)
    if (printCalls.length >= 1) break
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  assert(printCalls.length === 1, `expected 1 print call, got ${printCalls.length}`)
  assert(printCalls[0].options.printBackground === true, 'printBackground was not enabled')
  await new Promise((resolve) => setTimeout(resolve, 300))
  const windowsAfterPrint = await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().length,
  )
  assert(windowsAfterPrint === 1, `expected 1 window after print, got ${windowsAfterPrint}`)
  console.log('print: ok (1 call, no leftover window)')
  console.log('PACKAGED SMOKE PASSED')
} finally {
  if (app) await app.close().catch(() => {})
  await fs.rm(work, { recursive: true, force: true }).catch(() => {})
}
