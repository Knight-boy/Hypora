# Word 导出与打印实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 新增内置 `.docx` 导出（零新依赖）与系统打印（`Ctrl+Shift+P`），内容与现有 HTML/PDF 导出一致。

**Architecture:** 现有 `buildExportDocument` 产出独立 HTML；渲染进程把正文 HTML 转成 `DocxModel`（共享纯类型），主进程校验后栅格化公式/Mermaid/其他图片为 PNG，手写 OOXML 并用 `node:zlib` 打包成 ZIP 写出。打印复用同一份导出 HTML，在隐藏窗口调用 `webContents.print`。

**Tech Stack:** Electron + React + TypeScript + remark/unified（现有）+ Vitest + Playwright；不新增依赖。

**Spec:** `docs/superpowers/specs/2026-12-22-word-export-print-design.md`

## Global Constraints

- 仅 UTF-8、保留 BOM、拒绝非 UTF-8、“不动就不变”；唯一最终用户，不丢数据优先，界面中文。
- 代码与提交英文；提交前缀 `feat:`/`fix:`/`test:`/`chore:`/`docs:`；不合并分支；直接在主分支工作；推送 `origin/main` 已授权。
- 未经允许不运行 `npm install`；本批不新增依赖。
- 每任务先写失败测试并确认失败，再实现、验证、提交。
- `Ctrl+P` 保持“快速打开”；打印用 `Ctrl+Shift+P`。
- 非目标：OMML 原生公式、可编辑图表、目录域、`.doc`/RTF/ePub/LaTeX、Pandoc、打印预览窗口。

## Review Focus

1. 快照栅格化产生空白/无效 PNG、或快照 HTML 带脚本/事件属性执行 → Task 1 校验拒绝脚本与事件；Task 6 空图/超时/无效尺寸报错并销毁窗口；Task 7 e2e 校验导出的快照 PNG 尺寸有效。
2. 畸形或超大模型、含 XML 特殊字符的文本/链接弄坏 `.docx` → Task 1 校验上限与类型；Task 4 用 XML 解析器验证良构并断言转义后文本一致。
3. 表格单元格、列表项、标题里的行内公式/图片丢失或被拆散 → Task 4/Task 5 断言这些位置仍保留行内 `w:drawing`/snapshot 且文字顺序不变。
4. 打印取消、失败或关闭后残留隐藏窗口/临时文件，或把取消当失败提示 → Task 8 e2e 断言取消无提示、失败有“打印失败”提示、任何结果后窗口数仍为 1。
5. 菜单加速器与预加载快捷键同时触发导致打印两次，或 `Ctrl+P` 快速打开回归 → Task 8 e2e 断言 `Ctrl+Shift+P` 只调用一次打印、`Ctrl+P` 仍打开快速打开且不打印。

---

### Task 1: 共享 Docx 模型与请求校验

**Files:**
- Create: `src/shared/docx.ts`
- Create: `src/main/lib/docxValidation.ts`
- Test: `tests/unit/docxShared.test.ts`
- Test: `tests/unit/docxValidation.test.ts`

**Interfaces:**
- Produces（`src/shared/docx.ts`）:
  - `DOCX_SNAPSHOT_SCALE = 2`
  - `DocxSnapshotKind = 'math' | 'mathBlock' | 'mermaid' | 'raster'`
  - `DocxTextRun = { type: 'text'; text: string; bold?; italic?; underline?; strike?; code?; highlight?; sup?; sub?; link?: string; color?: string }`（布尔字段均为可选 `boolean`）
  - `DocxSnapshot = { kind: DocxSnapshotKind; html: string; alt: string }`
  - `DocxSnapshotData = DocxSnapshot & { type: 'snapshot' }`
  - `DocxInline = DocxTextRun | { type: 'image'; dataUrl: string; alt?: string } | DocxSnapshotData`
  - `DocxAlign = 'left' | 'center' | 'right'`
  - `DocxParagraphStyle = 'normal' | 'quote' | 'footnote'`
  - `DocxListItem = { inlines: DocxInline[]; checked?: boolean; level?: number }`
  - `DocxTableRow = { header: boolean; cells: DocxInline[][] }`
  - `DocxCodeColor = { start: number; end: number; color: string }`
  - `DocxImageBlock = { type: 'image'; dataUrl: string; alt?: string }`
  - `DocxSnapshotBlock = DocxSnapshot & { type: 'snapshot' }`
  - `DocxSnapshotNode = DocxSnapshotData | DocxSnapshotBlock`
  - `DocxBlock = { type: 'paragraph'; style?: DocxParagraphStyle; inlines: DocxInline[] } | { type: 'heading'; level: 1|2|3|4|5|6; inlines: DocxInline[] } | { type: 'code'; text: string; colors?: DocxCodeColor[] } | { type: 'list'; ordered: boolean; start?: number; items: DocxListItem[] } | { type: 'table'; align?: (DocxAlign | null)[]; rows: DocxTableRow[] } | DocxImageBlock | DocxSnapshotBlock | { type: 'hr' }`
  - `DocxModel = { blocks: DocxBlock[] }`
  - `collectSnapshots(model: DocxModel): DocxSnapshotNode[]`：按文档出现顺序返回块级与行内 snapshot 引用（同一对象引用，供 `Map` 查找）。
- Produces（`src/main/lib/docxValidation.ts`）:
  - `DocxExportRequest = { model: DocxModel; defaultName: string; directory?: string }`
  - `parseDocxExportRequest(value: unknown): DocxExportRequest | null`
  - 上限常量（不导出）：blocks ≤ 20000、全部内联/行/单元格节点总数 ≤ 200000、文本总字符 ≤ 2,000,000、snapshot ≤ 500 且单个 `html` ≤ 1,000,000 字符、图片 dataUrl ≤ 30,000,000 字符、code colors ≤ 10000、链接 ≤ 2048 字符。
  - `image.dataUrl` 必须以 `data:image/(png|jpeg|gif);base64,` 开头；`snapshot.html` 不得匹配 `/<script\b/i`、`/\son[a-z]+\s*=/i`、`/javascript:/i`；`link` 只允许 `http://`、`https://`、`mailto:`（不区分大小写）；`color` 匹配 `/^#[0-9a-fA-F]{6}$/`；`heading.level` 为 1–6 整数；枚举字段必须合法；`style`/`align`/`colors` 校验通过。

- [ ] **Step 1: 写失败的单测**

`tests/unit/docxShared.test.ts`：

```ts
import { expect, test } from 'vitest'
import { collectSnapshots, type DocxModel, type DocxSnapshotData, type DocxSnapshotBlock } from '../../src/shared/docx'

test('collectSnapshots 按出现顺序返回块级与行内快照引用', () => {
  const inlineSnap: DocxSnapshotData = { type: 'snapshot', kind: 'math', html: '<p>1</p>', alt: '公式' }
  const blockSnap: DocxSnapshotBlock = { type: 'snapshot', kind: 'mermaid', html: '<p>2</p>', alt: 'Mermaid 图表' }
  const model: DocxModel = {
    blocks: [
      { type: 'heading', level: 1, inlines: [{ type: 'text', text: '标' }, inlineSnap] },
      { type: 'list', ordered: false, items: [{ inlines: [{ type: 'text', text: '项' }] }] },
      blockSnap,
      { type: 'table', rows: [{ header: false, cells: [[{ type: 'text', text: 'x' }]] }] },
    ],
  }
  const snaps = collectSnapshots(model)
  expect(snaps).toHaveLength(2)
  expect(snaps[0]).toBe(inlineSnap)
  expect(snaps[1]).toBe(blockSnap)
})
```

`tests/unit/docxValidation.test.ts`：

```ts
import { expect, test } from 'vitest'
import { parseDocxExportRequest } from '../../src/main/lib/docxValidation'
import type { DocxBlock } from '../../src/shared/docx'

const paragraph = (text = 'x'): DocxBlock => ({ type: 'paragraph', inlines: [{ type: 'text', text }] })
const request = (model = { blocks: [paragraph()] }) => ({ model, defaultName: 'note.docx' })

test('接受合法请求', () => {
  expect(parseDocxExportRequest(request())).not.toBeNull()
  const rich = { blocks: [{ type: 'table', align: ['right', null], rows: [{ header: true, cells: [[{ type: 'text', text: 'a', bold: true, link: 'https://example.com' }]] }] }] }
  expect(parseDocxExportRequest({ model: rich, defaultName: 'a.docx', directory: 'C:\\Notes' })).not.toBeNull()
})

test('拒绝畸形字段与非法协议', () => {
  expect(parseDocxExportRequest(null)).toBeNull()
  expect(parseDocxExportRequest({ model: { blocks: [] }, defaultName: '' })).toBeNull()
  expect(parseDocxExportRequest({ model: { blocks: [{ type: 'heading', level: 7, inlines: [] }] }, defaultName: 'a' })).toBeNull()
  expect(parseDocxExportRequest({ model: { blocks: [{ type: 'paragraph', inlines: [{ type: 'text', text: 'x', link: 'javascript:alert(1)' }] }] }, defaultName: 'a' })).toBeNull()
  expect(parseDocxExportRequest({ model: { blocks: [{ type: 'paragraph', inlines: [{ type: 'text', text: 'x', color: 'red' }] }] }, defaultName: 'a' })).toBeNull()
})

test('拒绝非 data 图片与带脚本/事件属性的快照', () => {
  const badImage = { blocks: [{ type: 'image', dataUrl: 'https://x/y.png' }] }
  expect(parseDocxExportRequest({ model: badImage, defaultName: 'a' })).toBeNull()
  const svgAsImage = { blocks: [{ type: 'image', dataUrl: 'data:image/svg+xml;base64,PHN2Zz4=' }] }
  expect(parseDocxExportRequest({ model: svgAsImage, defaultName: 'a' })).toBeNull()
  const script = { blocks: [{ type: 'snapshot', kind: 'math', html: '<script>alert(1)</script>', alt: '公式' }] }
  expect(parseDocxExportRequest({ model: script, defaultName: 'a' })).toBeNull()
  const handler = { blocks: [{ type: 'snapshot', kind: 'mermaid', html: '<div onerror="x"></div>', alt: '图' }] }
  expect(parseDocxExportRequest({ model: handler, defaultName: 'a' })).toBeNull()
})

test('拒绝超限模型与文本', () => {
  expect(parseDocxExportRequest({ model: { blocks: Array.from({ length: 20001 }, () => paragraph()) }, defaultName: 'a' })).toBeNull()
  expect(parseDocxExportRequest({ model: { blocks: [paragraph('x'.repeat(2_000_001))] }, defaultName: 'a' })).toBeNull()
})
```

- [ ] **Step 2: 运行确认失败**：`npx vitest run tests/unit/docxShared.test.ts tests/unit/docxValidation.test.ts`（模块不存在 / 导入失败）。
- [ ] **Step 3: 实现**：`src/shared/docx.ts` 定义类型与 `collectSnapshots`（递归遍历 blocks/inlines/items/rows/cells）；`src/main/lib/docxValidation.ts` 做逐字段类型/枚举/上限校验，返回原对象（类型断言）或 `null`。不引入新文件依赖。
- [ ] **Step 4: 运行确认通过**：`npx vitest run tests/unit/docxShared.test.ts tests/unit/docxValidation.test.ts`。
- [ ] **Step 5: 提交** `feat: add docx document model and validation`

---

### Task 2: ZIP 打包器与测试用读取器

**Files:**
- Create: `src/main/lib/zip.ts`
- Create: `tests/helpers/zipReader.ts`
- Test: `tests/unit/zip.test.ts`

**Interfaces:**
- Produces（`src/main/lib/zip.ts`）:
  - `ZipEntry = { name: string; data: Uint8Array }`
  - `createZip(entries: ZipEntry[]): Buffer`
- Produces（`tests/helpers/zipReader.ts`，仅测试用）:
  - `readZip(buffer: Buffer): Map<string, Buffer>`：按本地文件头顺序读取，支持 method 0（stored）与 8（deflate），校验 CRC 可省略。

- [ ] **Step 1: 写失败的单测**

`tests/unit/zip.test.ts`：

```ts
import { expect, test } from 'vitest'
import { createZip } from '../../src/main/lib/zip'
import { readZip } from '../helpers/zipReader'

test('createZip 打包多个文件并能被读回', () => {
  const big = '重复内容'.repeat(5000)
  const zip = createZip([
    { name: '[Content_Types].xml', data: Buffer.from('<Types/>', 'utf8') },
    { name: 'word/document.xml', data: Buffer.from(`<w:t>${big}</w:t>`, 'utf8') },
    { name: 'empty.txt', data: new Uint8Array() },
  ])
  expect(zip.subarray(0, 2).toString('latin1')).toBe('PK')
  const files = readZip(zip)
  expect([...files.keys()]).toEqual(['[Content_Types].xml', 'word/document.xml', 'empty.txt'])
  expect(files.get('[Content_Types].xml')?.toString('utf8')).toBe('<Types/>')
  expect(files.get('word/document.xml')?.toString('utf8')).toBe(`<w:t>${big}</w:t>`)
  expect(files.get('empty.txt')?.length).toBe(0)
})
```

`tests/helpers/zipReader.ts`：解析本地文件头（签名 `0x04034b50`、flags、method、压缩/未压缩长度、文件名长度、extra 长度），`method === 8` 用 `node:zlib` 的 `inflateRawSync`；直到遇到中央目录签名 `0x02014b50` 停止。

- [ ] **Step 2: 运行确认失败**：`npx vitest run tests/unit/zip.test.ts`。
- [ ] **Step 3: 实现**：`createZip` 用 `node:zlib` 的 `deflateRawSync` 与自实现 CRC32；写本地文件头（flags `0x0800` UTF-8、version 20）、中央目录、EOCD；固定修改时间（如 2026-01-01 的 DOS 日期）避免测试抖动。
- [ ] **Step 4: 运行确认通过**，并 `npm run build` 确认类型检查。
- [ ] **Step 5: 提交** `feat: add zip writer for docx packages`

---

### Task 3: 图片 data URL 解码与尺寸解析

**Files:**
- Create: `src/main/lib/imageSize.ts`
- Test: `tests/unit/imageSize.test.ts`

**Interfaces:**
- Produces:
  - `ImageMime = 'png' | 'jpeg' | 'gif'`
  - `DecodedImage = { mime: ImageMime; data: Buffer; width: number; height: number }`
  - `parseImageSize(data: Uint8Array, mime: ImageMime): { width: number; height: number } | null`
  - `decodeImageDataUrl(dataUrl: string): DecodedImage | null`：只接受 `data:image/(png|jpeg|gif);base64,<base64>`，base64 解码后校验尺寸解析成功。

- [ ] **Step 1: 写失败的单测**

`tests/unit/imageSize.test.ts`：

```ts
import { expect, test } from 'vitest'
import { decodeImageDataUrl, parseImageSize } from '../../src/main/lib/imageSize'

function pngHeader(width: number, height: number): Buffer {
  const b = Buffer.alloc(33)
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0)
  b.writeUInt32BE(13, 8); b.write('IHDR', 12, 'ascii')
  b.writeUInt32BE(width, 16); b.writeUInt32BE(height, 20)
  b[24] = 8; b[25] = 6
  return b
}

test('解析 PNG / GIF / JPEG 尺寸', () => {
  expect(parseImageSize(pngHeader(16, 20), 'png')).toEqual({ width: 16, height: 20 })
  const gif = Buffer.from('GIF89a\x10\x00\x20\x00', 'latin1')
  expect(parseImageSize(gif, 'gif')).toEqual({ width: 16, height: 32 })
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x20, 0x00, 0x10, 0x01, 0x01, 0x11, 0x00, 0xff, 0xd9])
  expect(parseImageSize(jpeg, 'jpeg')).toEqual({ width: 16, height: 32 })
  expect(parseImageSize(Buffer.from('bad'), 'png')).toBeNull()
  expect(parseImageSize(pngHeader(0, 20), 'png')).toBeNull()
})

test('decodeImageDataUrl 只接受 png/jpeg/gif 的 base64 data URL', () => {
  const dataUrl = `data:image/png;base64,${pngHeader(8, 9).toString('base64')}`
  expect(decodeImageDataUrl(dataUrl)).toMatchObject({ mime: 'png', width: 8, height: 9 })
  expect(decodeImageDataUrl('https://example.com/a.png')).toBeNull()
  expect(decodeImageDataUrl('data:image/svg+xml;base64,PHN2Zz4=')).toBeNull()
  expect(decodeImageDataUrl('data:image/png;base64,AAAA')).toBeNull()
})
```

- [ ] **Step 2: 运行确认失败**：`npx vitest run tests/unit/imageSize.test.ts`。
- [ ] **Step 3: 实现**：PNG 校验 8 字节签名与 `IHDR`，宽高在偏移 16/20 大端；GIF 偏移 6/8 小端；JPEG 从偏移 2 遍历标记，读取 SOF0/1/2（`0xC0`–`0xC2`）段内的高度/宽度；JPEG 跳过填充字节 `0xFF`；尺寸为 0 返回 `null`。
- [ ] **Step 4: 运行确认通过**。
- [ ] **Step 5: 提交** `feat: parse docx image dimensions`

---

### Task 4: DOCX 组装

**Files:**
- Create: `src/main/lib/docxWriter.ts`
- Test: `tests/unit/docxWriter.test.ts`

**Interfaces:**
- Consumes：Task 1 的全部模型类型与 `collectSnapshots`、`DOCX_SNAPSHOT_SCALE`；Task 2 的 `ZipEntry`；Task 3 的 `decodeImageDataUrl`、`parseImageSize`。
- Produces:
  - `DocxBuildAssets = { snapshotPngs: Map<DocxSnapshotNode, Buffer> }`
  - `buildDocxEntries(model: DocxModel, assets: DocxBuildAssets): ZipEntry[]`
  - 包内固定有 `[Content_Types].xml`、`_rels/.rels`、`word/document.xml`、`word/styles.xml`、`word/numbering.xml`、`word/_rels/document.xml.rels`；图片写入 `word/media/imageN.(png|jpeg|gif)`，快照写入 `word/media/snapshotN.png`。
  - XML 规则：所有文本/属性经 `escapeXml`（`& < > " '` 与非法控制字符）；文本中的 `\n` 写为 `<w:br/>`，`\t` 转 4 个空格；`wp:docPr` 的 `id` 全文档唯一（从 1 开始）；`rId` 唯一（styles/numbering/media/hyperlink）；超链接只接受 `http(s):`/`mailto:`，相同 URL 复用同一关系；每个 `w:hyperlink` 对应 `TargetMode="External"` 关系。
  - 样式 ID：`Normal`、`Heading1`–`Heading6`、`Quote`、`CodeBlock`、`Footnote`、`ListParagraph`、`Hyperlink`；正文默认 `Calibri`/`Microsoft YaHei` 11pt（`w:sz` 22）、1.4 倍行距；代码 `Consolas` 9pt（`w:sz` 18）浅灰底 `F6F8FA`；表格细边框 `CFD6DE`、表头底纹 `F2F4F7`；引用左缩进 + 灰色 `57606A` + 左边线；脚注 `57606A` 9pt；高亮黄底 `FFF3A3`；链接蓝 `0969DA` + 下划线。
  - 图片尺寸：EMU = 显示像素 × 9525；显示宽度超 6.5 英寸（`5943600` EMU）按比例缩到 6.5 英寸。普通图片显示像素 = 解码像素；快照显示像素 = PNG 像素 / `DOCX_SNAPSHOT_SCALE`。图片/快照为无效 data URL/PNG 时抛错（让导出失败）。
  - 列表：`numbering.xml` 含 `abstractNumId 0`（bullet，9 级）与 `abstractNumId 1`（decimal，9 级）；每个 `list` 块生成新的 `w:num`（`numId` 从 1 递增），有序列表有 `start` 时写 `w:startOverride`；`items` 的 `level` 作 `w:ilvl`；`checked === true` 在文字前加 `☒ `，`checked === false` 加 `☐ `。
  - 表格：表头行 `w:tblHeader` + 底纹 + 加粗；列对齐来自 `align[i]`（`w:jc`）；表格后补一个空段落避免相邻表格合并。
  - 代码块：单个 `CodeBlock` 段落，`colors` 按 `[start, end)` 切分为带 `w:color` 的 run；新行写 `<w:br/>`。
  - 块级 `snapshot`/`image` 居中；行内 `image`/`snapshot` 作为 run 内 `w:drawing` 保留在标题/列表项/表格单元格文字流中。`hr` 用带底边框的空段落。

- [ ] **Step 1: 写失败的单测**

`tests/unit/docxWriter.test.ts`（`// @vitest-environment jsdom`）：用 `createZip`+`readZip` 解包并用 `new DOMParser().parseFromString(xml, 'application/xml')` 断言无 `parsererror`。

```ts
// 关键断言（每个 test 独立 model，fakePng(w,h) 生成 33 字节 PNG 头，tinyPng 为 1x1 合法 PNG data URL）
test('标题、内联格式、转义与良构 XML', () => {
  const model = { blocks: [
    { type: 'heading', level: 1, inlines: [{ type: 'text', text: '标题 <&>' }] },
    { type: 'paragraph', inlines: [
      { type: 'text', text: '粗', bold: true }, { type: 'text', text: '斜', italic: true },
      { type: 'text', text: '高', highlight: true }, { type: 'text', text: '码', code: true },
      { type: 'text', text: '链', link: 'https://example.com/?a=1&b=2' },
    ] },
  ] } as DocxModel
  const files = entriesMap(buildDocxEntries(model, { snapshotPngs: new Map() }))
  const doc = parseXml(files.get('word/document.xml')!.toString('utf8'))
  expect(doc.querySelector('parsererror')).toBeNull()
  expect(files.get('word/document.xml')!.toString('utf8')).toContain('w:val="Heading1"')
  expect(doc.getElementsByTagName('w:t')[0].textContent).toBe('标题 <&>')
  expect(files.get('word/document.xml')!.toString('utf8')).toContain('<w:b/>')
  expect(files.get('word/document.xml')!.toString('utf8')).toContain('w:highlight')
  const rels = files.get('word/_rels/document.xml.rels')!.toString('utf8')
  expect(rels).toContain('Target="https://example.com/?a=1&amp;b=2"')
})

test('表格、列表、任务项、引用、代码与脚注', () => {
  // 断言 w:tbl、表头 F2F4F7 与 w:jc="right"、numbering.xml 的 bullet/decimal 与 w:numPr、
  // 任务项含 ☒、Quote/CodeBlock/Footnote 样式、代码含 <w:br/> 与 w:color="CF222E" 与颜色 run
})

test('图片与快照写入媒体并限制宽度；行内图片保留在表格/列表/标题中', () => {
  // paragraph 含 image(data:image/png tiny) + snapshot(fakePng(200,100))；table 单元与 list item 各含行内图片/快照
  // 断言 word/media/image1.png 与 snapshot1.png 存在；<wp:extent cx="952500" cy="476250"/>（200/2*9525）
  // 宽 1000x100 图片 extent cx="5943600" cy="594360"；Content_Types 含 png/jpeg/gif；r:id 关系目标存在
  // 文档中 w:drawing 数量与出现顺序符合标题→表格→列表
})
```

- [ ] **Step 2: 运行确认失败**：`npx vitest run tests/unit/docxWriter.test.ts`。
- [ ] **Step 3: 实现** `src/main/lib/docxWriter.ts`（纯函数，无 Electron 依赖）：按 model 顺序生成媒体表/关系表/编号表并拼 XML；快照从 `assets.snapshotPngs.get(node)` 取 PNG（缺失则抛错），用 `parseImageSize(png, 'png')` 校验尺寸。
- [ ] **Step 4: 运行确认通过**：`npx vitest run tests/unit/docxWriter.test.ts`。
- [ ] **Step 5: 提交** `feat: generate docx package entries`

---

### Task 5: 导出 HTML → Docx 模型

**Files:**
- Modify: `src/renderer/src/export/buildExportDocument.ts`
- Create: `src/renderer/src/export/docxModel.ts`
- Test: `tests/unit/docxModelBuilder.test.ts`

**Interfaces:**
- Consumes：Task 1 的 `DocxModel`、`DocxInline`、`DocxBlock` 等类型；现有 `renderExportBody`、`renderMermaid`、`EXPORT_CSS`。
- Produces:
  - `htmlToDocxModel(bodyHtml: string): DocxModel`（`src/renderer/src/export/docxModel.ts`）：使用浏览器/ jsdom 的 `DOMParser`。
  - `buildDocxModel(options: BuildExportOptions): Promise<DocxModel>`（`src/renderer/src/export/buildExportDocument.ts`）：复用现有正文构建（Markdown → `renderExportBody`，含图片 data URL、Mermaid SVG、KaTeX MathML），再转模型；`buildExportDocument` 行为与输出不变。
  - 映射细则：
    - 标题/段落/引用/列表（嵌套提升 `level`）/任务项（`input[type=checkbox]` 的 `checked` 属性决定 `checked`）/表格（`header`、列对齐 `align` 取表头/首行 `align` 属性，缺省 `null`）/代码块（`pre > code`，`hljs-*` span 按现有导出 CSS 配色映射颜色：comment/quote→`#6E7781`，keyword/selector-tag/literal/section/doctag/type/name/strong→`#CF222E`，string/regexp/attr/attribute/code/selector-class/selector-id/template-tag/template-variable→`#0A3069`，number/variable/symbol/bullet/built_in/title→`#8250DF`）/引用/`hr`/`details`（summary 段落加粗）/脚注区（每个 `li` 成 `footnote` 段落，前缀 `[n] `，跳过 `data-footnote-backref` 链接与 `.sr-only`）。
    - 内联：strong/b、em/i、del/s/strike、u、sub、sup、code、mark、kbd（按 code 样式）、br（文字 `\n`）、a（仅 http(s)/mailto 保留 `link`，否则只留文字）、span/未知标签透传子节点；相邻同一样式文本 run 合并。
    - 图片：`<img src>` 为 png/jpeg/gif base64 且位于行内→行内 `image`；svg/webp 或其他→行内 `snapshot`（`kind:'raster'`，alt 用图片 alt 或 `'图片'`）；独立成段（段落里只有一个图片和空白）→块级 `image`/`snapshot`。
    - 公式：块级 `math[display=block]`/`.math-block`→块级 `snapshot(kind:'mathBlock', alt:'公式')`；行内 `math`/`.math-inline`→行内 `snapshot(kind:'math', alt:'公式')`；`.mermaid-diagram`→块级 `snapshot(kind:'mermaid', alt:'Mermaid 图表')`；`.mermaid-error`→普通文字段落；`.image-placeholder`→普通文字。
    - 快照 `html` 为完整独立静态 HTML：`<!doctype html><html><head><meta charset="utf-8"><style>${EXPORT_CSS}</style><style>html,body{margin:0;background:#fff}.markdown-body{max-width:none;margin:0;padding:0}#docx-snapshot{display:inline-block;padding:8px;background:#fff}</style></head><body><article class="markdown-body"><div id="docx-snapshot">${元素 outerHTML}</div></article></body></html>`。

- [ ] **Step 1: 写失败的单测**

`tests/unit/docxModelBuilder.test.ts`（`// @vitest-environment jsdom`），用现有 `renderExportBody` 与 stub assets（同 `exportHtml.test.ts`）驱动真实管线：

```ts
test('标题、段落格式、引用、列表/任务项、表格与对齐', async () => {
  const html = await renderExportBody('# 标题\n\n正文**粗**~~删~~`c`[链](https://example.com)==亮==<u>下</u>H<sub>2</sub>O\n\n> 引用\n\n- 项\n- [x] 完成\n\n| 名称 | 数量 |\n| --- | ---: |\n| 苹果 | 3 |\n\n---\n', stubAssets)
  const model = htmlToDocxModel(html)
  expect(model.blocks.map((b) => b.type)).toEqual(['heading', 'paragraph', 'paragraph', 'list', 'table', 'hr'])
  const p = model.blocks[1] as Extract<DocxBlock, { type: 'paragraph' }>
  expect(p.inlines.find((i) => i.type === 'text' && i.text.includes('粗'))).toMatchObject({ bold: true })
  expect(p.inlines.find((i) => i.type === 'text' && i.text.includes('链'))).toMatchObject({ link: 'https://example.com' })
  const list = model.blocks[3] as Extract<DocxBlock, { type: 'list' }>
  expect(list.ordered).toBe(false)
  expect(list.items.some((item) => item.checked === true && textOf(item.inlines) === '完成')).toBe(true)
  const table = model.blocks[4] as Extract<DocxBlock, { type: 'table' }>
  expect(table.rows[0].header).toBe(true)
  expect(table.align?.[1]).toBe('right')
})

test('公式、Mermaid、图片与 SVG 映射为块级/行内快照或图片', async () => {
  const html = await renderExportBody('行内 $a^2$ 文\n\n$$\nE\n$$\n\n```mermaid\ngraph TD\n A-->B\n```\n\n![点](assets/a.png)\n\n![矢量](assets/v.svg)\n', svgAssets)
  const model = htmlToDocxModel(html)
  // 行内 math → 行内 snapshot(kind:'math')；块级 math → snapshot(kind:'mathBlock')；mermaid → snapshot(kind:'mermaid')；
  // png → 块级 image(dataUrl)；svg → snapshot(kind:'raster')；快照 html 含 id="docx-snapshot" 与 <style>
})

test('表格单元格、标题、列表项中的行内公式与图片保留在原文字流中', async () => {
  const html = await renderExportBody('# 标题 $x$\n\n- 项 ![点](assets/a.png)\n\n| 公式 |\n| --- |\n| $y$ |\n', svgAssets)
  const model = htmlToDocxModel(html)
  // heading.inlines 末尾为 snapshot；list item.inlines 含 image；table cell[0] 含 snapshot，且周围文本仍在同一 inline 数组
})

test('脚注成段且跳过回链，占位图片保留文字', async () => {
  const html = await renderExportBody('正文[^a]。\n\n[^a]: 脚注甲\n\n![缺](assets/missing.png)\n', stubAssets)
  const model = htmlToDocxModel(html)
  // footnote paragraph style==='footnote'，文字含 '脚注甲' 且不含 '↩'；缺图 paragraph 含 'missing.png' 文字
})
```

- [ ] **Step 2: 运行确认失败**：`npx vitest run tests/unit/docxModelBuilder.test.ts`。
- [ ] **Step 3: 实现**：`docxModel.ts`（DOMParser 遍历、样式合并、快照 HTML 生成）与 `buildExportDocument.ts`（抽出正文构建函数，新增 `buildDocxModel`）。
- [ ] **Step 4: 运行确认通过**，并 `npx vitest run tests/unit/exportHtml.test.ts` 确认现有导出不变。
- [ ] **Step 5: 提交** `feat: convert export html to docx model`

---

### Task 6: 隐藏窗口快照栅格化

**Files:**
- Create: `src/main/lib/snapshot.ts`
- Test: `tests/unit/snapshot.test.ts`

**Interfaces:**
- Consumes：Task 1 的 `DocxSnapshotNode`、`DOCX_SNAPSHOT_SCALE`；Task 3 的 `parseImageSize`。
- Produces:
  - `rasterizeSnapshot(snapshot: DocxSnapshotNode, options?: { timeoutMs?: number }): Promise<Buffer>`
  - 默认 `timeoutMs = 10000`。用 `app.getPath('temp')` 下 `mkdtemp('hypora-snapshot-')` 写 `snapshot.html`，创建隐藏 `BrowserWindow`（`show:false`、宽 900、高 600、`contextIsolation:true`、`nodeIntegration:false`、`sandbox:true`、`backgroundThrottling:false`），`await win.loadFile(file)`；`win.webContents.insertCSS` 注入：
    `#docx-snapshot { transform: scale(${DOCX_SNAPSHOT_SCALE}); transform-origin: top left; }`
    再 `executeJavaScript('(() => { const r = document.getElementById("docx-snapshot")?.getBoundingClientRect(); return r ? { width: Math.ceil(r.width), height: Math.ceil(r.height) } : null })()')`；宽高必须 > 0；`win.setContentSize(width, height)`；等待两帧（`executeJavaScript('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))')`）；`const image = await win.webContents.capturePage({ x: 0, y: 0, width, height })`；`image.isEmpty()` 或 `toPNG()` 为空/`parseImageSize(png, 'png')` 为 null → 抛错。超时（`Promise.race` + 定时器）抛 `快照渲染超时`。无论成功失败：`finally` 销毁窗口、删除临时目录、清定时器，并吞掉清理错误。

- [ ] **Step 1: 写失败的单测**

`tests/unit/snapshot.test.ts`：`vi.mock('electron', ...)` 提供 `app.getPath('temp')` 指向 `fs.mkdtemp` 的临时目录，以及可配置的 `FakeBrowserWindow`（`loadFile`、`webContents.insertCSS/executeJavaScript/capturePage`、`setContentSize`、`destroy`、`isDestroyed`）。PNG 用 33 字节假头（同 Task 3）。

```ts
test('渲染快照：注入 2 倍缩放、测量尺寸、返回 PNG 并销毁窗口与临时文件', async () => {
  resetMocks() // executeJavaScript 第一次返回 { width: 120, height: 40 }，之后返回 true；capturePage 返回假 PNG
  const png = await rasterizeSnapshot({ type: 'snapshot', kind: 'math', html: '<div id="docx-snapshot">x</div>', alt: '公式' })
  expect(png.subarray(0, 4).toString('latin1')).toBe('\x89PNG')
  expect(state.css).toContain('scale(2)')
  expect(state.contentSize).toEqual([120, 40])
  expect(state.destroyed).toBe(true)
  expect(existsSync(state.tempDir)).toBe(false)
})

test('空图 / 无效尺寸 / 超时都拒绝并销毁窗口', async () => {
  // 1) capturePage 返回 isEmpty()=true → rejects.toThrow('快照')
  // 2) executeJavaScript 返回 null → rejects
  // 3) executeJavaScript 永不 resolve，timeoutMs: 20 → rejects.toThrow('超时')，window destroyed
})
```

- [ ] **Step 2: 运行确认失败**：`npx vitest run tests/unit/snapshot.test.ts`。
- [ ] **Step 3: 实现** `src/main/lib/snapshot.ts`。
- [ ] **Step 4: 运行确认通过**。
- [ ] **Step 5: 提交** `feat: rasterize docx snapshots in hidden window`

---

### Task 7: 导出 Word 端到端

**Files:**
- Modify: `src/main/lib/atomicWrite.ts`
- Modify: `src/main/export.ts`
- Modify: `src/shared/ipc.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/renderer/src/env.d.ts`
- Modify: `src/main/menu.ts`
- Modify: `src/renderer/src/useDocument.ts`
- Test: `tests/unit/atomicWrite.test.ts`
- Test: `tests/e2e/word-export.spec.ts`

**Interfaces:**
- Consumes：Task 1 `parseDocxExportRequest`/`collectSnapshots`；Task 4 `buildDocxEntries`；Task 2 `createZip`；Task 6 `rasterizeSnapshot`；Task 5 `buildDocxModel`。
- Produces:
  - `writeFileAtomic(filePath: string, content: string | Uint8Array): Promise<void>`（字符串按 UTF-8 写，字节原样写；测试覆盖任意字节往返）。
  - `IPC.exportDocx = 'export:docx'`；`MenuAction` 增加 `'exportWord'`。
  - `window.hypora.exportDocx(model: DocxModel, defaultName: string, directory?: string): Promise<ExportResult>`；IPC payload `{ model, defaultName, directory? }`。
  - 菜单项 `{ label: '导出为 Word…', id: 'export-word', click: () => sendMenuAction(win, 'exportWord') }`（放在“导出为 PDF…”之后）。
  - `export.ts` 注册 `IPC.exportDocx`：先 `parseDocxExportRequest`（非法直接 `{ ok:false, message:'无效的导出请求' }`，不弹对话框）→ `dialog.showSaveDialog`（标题 `导出为 Word`、默认文件名补 `.docx`、过滤 `Word 文档`/`docx`）→ 取消返回 `{ canceled: true }` → `collectSnapshots` 逐个 `rasterizeSnapshot` 填 `Map<DocxSnapshotNode, Buffer>` → `buildDocxEntries` → `createZip` → `writeFileAtomic(filePath, zip)` → `{ ok:true, filePath }`；任何异常 `{ ok:false, message }` 且不写目标文件。
  - `useDocument` 新增 `exportWord(): Promise<void>`（与 `exportDocument` 同样的取当前 markdown/标题/目录逻辑，`defaultName = `${title}.docx``；动态 import `buildDocxModel`；成功提示 `已导出：${filePath}`，失败提示 `导出失败：${message}`，取消静默，异常记录日志并提示 `导出失败`）；`runMenuAction` 处理 `'exportWord'`；如 `exportDocument` 在 `UseDocument` 类型/返回值中暴露，则同样加入 `exportWord`。

- [ ] **Step 1: 写失败的单测与 e2e**

`tests/unit/atomicWrite.test.ts` 增加：写 `new Uint8Array([0, 255, 1, 2, 128])` 后读回字节一致（现有对字符串的测试保持通过）。

`tests/e2e/word-export.spec.ts`（用 `tests/helpers/zipReader.ts`）：

```ts
test('导出 Word：生成有效 docx，含样式文本、图片与公式/Mermaid 快照', async () => {
  const dir = await copyFixtureDir('export')
  const notePath = join(dir, 'note.md')
  const target = join(tmpDir(), 'export.docx')
  const app = await launchApp(notePath)
  const page = await app.firstWindow()
  await expect(page.locator('#app .ProseMirror h1')).toHaveText('导出标题')
  await app.evaluate(({ dialog }, t) => {
    globalThis.__saveOptions = null
    dialog.showSaveDialog = async (...args: unknown[]) => {
      globalThis.__saveOptions = args[args.length - 1]
      return { canceled: false, filePath: t }
    }
  }, target)
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('export-word')?.click())
  await expect.poll(() => existsSync(target), { timeout: 20000 }).toBe(true)
  const options = await app.evaluate(() => globalThis.__saveOptions) as { defaultPath: string; filters: { extensions: string[] }[] }
  expect(String(options.defaultPath)).toMatch(/note\.docx$/)
  expect(options.filters[0].extensions).toContain('docx')
  const zip = readZip(readFileSync(target))
  const documentXml = zip.get('word/document.xml')!.toString('utf8')
  expect(documentXml).toContain('导出标题')
  expect(documentXml).toContain('苹果')
  expect(documentXml).toContain('脚注内容')
  expect(documentXml).toContain('w:drawing')
  const media = [...zip.keys()].filter((name) => name.startsWith('word/media/'))
  expect(media.some((name) => name.startsWith('word/media/image'))).toBe(true)
  const snapshots = media.filter((name) => name.startsWith('word/media/snapshot'))
  expect(snapshots.length).toBeGreaterThanOrEqual(3) // 行内公式 + 块级公式 + Mermaid
  for (const name of snapshots) {
    const png = zip.get(name)!
    expect(png.subarray(0, 4).toString('latin1')).toBe('\x89PNG')
    const width = png.readUInt32BE(16)
    const height = png.readUInt32BE(20)
    expect(width).toBeGreaterThan(1)
    expect(height).toBeGreaterThan(1)
  }
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1)
  await app.close()
})
```

同一文件再加 3 个用例：
- 取消保存不覆盖已有目标：先写入 `target` 内容 `old`，`showSaveDialog` 返回 canceled，点 `export-word`，等待 800ms 后目标仍是 `old`，无 `.status-notice`，无残留窗口。
- 现有 HTML/PDF 导出与“欢迎页无文档触发不崩溃”回归：欢迎页点击 `export-word` 后标题可见、无残留窗口（可并入现有 `export.spec.ts` 的欢迎页用例，把 `export-word` 一起点）。
- 取消保存后再次导出应成功（可省略，保持必需 2 个用例即可）。

- [ ] **Step 2: 运行确认失败**：`npx vitest run tests/unit/atomicWrite.test.ts` 失败；`npm run build` 后 `npx playwright test tests/e2e/word-export.spec.ts` 失败（菜单项/文件未生成）。
- [ ] **Step 3: 实现**：按 Interfaces 修改 7 个文件：`atomicWrite.ts`、`export.ts`、`shared/ipc.ts`、`preload/index.ts`、`env.d.ts`、`menu.ts`、`useDocument.ts`。`export.ts` 中 `withExportExtension` 接受 `'docx'`；导出对话框 `defaultPath` 用 `request.directory ? join(request.directory, fileName) : fileName`。
- [ ] **Step 4: 验证**：`npm run build`、`npx vitest run tests/unit/atomicWrite.test.ts tests/unit/docxValidation.test.ts tests/unit/docxWriter.test.ts`、`npx playwright test tests/e2e/word-export.spec.ts tests/e2e/export.spec.ts` 全部通过。
- [ ] **Step 5: 提交** `feat: export documents as word`

---

### Task 8: 系统打印

**Files:**
- Modify: `src/main/export.ts`
- Modify: `src/shared/ipc.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/renderer/src/env.d.ts`
- Modify: `src/main/menu.ts`
- Modify: `src/renderer/src/useDocument.ts`
- Test: `tests/e2e/print.spec.ts`

**Interfaces:**
- Consumes：现有 `buildExportDocument`（渲染进程）；现有 `printPdf` 的隐藏窗口模式。
- Produces:
  - `PrintResult = { canceled: true } | { ok: true } | { ok: false; message: string }`（`src/shared/ipc.ts`）；`IPC.printDocument = 'export:print'`；`MenuAction` 增加 `'printDocument'`。
  - `window.hypora.printDocument(html: string): Promise<PrintResult>`。
  - 菜单项 `{ label: '打印…', id: 'print-document', accelerator: 'CommandOrControl+Shift+P', click: () => sendMenuAction(win, 'printDocument') }`（放在“导出为 Word…”之后、分隔线之前）；`Ctrl+P` 的“快速打开…”保持不变。
  - `preload` 的 `menuActionForKey`：`shiftKey` 分支增加 `if (key === 'p') return 'printDocument'`。
  - `export.ts` 抽出共享工具 `withHtmlWindow<T>(html, options: { javascript: boolean }, run: (win: BrowserWindow) => Promise<T>): Promise<T>`：临时目录写 `export.html`、创建隐藏窗口（`show:false`、900×1200、contextIsolation/nodeIntegration false、sandbox true、javascript 按参数）、`await win.loadFile`、执行 `run`、`finally` 销毁窗口并清理临时目录；错误向上抛。`printPdf` 改用它且保持现有结果与行为。`IPC.printDocument` 校验 `typeof html === 'string' && html.length > 0 && html.length <= 50_000_000`，否则 `{ ok:false, message:'无效的打印请求' }`；执行 `withHtmlWindow(html, { javascript: false }, win => new Promise(resolve => win.webContents.print({ silent: false, printBackground: true }, (success, reason) => success ? resolve({ ok:true }) : reason === 'cancelled' || reason === 'canceled' ? resolve({ canceled:true }) : resolve({ ok:false, message: reason || '未知错误' }))))`；抛错/加载失败返回 `{ ok:false, message }`。
  - `useDocument` 新增 `printDocument(): Promise<void>`：与 `exportDocument` 同样的取内容/标题逻辑，动态 import `buildExportDocument` 生成 HTML 后调用 `window.hypora.printDocument(html)`；`canceled` 静默；`ok` 不提示；失败/异常提示 `打印失败：${message}` 或 `打印失败`；`runMenuAction` 处理 `'printDocument'`。

- [ ] **Step 1: 写失败的 e2e**

`tests/e2e/print.spec.ts`：用 `copyFixtureDir('export')` 的 `note.md` 启动。在每个用例里拦截打印（在测试主进程里）：

```ts
async function patchPrint(app: ElectronApplication, mode: 'ok' | 'cancel' | 'fail'): Promise<void> {
  await app.evaluate(({ BrowserWindow }, m) => {
    const g = globalThis as unknown as { __printCalls: { options: unknown; url: string }[]; __printMode: string }
    g.__printCalls = []
    g.__printMode = m
    const proto = Object.getPrototypeOf(BrowserWindow.getAllWindows()[0].webContents)
    proto.print = function (options: unknown, callback: (ok: boolean, reason?: string) => void) {
      g.__printCalls.push({ options, url: this.getURL() })
      if (g.__printMode === 'ok') callback(true)
      else if (g.__printMode === 'cancel') callback(false, 'cancelled')
      else callback(false, 'printer unavailable')
    }
  }, mode)
}
```

用例与断言：
1. **菜单打印**：`patchPrint(app,'ok')`；点菜单 `print-document`；`expect.poll(calls.length)` 为 1；`options` 含 `printBackground: true`；`url` 含 `hypora-export-`；窗口数轮询为 1；页面无 `打印失败` 提示。
2. **快捷键与去重**：`patchPrint(app,'ok')`；点击编辑器获得焦点；`page.keyboard.press('Control+P')` → 快速打开弹窗出现、打印调用仍为 0；`Escape` 关闭；`page.keyboard.press('Control+Shift+P')` → 轮询打印调用恰好为 1（菜单加速器与预加载监听不重复触发）；窗口数仍为 1。
3. **取消不报错、失败有提示**：`patchPrint(app,'cancel')` 点菜单打印 → 调用 1 次、无 `.status-notice`；再 `patchPrint(app,'fail')` 点菜单打印 → 调用 1 次、`.status-notice` 含 `打印失败`；窗口数轮询为 1。
4. **欢迎页无文档触发不崩溃**：`launchApp()`，点菜单 `print-document`，等 300ms，欢迎页标题可见、打印调用 0、窗口数 1。

- [ ] **Step 2: 运行确认失败**：`npm run build` 后 `npx playwright test tests/e2e/print.spec.ts` 失败。
- [ ] **Step 3: 实现** 上述 6 个文件改动。
- [ ] **Step 4: 验证**：`npm run build`；`npx playwright test tests/e2e/print.spec.ts tests/e2e/export.spec.ts`；已有 PDF/HTML 导出测试保持通过。
- [ ] **Step 5: 提交** `feat: print documents with system dialog`

---

### Task 9: 文档、全量验证、打包冒烟与评审

**Files:**
- Modify: `README.md`
- Modify: `docs/superpowers/plans/2026-12-22-word-export-print.md`（勾选复选框）
- Create（本机、gitignore）: `.superpowers/sdd/2026-12-22-word-export-print/progress.md`、`.superpowers/sdd/2026-12-22-word-export-print/packaged-smoke.mjs`

- [ ] **Step 1: 更新 README**
  - “导出与界面”增加：导出 Word（真正的 `.docx`，保留标题/列表/任务项/表格/代码高亮/引用/链接/图片；公式与 Mermaid 以渲染后的图片嵌入；零新增依赖）与打印（`Ctrl+Shift+P` 或“文件 → 打印…”，复用 PDF 导出版式，打开系统打印对话框）。
  - 快捷键表增加 `Ctrl+Shift+P` 打印当前文档（保留 `Ctrl+P` 快速打开）。
  - 已知限制更新：“导出支持 HTML、PDF 与 Word（`.docx`）；Word 中的公式与 Mermaid 是图片，不是可编辑公式/图表；暂不支持 Word/LaTeX/ePub 导出与导入。”
- [ ] **Step 2: 全量验证**：`npm run build`、`npm test`（记录单测数）、`npx playwright test`（记录 e2e 数）。
- [ ] **Step 3: 打包**（镜像环境变量）：`$env:ELECTRON_MIRROR='https://npmmirror.com/mirrors/electron/'; $env:ELECTRON_BUILDER_BINARIES_MIRROR='https://npmmirror.com/mirrors/electron-builder-binaries/'; npm run dist`，记录 `dist\Hypora-Setup-0.1.0.exe` 大小与 SHA256。
- [ ] **Step 4: 打包版冒烟**：编写并运行 `.superpowers/sdd/2026-12-22-word-export-print/packaged-smoke.mjs`：用 `dist/win-unpacked/Hypora.exe` + 临时 `--user-data-dir` 启动并打开临时 `note.md`（含标题、粗体、表格、公式、Mermaid、图片）；拦截 `dialog.showSaveDialog` 导出到临时 `.docx`，通过 `Menu.getApplicationMenu()?.getMenuItemById('export-word')?.click()` 触发，轮询文件存在，检查 `PK` 签名、包含 `word/document.xml` 且含标题文本与 `word/media/snapshot` 条目；再拦截 `webContents` 原型的 `print`，点击 `print-document`，确认调用 1 次且窗口数仍为 1；清理临时目录。
- [ ] **Step 5: 更新 ledger 并提交文档**：ledger 记录各任务提交与测试结果、 rulings；勾选本计划所有复选框；`git add README.md docs/superpowers/plans/2026-12-22-word-export-print.md docs/superpowers/specs/2026-12-22-word-export-print-design.md && git commit -m "docs: document word export and printing"`。
- [ ] **Step 6: 派全新上下文审查 subagent**：复查 `59a58ff..HEAD` 的 diff，要求按 Review Focus 逐项检查并列出 Critical/Important/Minor；处理发现的问题（新修复另起 `fix:` 提交，重跑受影响测试；若改了产品代码，重跑全量单测/e2e、重打包冒烟并更新大小/SHA256），再推送 `origin/main`（网络不稳时重试）。
