# PlantUML 离线渲染 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 Hypora 中支持 `plantuml` 代码块的完全离线所见即所得渲染，并覆盖 HTML/PDF/打印/Word 导出。

**Architecture:** 安装包内置 PlantUML 1.2026.10 原生 Windows 可执行文件；主进程通过 IPC 按需启动它（stdin/stdout 管道、`PLANTUML_SECURITY_PROFILE=SANDBOX`、`-Playout=smetana`），英文安装路径直接运行，中文路径自动复制到带 SHA256 manifest 校验的 ASCII 缓存目录。渲染进程按源码做内存缓存并把 SVG 以 `data:image/svg+xml;base64,...` 图片显示与导出；Word 导出复用现有快照管线生成 PNG。

**Tech Stack:** Electron 主进程/预加载/React 渲染进程、Milkdown/ProseMirror、PlantUML 1.2026.10 GraalVM 原生可执行文件、Vitest、Playwright、electron-builder。

**Spec:** `docs/superpowers/specs/2026-12-25-plantuml-render-design.md`

## Global Constraints

- 仅 UTF-8，保留 BOM，拒绝非 UTF-8；“不动就不变”，不丢数据。
- 界面中文，代码与提交英文；提交前缀只用 `feat:` / `fix:` / `test:` / `chore:` / `docs:`；不合并分支，直接在主分支工作；推送 `origin/main` 已授权。
- 不运行 `npm install`，不新增任何 npm 依赖；只下载固定版本的 PlantUML 原生运行时资源（非 npm 依赖）。
- 不修改真实笔记库 `D:\Learning\github\knight-boy.github.io`；不终止用户从 `D:\MySoftware\Hypora\Hypora.exe` 启动的旧进程。
- 仅 Windows x64；安装路径可能含中文用户名（本机 `C:\Users\胡先生\...`），必须自动兜底。
- PlantUML 必须完全离线，禁止 `!include`/`!includeurl`/`!import`/`!importurl` 等文件或网络访问；不捆绑 Graphviz，固定 Smetana。
- 不把 PlantUML 源码或列宽一类的视图状态写进 Markdown；渲染不得把文档标脏，未编辑文件保存后字节不变。
- 每个任务先写失败测试并确认失败，再实现、验证、提交；完成后更新 README、进度 ledger，并运行 build、单测、全量 Playwright e2e、`npm run dist` 与 packaged smoke。

## Review Focus

1. 安装路径含中文用户名（如 `C:\Users\胡先生\AppData\Local\Programs\Hypora`）：原生程序直接从该路径启动会失败；应自动复制到 ASCII 缓存并成功渲染（Task 1 单元测试 + Task 6 中文路径 packaged smoke）。
2. 一个 `plantuml` 代码块包含多个 `@startuml`/`@enduml` 或 `newpage`：不能拼接成损坏图片或静默丢弃；应返回“拆分为多个代码块”的错误（Task 2 输出校验单测 + Task 4 e2e）。
3. 不可信文档包含 `!include C:/...` 或 `!includeurl https://...`：不能读取本机文件、泄露内容或访问远端；应显示错误且不生成图片（Task 2 环境/参数断言 + Task 4 e2e）。
4. `%ProgramData%` 缓存文件缺失、截断、被替换或版本不符：不能执行未校验的二进制；应按 manifest 校验并原子重建（Task 1 单元测试）。
5. 运行时临时失败（超时、启动失败、运行时缺失）后恢复：不能永久缓存失败；再次聚焦/离开代码块、编辑源码或切换标签应可重试（Task 2 超时/失败单测 + Task 3 缓存单测）。

## File Structure

- 新建 `scripts/prepare-plantuml.mjs`：下载/校验/解压 PlantUML 原生运行时，生成 `manifest.json` 与许可证文件；无 npm 依赖。
- 新建 `src/main/lib/plantumlRuntime.ts`：ASCII 路径判断、manifest 读取/校验、中文路径缓存复制与原子切换。
- 新建 `src/main/lib/plantumlRender.ts`：参数/环境、错误解析、单 SVG 校验与处理指令清理、受限子进程执行。
- 新建 `src/main/plantuml.ts`：IPC handler、运行时解析缓存、串行队列、活跃子进程清理。
- 新建 `src/renderer/src/editor/renderQueue.ts`：`createSerialQueue` 公共实现（从 `mermaidLoader` 抽出并保留重导出）。
- 新建 `src/renderer/src/editor/plantumlLoader.ts`：IPC 调用、LRU 结果缓存、SVG data URL/图片 HTML 工具。
- 新建 `resources/licenses/PlantUML-GPL-3.0.txt`、`THIRD_PARTY_NOTICES.md`：授权说明（`resources/licenses/` 入库；`resources/plantuml/` 与 `.cache/` 不入库）。
- 修改 `src/renderer/src/editor/plugins/codeBlock.ts`、`src/renderer/src/editor/index.css`：图表代码块通用化与 PlantUML 样式。
- 修改 `src/shared/ipc.ts`、`src/preload/index.ts`、`src/renderer/src/env.d.ts`、`src/main/index.ts`：IPC 类型/桥接/注册。
- 修改 `src/renderer/src/export/markdownToHtml.ts`、`buildExportDocument.ts`、`standaloneHtml.ts`、`docxModel.ts`、`src/shared/docx.ts`、`src/main/lib/docxValidation.ts`：HTML/PDF/打印/Word 支持。
- 修改 `package.json`（`extraResources` 另映射 `resources/licenses`）、`.gitignore`、`scripts/packaged-smoke.mjs`、`README.md`、`tests/fixtures/plantuml.md`、`tests/fixtures/export/note.md` 与相关单测/e2e。
- 本批不修改：`src/main/export.ts` 的快照循环、`docxWriter` 的按种类无关逻辑、既有 Mermaid 行为。

---

### Task 1: 原生运行时准备、manifest 与路径缓存兜底

**Files:**
- Create: `scripts/prepare-plantuml.mjs`
- Create: `src/main/lib/plantumlRuntime.ts`
- Create: `tests/unit/plantumlRuntime.test.ts`
- Modify: `package.json`（scripts 与 `build.extraResources`）
- Modify: `.gitignore`
- Include in commit: `docs/superpowers/specs/2026-12-25-plantuml-render-design.md`（用户已确认的设计文档）

**Interfaces:**
- Produces（`src/main/lib/plantumlRuntime.ts`）:
  - `export const PLANTUML_VERSION = '1.2026.10'`
  - `export type PlantUmlRuntimeFile = { path: string; size: number; sha256: string }`
  - `export type PlantUmlRuntimeManifest = { version: string; files: PlantUmlRuntimeFile[] }`
  - `export function isAsciiPath(value: string): boolean`
  - `export async function readRuntimeManifest(runtimeDir: string): Promise<PlantUmlRuntimeManifest | null>`
  - `export async function verifyRuntimeDir(runtimeDir: string, manifest: PlantUmlRuntimeManifest): Promise<boolean>`
  - `export function plantUmlCacheRoot(env?: NodeJS.ProcessEnv): string`：优先 `HYPORA_PLANTUML_CACHE_ROOT`，否则 `%ProgramData%/Hypora/plantuml`（回退 `C:\ProgramData\Hypora\plantuml`）。
  - `export type PlantUmlRuntimeResolution = { ok: true; dir: string; exePath: string } | { ok: false; message: string }`
  - `export async function resolvePlantUmlRuntime(options: { sourceDir: string; cacheRoot: string }): Promise<PlantUmlRuntimeResolution>`
  - 路径规则：`sourceDir` 为 `resources/plantuml/native`（含 `plantuml.exe`、DLL、`manifest.json`）。ASCII 路径直接返回 `sourceDir`；非 ASCII 路径从 manifest 校验 `join(cacheRoot, PLANTUML_VERSION, 'native')`，无效时复制 `sourceDir` 到同级临时目录、校验 manifest 后原子重命名到目标；目标被其他实例先建好则清理临时目录并重新校验目标；失败返回中文错误消息，不执行未校验文件。
- Produces（`scripts/prepare-plantuml.mjs`）:
  - 固定 URL：`https://github.com/plantuml/plantuml/releases/download/v1.2026.10/native-plantuml-windows-amd64-1.2026.10.zip`
  - 固定 SHA256：`15cbbed35cbc7a35a22090168b0b346ee3babd290dc23b6e51b291cc9554d709`
  - 缓存 zip 位置：`.cache/plantuml/native-plantuml-windows-amd64-1.2026.10.zip`；支持重试；可复用已存在且 SHA256 通过的缓存文件。
  - 解压到临时目录，确认 `plantuml.exe` 存在，生成 `manifest.json`（`version: '1.2026.10'`，`files` 为该目录下除 `manifest.json` 外所有文件的排序列表，相对路径用 `/`），写出 `resources/licenses/PlantUML-GPL-3.0.txt`（从 `https://raw.githubusercontent.com/plantuml/plantuml/v1.2026.10/LICENSE` 下载/或缓存），最后把运行时目录原子替换为 `resources/plantuml/native`。已有有效 `resources/plantuml/native/manifest.json` 且版本/文件大小匹配时跳过下载和解压。
- Modify（`package.json`）:
  - `scripts` 新增 `"prepare:plantuml": "node scripts/prepare-plantuml.mjs"`；`"dev": "npm run prepare:plantuml && electron-vite dev"`；`"build": "npm run prepare:plantuml && npm run typecheck && electron-vite build"`。
  - `build` 增加 `"extraResources": [{ "from": "resources/plantuml", "to": "plantuml" }]`。
- Modify（`.gitignore`）：追加 `.cache/`、`resources/plantuml/`（`resources/licenses/` 保持可入库）。

- [x] **Step 1: Write the failing tests**

`tests/unit/plantumlRuntime.test.ts` 覆盖：
- `isAsciiPath('C:/Users/胡先生/AppData')` 为 `false`，`isAsciiPath('C:/ProgramData/Hypora')` 为 `true`。
- 使用临时目录构造源运行时：`plantuml.exe`、`awt.dll`、`manifest.json`（由测试计算 SHA256）；`verifyRuntimeDir` 对完整目录为 `true`，文件截断/哈希变化/缺少文件为 `false`。
- `resolvePlantUmlRuntime` 对 ASCII `sourceDir` 返回原目录和 `exePath`；对含中文的 `sourceDir` 把文件复制到 `<cacheRoot>/1.2026.10/native`，返回缓存中的 `exePath`；缓存第二次调用不重写；篡改缓存文件后重新校验并重建；缺少/非法 `manifest.json` 返回 `{ ok: false, message }`；`cacheRoot` 指向一个普通文件时返回复制失败错误。
- `plantUmlCacheRoot({ HYPORA_PLANTUML_CACHE_ROOT: 'C:/tmp/cache' })` 返回该覆盖值；空环境下返回 `C:/ProgramData/Hypora/plantuml` 或 `C:\ProgramData\Hypora\plantuml`。

```ts
test('非 ASCII 源目录复制到缓存并按 manifest 校验和重建', async () => {
  const base = await mkdtemp(join(tmpdir(), 'hypora-plantuml-runtime-'))
  const source = join(base, '中文', 'native')
  const cacheRoot = join(base, 'cache')
  await writeFakeRuntime(source) // plantuml.exe + awt.dll + 真实 SHA256 manifest
  const first = await resolvePlantUmlRuntime({ sourceDir: source, cacheRoot })
  expect(first).toMatchObject({ ok: true })
  if (!first.ok) return
  expect(first.dir).toBe(join(cacheRoot, '1.2026.10', 'native'))
  await writeFile(join(first.dir, 'awt.dll'), 'tampered')
  const second = await resolvePlantUmlRuntime({ sourceDir: source, cacheRoot })
  expect(second.ok).toBe(true)
  expect(await readFile(join(first.dir, 'awt.dll'), 'utf8')).not.toBe('tampered')
})
```

- [x] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/unit/plantumlRuntime.test.ts`
Expected: FAIL（找不到 `src/main/lib/plantumlRuntime.ts`）。

- [x] **Step 3: Implement prepare script and runtime module**

实现 `plantumlRuntime.ts` 中的类型与函数：manifest 校验拒绝绝对路径、含 `..` 的路径、重复路径和版本不等于 `PLANTUML_VERSION` 的 manifest；`verifyRuntimeDir` 对每个 manifest 文件校验大小和 SHA256；缓存重建用同级唯一临时目录，校验后再 `rename`，并处理并发已存在/无效目标；任何失败返回中文错误，不抛出未捕获异常。实现 `prepare-plantuml.mjs` 的下载重试、SHA256 校验、解压、manifest 生成与目录原子替换；脚本在 Node 20+/24 下运行且不引入 npm 依赖（可使用 Windows 自带 `tar.exe` 或 PowerShell 解压）。

- [x] **Step 4: Run prepare script and tests to verify they pass**

Run: `node scripts/prepare-plantuml.mjs`（实现时可将已下载的 zip 放入 `.cache/plantuml/` 复用）。
Expected: 生成 `resources/plantuml/native/plantuml.exe`、`manifest.json` 与 `resources/licenses/PlantUML-GPL-3.0.txt`；再次运行快速跳过。

Run: `npx vitest run tests/unit/plantumlRuntime.test.ts tests/unit/mermaidQueue.test.ts`
Expected: PASS。

- [x] **Step 5: Commit**

```bash
git add scripts/prepare-plantuml.mjs src/main/lib/plantumlRuntime.ts tests/unit/plantumlRuntime.test.ts package.json .gitignore resources/licenses/PlantUML-GPL-3.0.txt docs/superpowers/specs/2026-12-25-plantuml-render-design.md
git commit -m "feat: bundle plantuml native runtime"
```

---

### Task 2: 主进程渲染服务与 IPC

**Files:**
- Create: `src/main/lib/plantumlRender.ts`
- Create: `src/main/plantuml.ts`
- Create: `tests/unit/plantumlRender.test.ts`
- Modify: `src/shared/ipc.ts`、`src/preload/index.ts`、`src/renderer/src/env.d.ts`、`src/main/index.ts`

**Interfaces:**
- Produces（`src/shared/ipc.ts`）:
  - `export type PlantUmlRenderResult = { ok: true; svg: string } | { ok: false; message: string; kind: 'syntax' | 'runtime' }`
  - `IPC.renderPlantUml = 'plantuml:render'`
- Produces（`src/preload/index.ts` / `env.d.ts`）:
  - `renderPlantUml(source: string): Promise<PlantUmlRenderResult>`
- Produces（`src/main/lib/plantumlRender.ts`）:
  - `export const PLANTUML_ARGS = ['-pipe', '-tsvg', '-charset', 'UTF-8', '-Playout=smetana', '--disable-metadata', '--no-error-image'] as const`
  - `export const PLANTUML_MAX_SOURCE_BYTES = 256 * 1024`、`PLANTUML_TIMEOUT_MS = 20_000`、`PLANTUML_MAX_STDOUT_BYTES = 8 * 1024 * 1024`、`PLANTUML_MAX_STDERR_BYTES = 256 * 1024`
  - `export function plantUmlEnv(base?: NodeJS.ProcessEnv): NodeJS.ProcessEnv`：返回带 `PLANTUML_SECURITY_PROFILE: 'SANDBOX'` 的新对象（覆盖已有值）。
  - `export function parsePlantUmlError(stderr: string): string`：解析 `ERROR\n<n>\n<原因>\nError line <行>...` 为 `第 <行> 行：<原因>`（优先 `Error line (\d+)` 行号），否则取第一条有效文本行，限制长度约 300 字符；空输出返回 `PlantUML 语法错误`。
  - `export type PlantUmlCleanResult = { ok: true; svg: string } | { ok: false; message: string; kind: 'syntax' | 'runtime' }`
  - `export function cleanPlantUmlOutput(stdout: string): PlantUmlCleanResult`：trim 后必须以 `<svg` 开头、以 `</svg>` 结尾，且恰好一个 `<svg` 根（`/(?:<svg)(?=[\s>])/gi` 计数为 1）；多于 1 个返回 `{ kind: 'syntax', message: '一个代码块只能包含一张 PlantUML 图，请拆分为多个 plantuml 代码块' }`；为空/不完整/其他返回 `{ kind: 'runtime', message: 'PlantUML 输出无效' }`；移除 `<?plantuml ...?>` / `<?xml ...?>` 处理指令后返回 `svg`。
  - `export type ProcessRunResult = { spawnError?: string; code: number | null; timedOut: boolean; overflow: boolean; stdout: string; stderr: string }`
  - `export type RunPlantUmlProcessInput = { command: string; args: readonly string[]; env: NodeJS.ProcessEnv; source: string; cwd?: string; timeoutMs?: number; maxStdoutBytes?: number; maxStderrBytes?: number; onChild?: (child: ChildProcess) => void }`
  - `export function runPlantUmlProcess(input: RunPlantUmlProcessInput): Promise<ProcessRunResult>`：`spawn` 不经过 shell、`windowsHide: true`；执行 `onChild` 便于追踪；捕获 stdout/stderr 超限立即 kill；超时 kill；处理 `error`、`stdin` EPIPE，确保只 settle 一次。
  - `export function plantUmlResultFromRun(run: ProcessRunResult): PlantUmlRenderResult`：spawnError/超时/overflow/输出无效为 `kind: 'runtime'`；非零退出码且 `code === 200`（或其他 stderr 有 PlantUML 错误）为 `kind: 'syntax'` + `parsePlantUmlError`；退出码 0 走 `cleanPlantUmlOutput`。
- Produces（`src/main/plantuml.ts`）:
  - `export function registerPlantUmlIpc(): void`：解析运行时源目录（打包取 `join(process.resourcesPath, 'plantuml', 'native')`；开发/测试依次尝试 `join(app.getAppPath(), 'resources', 'plantuml', 'native')`、`join(process.cwd(), 'resources', 'plantuml', 'native')`），解析成功后按进程缓存 `{ dir, exePath }`；注册 handler 并维护主进程串行队列与活跃子进程集合；`app.on('will-quit', disposePlantUml)`。
  - 校验 `typeof source !== 'string'`、空/全空白、UTF-8 字节数超限（都返回 `kind: 'syntax'`）；运行时解析失败返回 `kind: 'runtime'`；调用 `runPlantUmlProcess({ command: exePath, args: PLANTUML_ARGS, env: plantUmlEnv(), source, cwd: dir })` 后映射结果；异常统一转 `{ ok: false, kind: 'runtime', message }`。
- Modify（`src/main/index.ts`）：导入并在 `app.whenReady` 中调用 `registerPlantUmlIpc()`。

- [x] **Step 1: Write the failing tests**

`tests/unit/plantumlRender.test.ts`：
- `plantUmlEnv({ PLANTUML_SECURITY_PROFILE: 'LEGACY' })` 的值为 `SANDBOX`，且不修改传入对象。
- `parsePlantUmlError('ERROR\r\n2\r\nSyntax Error? (Assumed diagram type: class)\r\nError line 3 in standard input\r\n')` 为 `第 3 行：Syntax Error? (Assumed diagram type: class)`；include 错误包含 `第 2 行：cannot include ...`；空字符串返回 `PlantUML 语法错误`。
- `cleanPlantUmlOutput`：单 SVG + `<?plantuml 1.2026.10?>` 返回清理后的 `<svg...>`；两个 `<svg>` 拼接返回 `kind: 'syntax'` 且消息含 `拆分为多个`；空串/`<html>`/未闭合返回 `kind: 'runtime'` 且消息为 `PlantUML 输出无效`。
- 用 `process.execPath`（Node）和 `-e` 脚本测试 `runPlantUmlProcess`：
  - 脚本打印 `<svg>ok</svg>` 并退出 0：`code === 0`，stdout 正确；
  - 脚本向 stderr 写错误退出 200：捕获 code/stderr；
  - 脚本永不退出：设置 `timeoutMs: 200`，`timedOut === true` 且很快返回；
  - 脚本持续输出超过上限：设置 `maxStdoutBytes: 32`，`overflow === true`；
  - 不存在命令：`spawnError` 非空。
- `plantUmlResultFromRun` 对退出 200 返回 `kind: 'syntax'`，对超时/溢出/spawnError 返回 `kind: 'runtime'`，对包含多个 SVG 的成功退出返回 `kind: 'syntax'`。

```ts
test('runPlantUmlProcess 在超时和输出超限时终止子进程', async () => {
  const hang = await runPlantUmlProcess({
    command: process.execPath,
    args: ['-e', 'setInterval(() => {}, 1000)'],
    env: process.env,
    source: '',
    timeoutMs: 200,
  })
  expect(hang.timedOut).toBe(true)
  const flood = await runPlantUmlProcess({
    command: process.execPath,
    args: ['-e', 'process.stdout.write("x".repeat(4096)); setInterval(() => {}, 1000)'],
    env: process.env,
    source: '',
    maxStdoutBytes: 64,
  })
  expect(flood.overflow).toBe(true)
})
```

- [x] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/unit/plantumlRender.test.ts`
Expected: FAIL（找不到 `plantumlRender.ts` 或相关导出）。

- [x] **Step 3: Implement render helpers and IPC**

实现 `plantumlRender.ts`、`plantuml.ts`，并在共享 IPC、预加载、`env.d.ts`、`main/index.ts` 接通 `renderPlantUml(source)`。`src/main/plantuml.ts` 注册 handler 时注意：拒绝非字符串/超长输入用 `kind: 'syntax'`；运行时解析失败/启动失败/超时/输出无效用 `kind: 'runtime'`；PlantUML 语法错误与多图用 `kind: 'syntax'`。`disposePlantUml` kill 活跃子进程并清空集合。

- [x] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/unit/plantumlRender.test.ts tests/unit/plantumlRuntime.test.ts`
Expected: PASS。

- [x] **Step 5: Commit**

```bash
git add src/main/lib/plantumlRender.ts src/main/plantuml.ts tests/unit/plantumlRender.test.ts src/shared/ipc.ts src/preload/index.ts src/renderer/src/env.d.ts src/main/index.ts
git commit -m "feat: render plantuml in main process"
```

---

### Task 3: 渲染进程加载器、队列与 data URL

**Files:**
- Create: `src/renderer/src/editor/renderQueue.ts`
- Create: `src/renderer/src/editor/plantumlLoader.ts`
- Create: `tests/unit/plantumlLoader.test.ts`
- Modify: `src/renderer/src/editor/mermaidLoader.ts`

**Interfaces:**
- Produces（`renderQueue.ts` / `mermaidLoader.ts` 重导出）:
  - `export function createSerialQueue(): <T>(task: () => Promise<T>) => Promise<T>`（从 `mermaidLoader.ts` 移出，并在 `mermaidLoader.ts` 保持 `export { createSerialQueue } from './renderQueue'`，现有 `tests/unit/mermaidQueue.test.ts` 不变）。
- Produces（`plantumlLoader.ts`）:
  - `export type PlantUmlBridge = (source: string) => Promise<PlantUmlRenderResult>`
  - `export function createPlantUmlLoader(bridge: PlantUmlBridge, maxEntries?: number): (source: string) => Promise<PlantUmlRenderResult>`：内部串行队列；任务开始时查 LRU（命中移到最新）；仅缓存 `result.ok === true` 或 `result.kind === 'syntax'` 的结果；`kind === 'runtime'` 不缓存；bridge 抛异常转为 `{ ok: false, kind: 'runtime', message }` 且不缓存；`maxEntries` 默认 64，超限淘汰最久未使用项。
  - `export function renderPlantUml(source: string): Promise<PlantUmlRenderResult>`：默认 loader，bridge 延迟读取 `window.hypora?.renderPlantUml`；缺失桥接时返回 `{ ok: false, kind: 'runtime', message: 'PlantUML 渲染接口不可用' }`。
  - `export function plantUmlSvgDataUrl(svg: string): string`：按 UTF-8 编码为 base64，前缀 `data:image/svg+xml;base64,`（支持中文，不能把非 ASCII 直接交给 `btoa`）。
  - `export function plantUmlImageHtml(svg: string, alt = 'PlantUML 图表'): string`：返回 `<img src="${plantUmlSvgDataUrl(svg)}" alt="${转义后的 alt}">`（alt 用 HTML 属性转义）。

- [x] **Step 1: Write the failing tests**

`tests/unit/plantumlLoader.test.ts`（Node 环境即可，使用 `createPlantUmlLoader` 注入 bridge）：
- 两个相同源码并发调用：bridge 只被调用 1 次（第二个任务排队后命中缓存），结果一致；
- 不同源码按调用顺序串行执行（记录 start/end 顺序）；
- `kind: 'syntax'` 错误第二次调用不再访问 bridge；`kind: 'runtime'` 错误第二次调用会再次访问 bridge；
- `maxEntries: 2` 时 A、B、命中 A、渲染 C 后，再次请求 B 会重新调用 bridge（LRU 淘汰）；
- bridge 抛错返回 `kind: 'runtime'`，不缓存；
- `plantUmlSvgDataUrl('<svg><text>中文</text></svg>')` 以 `data:image/svg+xml;base64,` 开头，`Buffer.from(base64,'base64').toString('utf8')` 还原原串（测试可用 atob/TextDecoder 兼容 jsdom）；`plantUmlImageHtml` 含 `alt="PlantUML 图表"` 与 data URL。

```ts
test('严格串行且只缓存成功与确定性语法错误', async () => {
  const calls: string[] = []
  const loader = createPlantUmlLoader(async (source) => {
    calls.push(source)
    if (source === 'bad') return { ok: false, kind: 'syntax', message: '语法错误' }
    if (source === 'transient') return { ok: false, kind: 'runtime', message: '超时' }
    return { ok: true, svg: '<svg></svg>' }
  })
  await Promise.all([loader('ok'), loader('ok')])
  expect(calls).toEqual(['ok'])
  await loader('bad')
  await loader('bad')
  expect(calls.filter((s) => s === 'bad')).toHaveLength(1)
  await loader('transient')
  await loader('transient')
  expect(calls.filter((s) => s === 'transient')).toHaveLength(2)
})
```

- [x] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/unit/plantumlLoader.test.ts`
Expected: FAIL（找不到 `plantumlLoader.ts` / `renderQueue.ts`）。

- [x] **Step 3: Implement queue and loader**

抽出 `renderQueue.ts`，更新 `mermaidLoader.ts` 引用与重导出；实现 `plantumlLoader.ts` 的 LRU、队列内查缓存、UTF-8 base64 与 HTML 转义。缓存键只用源码字符串；缓存只在内存中，不持久化。

- [x] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/unit/plantumlLoader.test.ts tests/unit/mermaidQueue.test.ts`
Expected: PASS。

- [x] **Step 5: Commit**

```bash
git add src/renderer/src/editor/renderQueue.ts src/renderer/src/editor/mermaidLoader.ts src/renderer/src/editor/plantumlLoader.ts tests/unit/plantumlLoader.test.ts
git commit -m "feat: add plantuml renderer loader"
```

---

### Task 4: 编辑器代码块与样式 + e2e

**Files:**
- Modify: `src/renderer/src/editor/plugins/codeBlock.ts`
- Modify: `src/renderer/src/editor/index.css`
- Create: `tests/fixtures/plantuml.md`
- Create: `tests/e2e/plantuml.spec.ts`

**Interfaces:**
- Consumes：`renderPlantUml(source)`、`plantUmlSvgDataUrl(svg)`（Task 3）；`window.hypora.renderPlantUml`（Task 2）。
- Produces（DOM/CSS 契约）:
  - `plantuml` 语言（忽略大小写）代码块添加类 `hypora-code-block is-plantuml`；`mermaid` 仍为 `is-mermaid`；
  - 渲染成功显示 `.hypora-code-display img[alt="PlantUML 图表"]`，`src` 为 `data:image/svg+xml;base64,...`；
  - 渲染中 `.hypora-code-display` 含文字 `PlantUML 渲染中…` 与类 `hypora-diagram-loading`；
  - 语法错误 `.hypora-code-display.hypora-plantuml-error` 文本以 `PlantUML 渲染失败：` 开头；
  - 点击显示区把选区移到代码块源码开头并聚焦；聚焦时隐藏 `.hypora-code-display`、显示 `.hypora-code-source`；未聚焦且源码/类型变化后重渲染；
  - 失败重试规则：语法错误记录为已渲染键不反复请求；`kind: 'runtime'` 失败记录临时失败键，聚焦再失焦、源码改变或节点重建才重试；语言切到非图表时清空显示。

- [x] **Step 1: Create fixture and write failing e2e**

`tests/fixtures/plantuml.md`：

````markdown
# PlantUML 示例

```plantuml
@startuml
Alice -> 张三 : 你好
张三 --> Alice : 收到
@enduml
```

```plantuml
@startuml
class 用户 {
  +姓名: String
}
class 订单
用户 --> 订单 : 下单
@enduml
```

```plantuml
@startuml
class A
A -->
@enduml
```

后面的段落
````

`tests/e2e/plantuml.spec.ts` 写 4 个用例（使用 `copyFixture`、`launchApp`、`tmpDir`、`readFileSync`/`writeFileSync`）：
1. `PlantUML 代码块渲染为图表，语法错误显示错误，点图表切到源码并可编辑保存`：打开 `plantuml.md`，`editor.locator('.hypora-code-block.is-plantuml')` 数量为 3；第 1 个 `.hypora-code-display img` 可见，取 `src` 解码 base64 后包含 `张三` 或 `你好`；第 3 个 `.hypora-code-display.hypora-plantuml-error` 可见且包含 `PlantUML 渲染失败`；点击第 1 个显示区，`.hypora-code-source` 可见且包含 `Alice -> 张三`；点击源码文本、按 `End`/`Enter`/输入 `Alice --> 李四 : 完成`，点击 `后面的段落` 段落，等待 `.hypora-code-display img` 可见，解码后包含 `李四`；`Control+S` 后读取文件包含 `Alice --> 李四 : 完成` 且仍含原始 `@startuml` 与 `Alice -> 张三`。
2. `PlantUML 渲染不把文档标脏且未修改保存字节不变`：复制 `plantuml.md` 并记录原始字节；打开后等待前两个图片可见，标题不含 `*`；`Control+S` 后文件字节与原始完全相同。
3. `PlantUML 拒绝 include/includeurl 且不读取本机文件`：在 tmp 目录写含唯一标记 `HYporaSecretToken` 的文件和两个 `plantuml` 代码块（`!include <正斜杠路径>`、`!includeurl https://example.com/x.puml`），打开后等待两个 `.hypora-plantuml-error` 可见，文本含 `PlantUML 渲染失败`；断言编辑器 `innerHTML` 与页面文本都不含 `HYporaSecretToken`，没有 `.hypora-code-display img`。
4. `一个 plantuml 代码块包含多张图时提示拆分`：写一个代码块内含两个 `@startuml...@enduml`，打开后 `.hypora-plantuml-error` 可见且含 `拆分为多个`（不含 `img`）。

- [x] **Step 2: Build and run e2e to verify failure**

Run: `npm run build`，然后 `npx playwright test tests/e2e/plantuml.spec.ts --reporter=line`
Expected: FAIL（没有 `.is-plantuml` / `.hypora-code-display img` / `.hypora-plantuml-error`）。

- [x] **Step 3: Implement editor integration**

修改 `codeBlock.ts`：抽出 `DiagramKind` 与渲染键，通用化 `applyLanguage`/`scheduleDiagram`/`refresh`/`handleDisplayMouseDown`；保留 Mermaid 的 DOM 类与错误文案；PlantUML 成功时用 `document.createElement('img')` 设置 `src = plantUmlSvgDataUrl(result.svg)`、`alt = 'PlantUML 图表'`、`draggable = false`；错误时设置对应类并 textContent；按上面重试规则维护 `renderedKey` / `transientFailedKey` / `wasFocused`，聚焦切换时清除临时失败以便重试。

修改 `index.css`：把 548–583 行的 Mermaid 显示/隐藏、卡片、`svg` 样式扩展为 `.is-mermaid, .is-plantuml`；`svg, img` 都 `display:block; max-width:100%; height:auto; margin:0 auto`；错误类 `.hypora-mermaid-error, .hypora-plantuml-error` 共用危险样式；新增 `.hypora-code-display.hypora-diagram-loading { color: var(--hypora-muted); font-size: 0.9em; text-align: center; }`。

- [x] **Step 4: Build and run e2e and regressions to verify they pass**

Run: `npm run build`，然后 `npx playwright test tests/e2e/plantuml.spec.ts tests/e2e/mermaid.spec.ts tests/e2e/lazy-load.spec.ts --reporter=line`
Expected: 全部 PASS（PlantUML 4 个 + Mermaid + lazy-load）。

- [x] **Step 5: Commit**

```bash
git add src/renderer/src/editor/plugins/codeBlock.ts src/renderer/src/editor/index.css tests/fixtures/plantuml.md tests/e2e/plantuml.spec.ts
git commit -m "feat: render plantuml code blocks"
```

---

### Task 5: 导出 HTML/PDF/打印与 Word 快照

**Files:**
- Modify: `src/renderer/src/export/markdownToHtml.ts`
- Modify: `src/renderer/src/export/buildExportDocument.ts`
- Modify: `src/renderer/src/export/standaloneHtml.ts`
- Modify: `src/renderer/src/export/docxModel.ts`
- Modify: `src/shared/docx.ts`
- Modify: `src/main/lib/docxValidation.ts`
- Modify: `tests/unit/exportHtml.test.ts`、`tests/unit/docxModelBuilder.test.ts`、`tests/unit/docxValidation.test.ts`
- Modify: `tests/fixtures/export/note.md`、`tests/e2e/export.spec.ts`、`tests/e2e/word-export.spec.ts`

**Interfaces:**
- Consumes：`renderPlantUml`（Task 3）、`plantUmlImageHtml`（Task 3）。
- Produces:
  - `ExportAssets` 增加 `renderPlantUml(source: string): Promise<PlantUmlRenderResult>`。
  - `renderExportBody` 对 `lang === 'plantuml'` 成功输出 `<div class="plantuml-diagram"><img src="data:image/svg+xml;base64,..." alt="PlantUML 图表"></div>`，失败输出 `<pre class="plantuml-error">PlantUML 渲染失败：...</pre>`（错误文本经 `escapeHtml`）。
  - `buildExportDocument.ts` 的 assets 接 `renderPlantUml: (source) => renderPlantUml(source)`。
  - `standaloneHtml.ts` 的 `EXPORT_CSS` 增加 `.plantuml-diagram`（同 Mermaid 卡片样式）及 `.plantuml-diagram img { max-width: 100%; height: auto; display: block; margin: 0 auto; }`，`.plantuml-error` 同 Mermaid 错误样式；打印 `break-inside: avoid` 列表加入 `.plantuml-diagram`。
  - `DocxSnapshotKind` 增加 `'plantuml'`；`docxModel.ts` 把 `.plantuml-diagram` 视为块级元素并生成 `snapshotData('plantuml', el.outerHTML, 'PlantUML 图表')`，`collectInlines` 遇到 `.plantuml-diagram` 同样生成快照，`convertPre` 把 `.plantuml-error` 按普通段落文本处理；`isBlockElement` 识别 `.plantuml-diagram`。
  - `docxValidation.ts` 的 `SNAPSHOT_KINDS` 加入 `'plantuml'`（`snapshotHtml` 已允许 `data:image/svg+xml;base64` 图片；保持 CSP 与既有校验）。

- [x] **Step 1: Write failing unit tests and update fixtures**

- `tests/unit/exportHtml.test.ts`：`stubAssets` 增加 `renderPlantUml`（含 `bad` 返回 `{ ok: false, kind: 'syntax', message: 'Parse error' }`，否则 `{ ok: true, svg: '<svg id="p"><text>中文</text></svg>' }`）；新增用例断言 plantuml 输出包含 `<div class="plantuml-diagram"><img src="data:image/svg+xml;base64,`、`alt="PlantUML 图表"`，解码 base64 得到原 SVG 且含 `中文`，失败包含 `<pre class="plantuml-error">PlantUML 渲染失败：Parse error</pre>`；独立 HTML 文档测试断言 CSS 含 `.plantuml-diagram` 与 `.plantuml-error`。
- `tests/unit/docxModelBuilder.test.ts`：`stubAssets`/`svgAssets` 增加 `renderPlantUml`；新增/扩展现有用例：含 plantuml 代码块时 `model.blocks` 中出现 `{ type: 'snapshot', kind: 'plantuml', alt: 'PlantUML 图表' }`，其 `html` 含 `id="docx-snapshot"`、`<div class="plantuml-diagram">` 与 `data:image/svg+xml;base64,`；语法错误 plantuml 代码块转为文本段落 `PlantUML 渲染失败：...`；`parseDocxExportRequest` 接受该模型。
- `tests/unit/docxValidation.test.ts`：新增用例断言 `parseDocxExportRequest` 接受 `kind: 'plantuml'` 的合法 snapshot，仍拒绝其中带 `<script>`/事件属性的 snapshot。
- `tests/fixtures/export/note.md`：在 Mermaid 代码块后增加一个含中文标签的合法 `plantuml` 代码块。
- `tests/e2e/export.spec.ts`：HTML 导出断言包含 `<div class="plantuml-diagram"><img src="data:image/svg+xml;base64,`，用正则取出 src 解码后包含 `张三` 或 `你好`，且不含 `<?plantuml`、`src="http`；PDF 用例随 fixture 一并经过 PlantUML。
- `tests/e2e/word-export.spec.ts`：快照数量断言从 `>= 3` 改为 `>= 4`，仍逐张校验 PNG。

- [x] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/unit/exportHtml.test.ts tests/unit/docxModelBuilder.test.ts tests/unit/docxValidation.test.ts`
Expected: FAIL（`ExportAssets` 缺少 `renderPlantUml` 类型/实现，或 plantuml 未生成图片/快照）。

- [x] **Step 3: Implement export, styles and Word snapshot support**

按 Interfaces 修改六个源码文件；`docxModel` 中处理顺序放在 `.mermaid-diagram` 分支旁，`convertPre` 的错误类同时覆盖 `mermaid-error` 与 `plantuml-error`。不要改变 Mermaid 输出与既有快照结构。

- [x] **Step 4: Run unit and e2e tests to verify they pass**

Run: `npx vitest run tests/unit/exportHtml.test.ts tests/unit/docxModelBuilder.test.ts tests/unit/docxValidation.test.ts tests/unit/docxWriter.test.ts tests/unit/docxShared.test.ts`
Expected: PASS。

Run: `npm run build`，然后 `npx playwright test tests/e2e/export.spec.ts tests/e2e/word-export.spec.ts tests/e2e/print.spec.ts --reporter=line`
Expected: PASS（HTML/PDF/打印/Word 用例全部通过）。

- [x] **Step 5: Commit**

```bash
git add src/renderer/src/export/markdownToHtml.ts src/renderer/src/export/buildExportDocument.ts src/renderer/src/export/standaloneHtml.ts src/renderer/src/export/docxModel.ts src/shared/docx.ts src/main/lib/docxValidation.ts tests/unit/exportHtml.test.ts tests/unit/docxModelBuilder.test.ts tests/unit/docxValidation.test.ts tests/fixtures/export/note.md tests/e2e/export.spec.ts tests/e2e/word-export.spec.ts
git commit -m "feat: export plantuml diagrams"
```

---

### Task 6: 打包冒烟、许可与文档、全量验证与推送

**Files:**
- Modify: `scripts/packaged-smoke.mjs`
- Modify: `package.json`（`extraResources` 增加 `resources/licenses` → `licenses`）
- Create: `THIRD_PARTY_NOTICES.md`
- Modify: `README.md`、`docs/superpowers/plans/2026-12-25-plantuml-render.md`（勾选）
- Modify（本机、gitignore）: `.superpowers/sdd/2026-12-25-plantuml-render/progress.md`

**Interfaces:**
- `scripts/packaged-smoke.mjs`：smoke 文档增加合法 `plantuml` 代码块（中文标签），启动后等待 `#app .ProseMirror .hypora-code-block.is-plantuml .hypora-code-display img` 可见；支持环境变量 `HYPORA_SMOKE_EXE` 覆盖待测可执行文件路径（默认仍为 `dist/win-unpacked/Hypora.exe`）；Word 导出日志输出 PlantUML/快照信息，快照断言更新为 `>= 4`（内联公式 + 块级公式 + Mermaid + PlantUML）。
- 许可与文档：
  - `THIRD_PARTY_NOTICES.md` 说明 PlantUML 1.2026.10 GPL-3.0-or-later、版权归属、随包原生文件来源与对应源码地址（`https://github.com/plantuml/plantuml/releases/tag/v1.2026.10`），以及 Hypora 本身 GPL-3.0。
  - README 特性区增加 PlantUML 离线渲染说明（```` ```plantuml ````、点击切源码、内置运行时不需 Java、`!include`/`!includeurl` 禁用、Smetana 布局）；已知限制说明首次渲染开销、无 Graphviz、不写回 Markdown、安装包体积增加；开发区说明 `prepare:plantuml` 会自动下载约 50 MB 固定版本运行时到 `.cache`/`resources/plantuml`，以及 `HYPORA_PLANTUML_CACHE_ROOT` 仅用于测试隔离。
- 进度 ledger：记录设计/计划路径、任务实现摘要、TDD 红绿、单测/e2e 数量、安装包大小/SHA256、普通路径与中文路径 packaged smoke 结果、提交与推送。

- [x] **Step 1: Write/update packaged smoke first**

修改 `scripts/packaged-smoke.mjs`，按 Interfaces 加入 PlantUML 块、`HYPORA_SMOKE_EXE`、UI 图片等待与 `>= 4` 快照断言。

- [x] **Step 2: Run packaged smoke to verify it fails against old build**

Run: `node scripts/packaged-smoke.mjs`
Expected: 在重新打包前的旧 `dist` 上 FAIL（找不到 `.hypora-code-block.is-plantuml` 图片或快照不足 4）。

- [x] **Step 3: Add notices/licenses, README and ledger updates**

写入 `THIRD_PARTY_NOTICES.md`，更新 `package.json` `extraResources` 与 `README.md`，创建/更新 `.superpowers/sdd/2026-12-25-plantuml-render/progress.md`；检查 `git diff --check`。

- [x] **Step 4: Run full validation and package**

Run: `npm run build`；`npx vitest run`
Expected: 构建成功；所有单测通过（既有 57 文件/245 用例 + Task 1–5 新增用例，记录实际数量）。

Run: `npx playwright test --reporter=line --global-timeout=1500000`
Expected: 全部通过，共 231 个用例（原 227 + PlantUML 4）；若系统剪贴板被占用导致粘贴用例阻塞，先确认剪贴板恢复后重跑全量。

Run:
```powershell
$env:ELECTRON_MIRROR='https://npmmirror.com/mirrors/electron/'
$env:ELECTRON_BUILDER_BINARIES_MIRROR='https://npmmirror.com/mirrors/electron-builder-binaries/'
npm run dist
```
记录 `dist\Hypora-Setup-0.1.0.exe` 字节数与 SHA256，确认打包包含 `resources\plantuml\native\plantuml.exe`、`manifest.json` 与 `resources\licenses`。

- [x] **Step 5: Run packaged smoke on ASCII and Chinese paths**

Run: `node scripts/packaged-smoke.mjs`
Expected: `PACKAGED SMOKE PASSED`，日志显示 PlantUML 图表渲染、4 张快照。

将 `dist\win-unpacked` 复制到含中文的目录（如 `C:\ProgramData\胡先生-Hypora-smoke\win-unpacked`），设置 ASCII 缓存目录（如 `C:\ProgramData\hypora-smoke-cache`）并运行：
```powershell
$env:HYPORA_SMOKE_EXE='C:\ProgramData\胡先生-Hypora-smoke\win-unpacked\Hypora.exe'
$env:HYPORA_PLANTUML_CACHE_ROOT='C:\ProgramData\hypora-smoke-cache'
node scripts/packaged-smoke.mjs
```
Expected: `PACKAGED SMOKE PASSED`；`C:\ProgramData\hypora-smoke-cache\1.2026.10\native\plantuml.exe` 与 `manifest.json` 存在；清理测试临时目录（不要删除用户文件）。

- [x] **Step 6: Commit smoke, docs and plan; push**

```bash
git add scripts/packaged-smoke.mjs
git commit -m "test: cover plantuml in packaged smoke"
git add package.json README.md THIRD_PARTY_NOTICES.md docs/superpowers/plans/2026-12-25-plantuml-render.md
git commit -m "docs: document plantuml rendering"
git push origin main
git rev-parse HEAD origin/main
```
Expected: 本地与 `origin/main` 相同；若 GitHub DNS/连接失败重试推送。将最终提交哈希与验证结果补进本机 ledger。

### Task 7（最终评审修复波）: `newpage`/布局预检、标签切换重试、大快照 Word 导出与文档更新

**背景：** 最终整分支评审发现 `newpage` 静默只保留第一页、运行时失败切回标签不重试、大型合法 PlantUML 快照被 Word 导出上限拒绝，以及非 Smetana 布局原始错误与第三方声明未随包等问题。按用户裁定继续使用原生 `plantuml.exe` 与 ProgramData 缓存，不改为 JRE/jar。

**Files:**
- Modify: `src/main/lib/plantumlRender.ts`、`src/main/plantuml.ts`、`src/renderer/src/editor/plugins/codeBlock.ts`、`src/renderer/src/editor/MarkdownEditor.tsx`、`src/renderer/src/editor/editorInstances.ts`、`src/main/lib/docxValidation.ts`
- Modify: `package.json`、`README.md`、`THIRD_PARTY_NOTICES.md`、设计文档
- Tests: `tests/unit/plantumlRender.test.ts`、`tests/unit/plantumlHandler.test.ts`（新增）、`tests/unit/docxValidation.test.ts`、`tests/unit/docxModelBuilder.test.ts`、`tests/unit/packagingConfig.test.ts`、`tests/e2e/plantuml.spec.ts`、`tests/e2e/helpers.ts`

**Implementation notes:**
- 输入预检 `validatePlantUmlSource` 在启动运行时前拒绝注释外的 `newpage`（支持 `'` 行注释与 `/' ... '/` 块注释、普通行忽略字符串、预处理指令行连字符串一并检查以防宏/变量绕过）与非 `smetana` 的 `!pragma layout`，错误为 `kind: 'syntax'` 且使用中文提示（`newpage` 含“拆分为多个”）；`src/main/plantuml.ts` 的 `validateSource` 调用该预检。输出级 `<svg>` 计数只防拼接多图，无法检测 `newpage`（原生 `-pipe -tsvg` 对 `newpage` 退出码 0、只输出第一页）。
- `EditorRuntime`/`CodeBlockContext` 新增 `diagramResetters`；代码块节点视图注册回调清除临时运行时失败键（`handleDiagramFocusChange`），`MarkdownEditor` 复用实例分支在刷新事务前调用，成功/语法错误键保持不变。
- `docxValidation` 快照上限调整为单条 12,000,000、总量 16,000,000（约 8 MiB stdout base64 后 ~11.2M + 包装），保留安全扫描与 21×1M 总量拒绝。
- `build.extraResources` 打包 `THIRD_PARTY_NOTICES.md` 到 `resources/THIRD_PARTY_NOTICES.md`。
- README 更新：单块单图、`newpage`/多图拆分提示、仅 Smetana、原生运行时字体枚举限制（`NoClassDefFoundError`）及安装包内许可声明路径。

**Verification:**
- 先写失败测试并记录 RED：`plantumlRender` 预检与 `<?plantuml-src?>` 清理、`plantumlHandler` 处理器校验、大型 PlantUML 快照 `htmlToDocxModel` + `parseDocxExportRequest`、`packagingConfig`、`plantuml.spec.ts` 真实运行时 `newpage`/布局预检与标签切换重试。
- `npx vitest run` 全部通过；`npm run build` 通过；聚焦 e2e（`plantuml`、`mermaid`、`lazy-load`、`export`、`word-export`、`tabs`）通过；全量 `npx playwright test --reporter=line --global-timeout=1500000` 通过。
- `ELECTRON_MIRROR`/`ELECTRON_BUILDER_BINARIES_MIRROR` 下 `npm run dist`，记录安装包字节数与 SHA256，确认资源包含 `THIRD_PARTY_NOTICES.md`；ASCII 与中文路径 packaged smoke 通过；仅清理测试临时目录。
- 更新 `.superpowers/sdd/2026-12-25-plantuml-render/progress.md` 与 `task-7-report.md`；提交代码/测试/文档（不推送，等待复核）。
