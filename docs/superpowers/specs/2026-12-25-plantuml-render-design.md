# PlantUML 离线渲染设计（2026-12-25）

## 背景与目标

Hypora 目前用 Mermaid 在渲染进程内按需绘制图表，用 KaTeX 渲染公式；PlantUML 只有 Java 官方实现，没有同等的纯前端库。本设计为 Hypora 增加 `plantuml` 代码块的所见即所得渲染，同时守住项目“本地优先、内容不上传”的承诺。

目标：

- 文档中的 ```` ```plantuml ```` 代码块在所见即所得编辑器中渲染为图表；点击图表进入源码编辑，离开代码块后重新渲染，与 Mermaid 的交互一致。
- 支持中文标签和中文注释；语法错误显示中文错误提示而不是崩溃或空白。
- 完全离线：源码不发给任何服务器，渲染不访问网络；`!include`、`!includeurl`、`!import`、`!importurl` 等读取本机文件或远程 URL 的能力全部禁用。
- 用户无需安装 Java；安装包内置原生运行环境。正常文档启动不启动 PlantUML 进程，文档中没有 PlantUML 块时不产生额外开销。
- HTML、PDF、打印和 Word 导出都包含 PlantUML 图表；Word 中为嵌入的 PNG 快照，HTML 中为自包含的 SVG 图片。
- 不改写 Markdown、不把文档标脏、不改变未编辑文件的字节。

非目标：

- 不接入公共或自建 PlantUML 服务器，不提供服务器地址配置。
- 不做输入时实时预览（与 Mermaid 一样在离开代码块后渲染）、不做 PlantUML GUI 编辑、不输出 PNG、不导出可编辑 PlantUML 源码。
- 不捆绑 Graphviz；布局统一使用 PlantUML 内置的 Smetana 引擎，非 `smetana` 的 `!pragma layout` 取值直接拒绝。
- 不支持在一个代码块里用 `newpage` 生成多页图；检测到 `newpage`（注释外）时提示拆分为多个代码块。
- 已知并接受的限制：原生运行时枚举系统字体时，`skinparam defaultFontName "Microsoft YaHei"`、`"SimSun"` 等设置可能报 `NoClassDefFoundError`；继续使用原生 `plantuml.exe` 与 ProgramData 缓存方案，不改为 JRE/jar。
- 不支持从文档内引用外部 `.puml` 文件或主题网络地址。
- 不改变 Linux/macOS 打包（本项目仅支持 Windows x64）。

反目标：

- 为了渲染把图源码发送到第三方服务。
- 要求用户自己安装 Java 或手动配置路径。
- 让 PlantUML 运行时拖慢应用启动或普通文档编辑。
- 让不可信文档通过 PlantUML 指令读取本机文件、访问网络或向编辑器注入脚本/样式。
- 在中文安装路径下静默失败或要求用户自行改目录；原生路径问题必须由应用自动兜底。

## 约束

- 仅 UTF-8，保留 BOM，拒绝非 UTF-8；“不动就不变”、不丢数据。
- 界面中文，代码与提交英文，提交使用 `feat:`/`fix:`/`test:`/`chore:`/`docs:` 前缀；不新增 npm 依赖，不运行 `npm install`。
- 直接在主分支工作；不修改真实笔记库与用户正在运行的旧 Hypora 进程。
- 安装路径必须兼容中文用户名（本机为 `C:\Users\胡先生\...`）。
- 用户已选择“C：内置渲染引擎”。

## 方案选择

此前讨论过的方案：

- A 公共 PlantUML 服务器：简单但外发源码，与本地优先冲突。
- B 调用本机 Java：离线但要求用户安装和配置 Java。
- C 内置渲染引擎：开箱即用、完全离线，代价是安装包增大。
- D 可配置服务器（MarkText 式）：灵活但默认公共服务器仍会外发源码。
- E Kroki 网关：能力更多但偏重，同样有外发或自建服务成本。
- F 纯 JS/WASM 重写：没有官方完整实现，兼容性风险高。

用户已选择 C。C 内部比较过两种官方二进制：

1. **GraalVM 原生 `plantuml.exe`**（v1.2026.10，zip 49,537,777 字节，解压约 128 MB，无需 JVM，自带 DLL）：
   - 实测在纯英文路径 `C:\ProgramData\hypora-plantuml-test` 可离线渲染中文 SVG，首次渲染约 0.32–0.44 秒；放到 `C:\ProgramData\胡先生-test` 或含 `胡先生` 的用户目录后启动即报 `UnsatisfiedLinkError: No awt in java.library.path`。
   - 因为大多数用户安装到英文目录，原生版的体积和速度优势明显，**选它作为主运行时**；中文路径问题通过“自动准备英文路径缓存”兜底（见下文），不让用户手动改安装目录。
2. **Eclipse Temurin JRE 21 + `plantuml.jar`**（JRE zip 49,108,427 字节，jar 28,037,129 字节）：
   - 实测放在含中文的目录下可正常渲染，首次渲染约 1.4–2.1 秒；作为对照，不随包分发（否则安装包约增大 70~80 MB，且首次图渲染更慢）。

同时确认：

- PlantUML 1.2026.10 原生可执行文件由同一份源码编译，版本输出为 GPL 源码分发，授权 GPL-3.0-or-later；不需再捆绑 Temurin JRE。
- 不捆绑 Graphviz，启动参数固定 `-Playout=smetana`；PlantUML 1.2026.10 内置 Smetana 布局。
- `PLANTUML_SECURITY_PROFILE=SANDBOX` 在原生版上同样生效，会拒绝 `!include` 和 `!includeurl`（实测均返回错误，不读取文件/不打开 URL）。
- 安装包预计从约 167 MB 增加到约 210~220 MB（+45~55 MB，最终以实际打包为准）。

## 详细设计

### 1. 运行时分发与构建

- 运行时文件由新脚本 `scripts/prepare-plantuml.mjs` 准备到 `resources/plantuml/`（gitignore，不入库）：
  - `resources/plantuml/native/`：解压后的原生 `plantuml.exe` 及同目录 DLL（`awt.dll`、`fontmanager.dll` 等）；
  - `resources/licenses/`（入库）：PlantUML GPL 文本与源码地址。
- 脚本只使用 Node 内置能力，不引入 npm 依赖；固定版本 URL 与 SHA256：
  - `native-plantuml-windows-amd64-1.2026.10.zip`，SHA256 `15cbbed35cbc7a35a22090168b0b346ee3babd290dc23b6e51b291cc9554d709`。
- 脚本下载到缓存目录（如 `.cache/plantuml/`，gitignore），校验 SHA256 后解压；支持重试与已有缓存复用，也允许通过环境变量指定镜像 URL。已准备且版本匹配时快速跳过，避免每次构建重新下载。
- `npm run build` 之前自动执行 `prepare:plantuml`（`dev` 同理），这样 `npm run dev`、`npm run test:e2e`、CI 和 `npm run dist` 都能拿到运行时；首次构建需要联网下载约 50 MB 资源。
- `package.json` 的 `build.extraResources` 将 `resources/plantuml` 映射到打包后的 `process.resourcesPath/plantuml`。
- 新增仓库级 `THIRD_PARTY_NOTICES.md` 与 README 说明，包含 PlantUML 授权与源码链接；`build.extraResources` 同时将 `THIRD_PARTY_NOTICES.md` 打包到安装包 `resources/THIRD_PARTY_NOTICES.md`，安装包内保留许可证文件。

### 2. 主进程渲染服务

- 新增 IPC：`IPC.renderPlantUml = 'plantuml:render'`，共享类型：
  - `PlantUmlRenderResult = { ok: true; svg: string } | { ok: false; message: string; kind: 'syntax' | 'runtime' }`。
  - `kind: 'syntax'` 表示确定性错误（PlantUML 语法错误、被 SANDBOX 拒绝的 include、源码过长/为空、单块包含多张图等）；`kind: 'runtime'` 表示临时/环境错误（超时、启动失败、运行时缺失、缓存复制失败、输出无效）。
- 预加载脚本暴露 `window.hypora.renderPlantUml(source)`，`env.d.ts` 同步类型。
- 新增 `src/main/plantuml.ts`，在 `app.whenReady` 中注册 handler：
  - 路径解析与中文路径兜底：
    - 打包后运行时源目录取 `process.resourcesPath/plantuml/native`；开发/测试取 `app.getAppPath()/resources/plantuml/native`（带 `process.cwd()` 回退）。
    - 若源目录路径全是 ASCII 字符，直接使用该目录中的 `plantuml.exe`。
    - 若源目录路径含非 ASCII 字符，使用 ASCII 缓存目录 `%ProgramData%\Hypora\plantuml\1.2026.10\native`（取系统 `ProgramData` 或回退 `C:\ProgramData`；测试可用环境变量覆盖缓存根目录）。
    - 缓存完整性：`prepare-plantuml.mjs` 解压后生成 `manifest.json`（列出每个运行时文件的相对路径、大小与 SHA256），随运行时一起进入安装包。主进程每个进程首次使用缓存时先按 manifest 校验缓存文件；全部匹配才执行，缺失或不匹配则从安装包重新复制到同级临时目录并校验后原子重命名。若其他实例已先完成复制，则重新校验胜出的目录后再使用；复制、校验或重命名失败返回明确运行时错误（提示无法在中文路径下准备运行时），绝不执行未通过校验的缓存文件。业务渲染不改动安装目录；缓存按版本分目录，避免升级后误用旧文件。
  - 参数固定为：`-pipe -tsvg -charset UTF-8 -Playout=smetana --disable-metadata --no-error-image`；子进程环境变量设置 `PLANTUML_SECURITY_PROFILE=SANDBOX`。
  - 通过 `spawn` 以参数数组启动（不经过 shell），源码通过 stdin 传入、SVG 从 stdout 读取，不把源码写到磁盘。
  - 限制：源码最大约 256 KiB；单次渲染超时 20 秒；stdout 上限 8 MiB、stderr 上限 256 KiB；超限或超时立即终止子进程并返回错误。主进程内串行排队，避免多个文档同时拉起多个原生进程；应用退出时清理仍存活的子进程。
  - 输入校验：非字符串、空/过长源码返回错误；启动子进程前执行源码预检（`validatePlantUmlSource`）：拒绝注释外的 `newpage`（忽略行首 `'` 行注释与 `/' ... '/` 块注释，普通行忽略双引号字符串；预处理指令行 `!define`/`!macro`/`!procedure`/变量赋值等连同字符串一并检查，避免宏或变量隐藏 `newpage`），并拒绝非 `smetana` 的 `!pragma layout` 取值（允许 `!pragma layout smetana`）。预检失败返回 `kind: 'syntax'`，`newpage` 消息包含“拆分为多个”与 `newpage`，布局消息说明仅支持 Smetana 并给出 `!pragma layout smetana`。其余安全限制由 SANDBOX 完成。
  - 输出校验：退出码必须为 0；输出必须恰好包含一张 SVG（去除首尾空白后以 `<svg` 开头、以 `</svg>` 结尾，且只出现一个顶层 `<svg` 根，防止把多张图拼接成一个损坏的图片）；移除 PlantUML 版本/源码元数据处理指令（`<?plantuml ...?>`、`<?plantuml-src ...?>`）；不返回 HTML 错误页。一个代码块包含多个 `@startuml`/`@enduml` 图时输出会拼接多张 SVG，返回 `kind: 'syntax'` 错误，提示用户拆分为多个 `plantuml` 代码块，不静默只取第一张。注意：PlantUML 1.2026.10 原生 `-pipe -tsvg` 遇到 `newpage` 时退出码为 0、stderr 为空且只输出第一页 SVG，输出级 `<svg>` 计数无法检测 `newpage`，必须依赖上述输入预检。
  - 错误转换：PlantUML 错误输出形如 `ERROR\n<行号>\n<原因>\nError line ...`，解析为易读中文消息（如 `第 3 行：Syntax Error?`）；PlantUML 退出码 200 的错误、include 被禁、源码校验失败和多图都归为 `kind: 'syntax'`，超时、启动失败、运行时缺失/缓存失败、输出无效归为 `kind: 'runtime'`；所有错误都通过 `{ok:false,message,kind}` 返回，不向渲染进程抛异常。
- 正常启动不调用该 handler、不加载 PlantUML；只有实际渲染 PlantUML 代码块时才按需启动原生进程。

### 3. 渲染进程加载器与编辑器

- 新增 `src/renderer/src/editor/plantumlLoader.ts`：
  - 复用/抽取现有串行队列（`createSerialQueue`），避免 Mermaid 与 PlantUML 同时堆积大量渲染任务。
  - 调用 `window.hypora.renderPlantUml(source)`；按源码维护 LRU 结果缓存（容量约 64 条）。**仅缓存成功结果与 `kind: 'syntax'` 的确定性错误**；`kind: 'runtime'` 的临时失败不缓存，让用户再次聚焦/离开代码块、切换标签或编辑后可以自动重试，避免一次超时或临时缓存问题让该块在本次会话永久停在失败状态。缓存只在本会话内存中，不持久化。
  - 提供把 SVG 转为自包含图片的工具：去掉首尾空白后按 UTF-8 编码为 base64，生成 `data:image/svg+xml;base64,...`，并生成带 `alt="PlantUML 图表"` 的 `<img>`。
  - 渲染结果以 `<img>` 而不是内联 SVG 放入页面：PlantUML SVG 的样式、交互元素与外部引用被隔离在图片上下文，不会污染编辑器 DOM；也不需要把 PlantUML 源码/元数据写入导出 HTML。
- 修改 `src/renderer/src/editor/plugins/codeBlock.ts`：
  - 将当前仅针对 Mermaid 的逻辑扩展为图表类型（`mermaid` / `plantuml` / 无）；语言判断忽略大小写，`plantuml` 块添加 `is-plantuml` 类（保留 `is-mermaid` 行为）。
  - 未聚焦时在源码变化后渲染；显示 `PlantUML 渲染中…` 占位，成功替换为图片，失败显示 `PlantUML 渲染失败：<消息>` 并使用 `hypora-plantuml-error` 样式；点击图片切回源码编辑；输入法组词不触发渲染。
  - 用“图表类型 + 源码”作为最近一次渲染键，语言切换时也能正确重渲染。
  - 切换标签复用编辑器实例时，代码块节点视图向 `EditorRuntime.diagramResetters` 注册复位回调（清除临时运行时失败键，成功/语法错误键保持不变）；`MarkdownEditor` 在可复用分支的布局刷新事务前调用这些回调，使运行失败在切回标签后重新调度渲染。
- `src/renderer/src/editor/index.css`：
  - 把 Mermaid 的源码/显示切换、卡片背景、边框、滚动、错误样式扩展到 `.is-plantuml`；图片 `display:block; max-width:100%; height:auto; margin:0 auto`；加载占位使用弱化文字颜色。
  - PlantUML SVG 自带白色背景（`background:#FFFFFF`），保持白底以保证深色主题下文字可读；外层沿用现有图表卡片颜色。

### 4. 导出与打印

- `src/renderer/src/export/markdownToHtml.ts`：
  - `ExportAssets` 增加 `renderPlantUml(source)`；代码块 `lang === 'plantuml'` 时优先走 PlantUML 渲染。
  - 成功输出 `<div class="plantuml-diagram"><img src="data:image/svg+xml;base64,..." alt="PlantUML 图表"></div>`；失败输出 `<pre class="plantuml-error">PlantUML 渲染失败：...</pre>`。
- `src/renderer/src/export/buildExportDocument.ts`：把 `renderPlantUml` 接到加载器，供 HTML/PDF/打印/Word 共用；同一文档中的相同源码复用缓存。
- `src/renderer/src/export/standaloneHtml.ts`：
  - 增加 `.plantuml-diagram` 卡片样式（与 Mermaid 一致，白底、边框、居中、图片最大宽度 100%）和 `.plantuml-error` 错误样式；打印分页避免规则把 `.plantuml-diagram` 纳入 `break-inside: avoid`。
- Word 导出：
  - `src/shared/docx.ts` 的 `DocxSnapshotKind` 增加 `'plantuml'`。
  - `docxModel.ts` 把 `.plantuml-diagram` 识别为块级元素，生成 `kind: 'plantuml'`、`alt: 'PlantUML 图表'` 的快照；`.plantuml-error` 按普通段落文本处理；`isBlockElement`/`collectInlines` 同步识别。
  - `src/main/lib/docxValidation.ts` 的 `SNAPSHOT_KINDS` 增加 `'plantuml'`；现有 `snapshotHtml` 已允许 `data:image/svg+xml;base64` 图片与 `img-src data:` CSP，快照窗口会把图片截成 PNG。快照 HTML 上限调整为单条 12,000,000 字符、总量 16,000,000 字符：PlantUML 8 MiB stdout 上限（`PLANTUML_MAX_STDOUT_BYTES`）经 base64（×4/3）约 11.2M 字符，加上快照包装 HTML/CSS 后可正常导出 Word，同时 21×1M 超限快照总量仍会被拒绝；所有快照 HTML 仍逐条经过 `isSafeSnapshotHtml` 校验。
  - `docxWriter` 按快照通用逻辑写入，无需按种类分支。
- 打印/PDF：两者都使用 `buildExportDocument` 生成的静态 HTML，PlantUML 图片随 HTML 一起渲染，无需额外逻辑。

### 5. 安全与稳定性

- PlantUML 以 `SANDBOX` 安全配置运行，拒绝本机文件和 URL 访问；因此 `!include`、`!includeurl`、`!import`、`!importurl` 等指令只会得到错误提示，不会泄露本机文件或发出网络请求。
- 不捆绑 Graphviz，固定 Smetana，避免 PlantUML 启动外部 `dot` 进程或访问系统安装的 Graphviz。
- `--disable-metadata` 关闭源码嵌入，主进程再清除版本处理指令；SVG 以 data URL 图片形式显示和导出，不执行脚本、不加载外部资源、不把 SVG 内样式带入页面。
- 不把源码写入临时文件；stdin/stdout 管道传递；限制源码、输出与时间，超时/退出时 kill 子进程。
- 渲染失败只显示错误文字，不影响 Markdown 内容、不把文档标脏；未编辑文件保存后字节不变。

## 验证计划

- 单元测试（先失败后通过）：
  - `plantuml` 主进程辅助函数：错误解析（语法错误/包含被禁/超时/运行时缺失）、单 SVG 校验（拒绝多图拼接）与处理指令清理（含 `<?plantuml-src ...?>`）、输入预检（plain/缩进 `newpage`、行/块注释忽略、字符串忽略、宏/预处理隐藏与 `!pragma layout smetana`/非 Smetana 拒绝）、处理器校验（mock electron 验证非法输入在启动运行时前返回 `kind: 'syntax'`）、ASCII 路径判断与中文路径缓存校验/复制/原子切换/篡改重建/复制失败处理（用临时目录和覆盖缓存变量的测试入口验证，不依赖真实 ProgramData 写入）；
  - Word 导出校验：超过 1M 字符（>1.2M base64）的合法 PlantUML 快照经 `htmlToDocxModel` + `parseDocxExportRequest` 接受，单条 12M / 总量 16M 边界与既有 21×1M 拒绝保持正确；
  - 失败分类：确定性语法错误会缓存，超时/运行时缺失等临时失败不缓存且后续可重试；
  - 集成测试/手动验证：真实原生运行时在纯英文路径下的 SANDBOX 行为；以及模拟含中文的源目录触发缓存兜底后渲染成功；
  - 加载器：队列串行、缓存命中不重复调用 IPC、中文 SVG 的 data URL 编码可还原；
  - 导出：HTML 中有效 PlantUML 生成 `.plantuml-diagram` 图片、无效生成错误文本；Word 模型把 PlantUML 映射为 `kind: 'plantuml'` 快照、错误为文本；`docxValidation` 接受新 kind。
- Playwright e2e：
  - 新 fixture `plantuml.md`（含中文类图/时序图与语法错误示例）：渲染出图片、错误提示正确、点击图片切到源码、离开后重渲染、保存源码不变；
  - 安全：带 `!include`/`!includeurl` 的块显示错误且不读取文件；
  - 输入预检（真实运行时）：`newpage` 块显示拆分错误且不渲染图片、不静默输出第一页，HTML 导出输出 `.plantuml-error` 而不生成该块的 `.plantuml-diagram`；非 `smetana` 的 `!pragma layout elk` 显示中文 Smetana 错误；注释中的 `newpage` 与 `!pragma layout smetana` 正常渲染；
  - 临时运行时失败（启动时缺少运行时资源）后，通过补齐运行时并切换标签返回，验证自动重新调用桥接并成功渲染；
  - 导出 HTML/PDF/Word 包含图表；HTML 文件自包含（无远程 URL）；Word 快照数量增加且 PNG 有效；
  - 未含 PlantUML 的文档不启动 PlantUML 进程/不增加启动负担（与现有 lazy-load 用例一起验证）；切换标签后不重复启动。
- 打包与冒烟：
  - `npm run build`、`npx vitest run`、全量 `npx playwright test`；
  - `npm run dist` 记录安装包大小与 SHA256，确认打包资源包含 `resources/THIRD_PARTY_NOTICES.md`、`resources/licenses` 与 `resources/plantuml`；`scripts/packaged-smoke.mjs` 增加 PlantUML 图表并验证打包后的原生运行时路径、Word 导出与打印；
  - 在纯英文安装路径与含中文的安装/运行路径下都验证通过（可用带中文的目录运行打包 smoke 或等价集成测试）；
  - 更新 README、设计文档、进度 ledger，提交并推送 `origin/main`。

## 留给构建者的决定

- `prepare-plantuml.mjs` 的具体下载重试、缓存布局、`manifest.json` 生成与解压实现方式（只用 Node 内置模块/系统自带工具）。
- LRU 缓存的精确容量与数据结构；渲染队列是否与 Mermaid 共用。
- 错误消息的精确中文措辞、加载占位的具体文案/CSS。
- `THIRD_PARTY_NOTICES.md` 与 `resources/licenses/` 的具体文件清单和内容（只需覆盖 PlantUML GPL-3.0-or-later 与原生分发，不再涉及 Temurin）。
- 新增/修改 e2e 与单元测试的具体断言和 fixture 内容。
